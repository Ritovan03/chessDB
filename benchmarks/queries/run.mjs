import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { performance } from 'node:perf_hooks'
import { fileURLToPath } from 'node:url'
import { openLocalDatabase } from '../../dist/cli/local-database.js'
import { indexBytes } from '../../dist/indexing/snapshot.js'
import { encodeRecord } from '../../dist/records/framing/format.js'
import { planObject } from '../../dist/records/chunks/plan.js'
import { pageReader, placePage } from '../../dist/records/framing/pgn-page.js'
import { encodeCatalog } from '../../dist/records/serialization/catalog.js'
import { serialize } from '../../dist/records/serialization/row.js'
import { selectRows } from '../../dist/sql/executor/query.js'
import { parseSql } from '../../dist/sql/parser/mysql.js'
import { distribution, report } from '../report.mjs'

const statement = parseSql('SELECT id FROM counts WHERE bucket = 3')
const quick = process.argv.includes('--quick')
const cold = process.argv.indexOf('--cold')
const trials = quick ? 2 : 30
function query(engine, forceScan) {
  return engine.read(({ database }) => {
    let plan
    const start = performance.now()
    const result = selectRows(database, statement, Infinity, (details) => { plan = details }, forceScan)
    const elapsedMs = performance.now() - start
    const pages = new Set(result.rows.flatMap(({ source }) => {
      const row = database.latest(source.tableId, source.rowId)
      return (row.locations ?? [row.location]).map(({ page }) => page)
    }))
    return { elapsedMs, ...plan, pagesWithMatches: pages.size, keys: result.rows.map(({ source }) => source.rowId).sort((a, b) => a - b) }
  })
}
if (cold >= 0) {
  const start = performance.now()
  const { engine, close } = await openLocalDatabase(process.argv[cold + 1])
  try {
    console.log(JSON.stringify({
      rebuildMs: performance.now() - start, pagesReplayed: engine.status().report.verifiedPages,
      indexed: query(engine, false), scan: query(engine, true), peakRssKiB: process.resourceUsage().maxRSS,
    }))
  } finally { await close() }
} else {
  const measurements = []
  for (const size of quick ? [10] : [10, 100, 1000]) {
    const dir = await mkdtemp(join(tmpdir(), 'lichessdb-queries-'))
    try {
      const schema = {
        tableId: 1, name: 'counts', schemaVersion: 1,
        columns: [{ name: 'id', type: 'INT' }, { name: 'bucket', type: 'INT' }], primaryKey: 0,
      }
      const data = { tableId: 1, stream: 'data' }
      const index = { tableId: 1, stream: 'index' }
      const rows = Array.from({ length: size }, (_, id) => ({
        source: { tableId: 1, version: 1, rowId: id + 1 },
        values: { id: id + 1, bucket: (id + 42) % 10 },
      }))
      const expected = rows.filter(({ values }) => values.bucket === 3).map(({ source }) => source.rowId)
      const pages = new Map()
      let tail = null
      const append = (key, kind, payload, rowId) => {
        const body = encodeRecord({ kind, payload, schemaVersion: 1, rowId, version: 1 })
        for (const { verified, write } of planObject(key, body, tail, placePage, pageReader, { compress: kind === 'index' })) {
          pages.set(key.stream + '-' + verified.key.page + '.pgn', write.pgn)
          tail = { ...verified, pgn: write.pgn, recordCount: verified.records.length }
        }
      }
      append(data, 'catalog', encodeCatalog(schema), 0)
      for (const row of rows) append(data, 'row', serialize(schema, row.values).payload, row.source.rowId)
      tail = null
      let indexCapacity = true
      try { append(index, 'index', indexBytes('by_bucket', 'bucket', rows), 0) }
      catch (error) { if (error.code !== 'CAPACITY_EXCEEDED') throw error; indexCapacity = false }
      await mkdir(join(dir, 'games'))
      for (const [name, pgn] of pages) await writeFile(join(dir, 'games', name), pgn)
      const coldRuns = []
      for (let trial = 0; trial < trials; trial++) {
        const start = performance.now()
        const child = execFileSync(process.execPath, [fileURLToPath(import.meta.url), '--cold', dir], { encoding: 'utf8' })
        coldRuns.push({ ...JSON.parse(child), processMs: performance.now() - start })
      }
      const { engine, close } = await openLocalDatabase(dir)
      try {
        const warm = Array.from({ length: trials }, () => ({ indexed: query(engine, false), scan: query(engine, true) }))
        for (const { indexed, scan } of [...coldRuns, ...warm]) {
          assert.deepEqual(indexed.keys, expected)
          assert.deepEqual(scan.keys, expected)
          assert.equal(indexed.access, indexCapacity ? 'secondary-equality' : 'full-scan')
        }
        measurements.push({
          size, indexCapacity, indexPages: [...pages.keys()].filter((name) => name.startsWith('index')).length,
          rebuildMs: distribution(coldRuns.map(({ rebuildMs }) => rebuildMs)),
          coldProcessMs: distribution(coldRuns.map(({ processMs }) => processMs)),
          indexedMs: distribution(warm.map(({ indexed }) => indexed.elapsedMs)),
          scanMs: distribution(warm.map(({ scan }) => scan.elapsedMs)),
          coldRuns, warm, failureRate: indexCapacity ? 0 : 1,
        })
      } finally { await close() }
    } finally { await rm(dir, { recursive: true, force: true }) }
  }
  await report(quick ? 'queries-quick' : 'queries', { generator: 'v1 sequential INT keys with ten seeded buckets', trials, measurements })
}
