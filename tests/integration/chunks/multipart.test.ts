import { mkdir, mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { crc32, deflateSync } from 'node:zlib'
import { expect, it } from 'vitest'
import { createServer } from '../../../src/api/server.js'
import { openLocalDatabase } from '../../../src/cli/local-database.js'
import { assemble } from '../../../src/records/chunks/assemble.js'
import { encodeRecord, parseRecord } from '../../../src/records/framing/format.js'
import { pageReader } from '../../../src/records/framing/pgn-page.js'
import { DatabaseEngine } from '../../../src/sql/engine.js'
import type { GameStore } from '../../../src/storage/game-store.js'

it('preflights and atomically stores a raw record with a historical trace across pages', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'lichessdb-chunks-'))
  let close: undefined | (() => Promise<void>)
  try {
    const db = await openLocalDatabase(dir)
    close = db.close
    await db.engine.execute('CREATE TABLE t (id INT PRIMARY KEY, msg TEXT)')
    await db.engine.execute("INSERT INTO t VALUES (1, 'old')")
    const before = db.engine.read(({ pages }) => pages[0]!.pgn)
    const message = Array.from({ length: 171 }, (_, i) => String.fromCharCode(65 + (i * 37 % 25))).join('')
    const update = await db.engine.execute(`UPDATE t SET msg = '${message}' WHERE id = 1`)
    expect(update.source?.version).toBe(2)
    const snapshot = db.engine.read((value) => value)
    const batch = (await readdir(join(dir, 'games'))).find((name) => name.startsWith('batch-'))!
    expect((await readdir(join(dir, 'games', batch))).length).toBeGreaterThan(1)
    expect(snapshot.pages.find(({ key }) => key.page === 1)?.pgn).toBe(before)
    const history = snapshot.database.history(1, 1)
    expect(history[0]?.locations?.length).toBeGreaterThan(1)

    const app = createServer(db.engine, { host: 'localhost:3000', origin: 'http://localhost:3000' })
    try {
      const endpoint = '/api/v1/records/1/1/trace?version=2'
      const request = async (chunk: number) => (await app.inject({
        url: endpoint + '&chunk=' + chunk, headers: { host: 'localhost:3000' },
      })).json()
      const first = await request(0)
      const last = await request(first.spans.length - 1)
      expect(first.record.header.chunk).toBe(0)
      expect(last.record.header.chunk).toBe(first.spans.length - 1)
      expect(first.fields.some((field: { column: string }) => field.column === 'msg')).toBe(true)
      expect(last.fields.some((field: { column: string }) => field.column === 'msg')).toBe(true)
    } finally { await app.close() }
    await close()
    const reopened = await openLocalDatabase(dir)
    close = reopened.close
    expect((await reopened.engine.execute('SELECT msg FROM t')).rows[0]?.values).toEqual([message])

    const pgn = await readFile(join(dir, 'games', batch, '1.pgn'), 'utf8')
    const broken: GameStore = {
      async get() { return pgn },
      async *scan() {
        for (const page of snapshot.pages.filter(({ key }) => key.page < 3).toReversed()) {
          yield { pgn: page.pgn.replace(/^\[.*\]\s*$/gm, '') }
        }
      },
    }
    await expect(DatabaseEngine.open({ mode: 'lichess', store: broken, reader: pageReader })).rejects.toThrow(/multipart/i)
  } finally {
    await close?.()
    await rm(dir, { recursive: true, force: true })
  }
}, 150_000)

it('prefers a verified compressed record when enabled and reports block provenance', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'lichessdb-compress-'))
  await mkdir(join(dir, 'games'))
  const db = await openLocalDatabase(dir, { compress: true })
  const api = createServer(db.engine, { host: 'localhost:3000', origin: 'http://localhost:3000' })
  try {
    const message = 'A'.repeat(400)
    await db.engine.execute('CREATE TABLE t (id INT PRIMARY KEY, msg TEXT)')
    await db.engine.execute(`INSERT INTO t VALUES (4, '${message}')`)
    const trace = (await api.inject({ url: '/api/v1/records/1/4/trace', headers: { host: 'localhost:3000' } })).json()
    expect(trace).toMatchObject({ provenance: 'compressed-block', record: { header: { flags: 1, count: 1 } } })
    expect(trace.fields.map(({ column }: { column: string }) => column)).toEqual(['id'])
    expect((await db.engine.execute('SELECT msg FROM t')).rows[0]?.values).toEqual([message])
  } finally {
    await api.close()
    await db.close()
    await rm(dir, { recursive: true, force: true })
  }
}, 30_000)

it('checks zlib length, trailing input and multipart identity before yielding a logical event', () => {
  const source = Buffer.from('the original')
  const payload = deflateSync(source)
  const body = { kind: 'row', schemaVersion: 1, version: 1, rowId: 1 } as const
  const part = (bytes: Buffer, originalLength: number, flags = 1, count = 1, chunk = 0) => ({
    page: chunk + 1, ordinal: 1, payload: bytes,
    header: parseRecord(encodeRecord({ ...body, chunk, count, flags, originalLength, wholeCrc: crc32(source), payload: bytes })),
  })
  expect([...assemble([part(payload, source.length)])][0]?.payload).toEqual(source)
  expect(() => [...assemble([part(payload, 1)])]).toThrow('Invalid compressed payload')
  expect(() => [...assemble([part(Buffer.concat([payload, Buffer.of(1)]), source.length)])]).toThrow('Invalid compressed payload')
  const first = part(source.subarray(0, 4), source.length, 2, 2)
  const second = part(source.subarray(4), source.length, 2, 2, 1)
  expect(() => [...assemble([second, first])]).toThrow('interleaved')
  expect(() => [...assemble([first, first])]).toThrow('interleaved')
  expect(() => [...assemble([first])]).toThrow('Incomplete')
  expect(() => [...assemble([first, { ...second, payload: Buffer.alloc(second.payload.length) }])]).toThrow('checksum')
  expect([...assemble([first, second])][0]?.payload).toEqual(source)
})
