import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
import { planObject } from '../../dist/records/chunks/plan.js'
import { assemble } from '../../dist/records/chunks/assemble.js'
import { encodeRecord } from '../../dist/records/framing/format.js'
import { pageReader, placePage, encodePagePrefix } from '../../dist/records/framing/pgn-page.js'
import { encodeCatalog } from '../../dist/records/serialization/catalog.js'
import { distribution, report } from '../report.mjs'

const quick = process.argv.includes('--quick')
const trials = quick ? 1 : 30
const range = [0, 8, 32, 64, 128, 256]
const budgets = [80, 160, 240]
const key = { tableId: 1, stream: 'data' }
const catalog = {
  tableId: 1, name: 't', schemaVersion: 1, columns: [{ name: 'i', type: 'INT' }, { name: 'v', type: 'TEXT' }], primaryKey: 0,
}
function body(kind, payload, rowId = 0) {
  return encodeRecord({ kind, payload, schemaVersion: 1, version: 1, rowId })
}
function input(workload, size, trial) {
  if (workload === 'text') {
    const text = 'the moves are the database ' + String(trial).padStart(2, '0') + ' '
    return Buffer.from(text.repeat(Math.ceil(size / text.length)).slice(0, size))
  }
  if (workload === 'repetitive') return Buffer.alloc(size, 65 + trial % 26)
  if (workload === 'utf8') {
    const glyph = ['棋', '界', '局'][trial % 3]
    return Buffer.from(glyph.repeat(Math.floor(size / 3)) + 'a'.repeat(size % 3))
  }
  let state = 42 + trial
  return Buffer.from(Array.from({ length: size }, () => {
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    return state & 255
  }))
}

function tail({ verified, write }) {
  return { ...verified, pgn: write.pgn, recordCount: verified.records.length }
}

const measurements = []
const packing = []
for (const maxPlies of budgets) {
  const initial = planObject(key, body('catalog', encodeCatalog(catalog)), null, placePage, pageReader, { compress: false, maxPlies })
  const startTail = tail(initial.at(-1))
  for (const compress of [false, true]) {
    for (const workload of ['text', 'repetitive', 'utf8', 'random']) {
      for (const size of range) {
        if (quick && !(
          (maxPlies === 80 && !compress && workload === 'text' && size === 0) ||
          (maxPlies === 160 && !compress && workload === 'utf8' && size === 8) ||
          (maxPlies === 240 && compress && workload === 'repetitive' && size === 256)
        )) continue
        const samples = []
        for (let trial = 0; trial < trials; trial++) {
          const bytes = input(workload, size, trial)
          const start = performance.now()
          let plan
          try {
            plan = planObject(key, body('row', bytes, 1), startTail, placePage, pageReader, { compress, maxPlies })
          } catch (error) {
            if (error.code !== 'CAPACITY_EXCEEDED') throw error
            samples.push({ outcome: 'capacity', elapsedMs: performance.now() - start, inputBytes: size })
            continue
          }
          const elapsedMs = performance.now() - start
          const parts = plan.map(({ verified }) => ({
            ...verified.details.frames.at(-1),
            page: verified.key.page,
          }))
          assert.deepEqual([...assemble(parts)][0].payload, bytes)
          let frameBytes = 0
          let paddingBits = 0
          let plies = 0
          let forced = 0
          for (const [index, part] of parts.entries()) {
            const page = plan[index].verified
            const prepended = part.ordinal === 1 ? encodePagePrefix(page.details.header).length : 0
            const length = prepended + page.records.at(-1).length + 4
            const bits = part.trace.reduce((sum, move) => sum + move.width - move.padding, 0)
            assert.equal(bits, length * 8)
            frameBytes += length
            paddingBits += part.trace.reduce((sum, move) => sum + move.padding, 0)
            plies += part.trace.length
            forced += part.trace.filter((move) => move.width === 0).length
          }
          const rollovers = plan.filter(({ verified }) => verified.key.page > startTail.key.page).length
          samples.push({
            outcome: 'ok', elapsedMs, inputBytes: size, frameBytes, plies, forced, paddingBits,
            records: parts.length, games: plan.length, rollovers, overheadBytes: frameBytes - size,
          })
        }
        const success = samples.filter(({ outcome }) => outcome === 'ok')
        measurements.push({
          maxPlies, compress, workload, size, failureRate: 1 - success.length / samples.length, samples,
          elapsedMs: distribution(samples.map(({ elapsedMs }) => elapsedMs)),
          frameBytes: distribution(success.map(({ frameBytes }) => frameBytes)),
          gamesPerRow: distribution(success.map(({ games }) => games)),
        })
      }
    }
  }
  for (const freshPage of [false, true]) {
    const pages = new Map(initial.map((plan) => [plan.verified.key.page, plan]))
    let previous = startTail
    let rows = 0
    const times = []
    const rollovers = { freshPolicy: 0, capacity: 0, multipart: 0 }
    for (let index = 0; index < (quick ? 4 : 30); index++) {
      const start = performance.now()
      try {
        const planned = planObject(key, body('row', input('text', 8, index), index + 1), previous, placePage, pageReader,
          { compress: false, maxPlies, freshPage })
        times.push(performance.now() - start)
        if (planned.length > 1) rollovers.multipart += planned.length
        else if (planned[0].verified.key.page !== previous.key.page) rollovers[freshPage ? 'freshPolicy' : 'capacity']++
        for (const plan of planned) pages.set(plan.verified.key.page, plan)
        previous = tail(planned.at(-1))
        rows++
      } catch (error) {
        if (error.code !== 'CAPACITY_EXCEEDED') throw error
      }
    }
    const plies = [...pages.values()].map(({ verified }) => verified.moves.length)
    packing.push({ maxPlies, freshPage, rows, games: pages.size, rowsPerPage: rows / pages.size,
      unusedPlies: plies.reduce((sum, count) => sum + maxPlies - count, 0), rollovers, appendAndReplayMs: distribution(times) })
  }
}
await report(quick ? 'capacity-quick' : 'capacity', {
  generator: 'v1 text, repeated bytes, UTF-8 glyphs and xorshift32',
  trials, measurements, packing, peakRssKiB: process.resourceUsage().maxRSS,
})
