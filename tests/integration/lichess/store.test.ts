import { expect, it } from 'vitest'
import { decodePage, pageReader } from '../../../src/records/framing/pgn-page.js'
import { DatabaseEngine } from '../../../src/sql/engine.js'
import { splitPgn } from '../../../src/storage/lichess/pgn-stream.js'
import { LichessStore, publishSnapshot } from '../../../src/storage/lichess/store.js'
import { cutPgn, fixturePgn } from '../../helpers/pgn-fixtures.js'

const pgn = fixturePgn('table-42-page-1')
const id = 'abcdef12'
const site = '[Site "https://lichess.org/' + id + '"]'
const pgnBody = pgn.replace(/^\[[^\n]*\]\s*$/gm, '').trim()
const tagged = site + '\n\n{UTF-8 ♞ * inside a comment}\n' + pgnBody
const type = { 'Content-Type': 'application/x-chess-pgn' }

async function collect<T>(stream: AsyncIterable<T>) {
  const values: T[] = []
  for await (const item of stream) values.push(item)
  return values
}

function streamed(text: string) {
  const bytes = Buffer.from(text)
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (let offset = 0; offset < bytes.length; offset += 7) controller.enqueue(bytes.subarray(offset, offset + 7))
      controller.close()
    },
  })
}

it('splits exported games across arbitrary bytes without treating quoted or commented results as terminators', async () => {
  const input = tagged + '\n\n[Event "Foo * Bar"]\n\n1. e4 {1-0} (1. d4 1-0) e5 *'
  async function* everyByte() { for (const byte of Buffer.from(input)) yield Uint8Array.of(byte) }
  const games = await collect(splitPgn(everyByte()))
  expect(games).toHaveLength(2)
  expect(decodePage(games[0]!).moves).toEqual(decodePage(pgn).moves)
  await expect(collect(splitPgn(streamed(input.slice(0, -1)) as unknown as AsyncIterable<Uint8Array>))).rejects.toThrow('Truncated')
}, 20_000)

it.each([false, true])('verifies imports through discovery even if POST response is lost=%s', async (lost) => {
  let posted = 0
  let targeted = 0
  const store = new LichessStore('mock-token', {
    now: Date.now,
    sleep: async () => {},
    fetch: async (url, init) => {
      expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer mock-token')
      const path = new URL(String(url)).pathname
      if (path === '/api/account') return Response.json({ id: 'demo' })
      if (path === '/api/import') {
        posted++
        expect((init?.body as URLSearchParams).get('pgn')).toBe(pgn)
        if (lost) throw new Error('lost')
        return Response.json({ id, url: 'https://lichess.org/' + id })
      }
      if (path === '/api/games/export/imports') return new Response(streamed(posted ? tagged : ''), { headers: type })
      if (path === '/game/export/' + id) { targeted++; return new Response(tagged, { headers: type }) }
      throw new Error('unexpected request')
    },
  })
  await store.checkAccount('Demo')
  const engine = await DatabaseEngine.open({
    mode: 'lichess', reader: pageReader,
    store: { async get() { return pgn }, async *scan() { yield { pgn } } },
  })
  const snapshot = engine.read((value) => value)
  expect(await publishSnapshot(store, snapshot, false, () => {})).toMatchObject({ state: 'preview', pending: 1 })
  expect(posted).toBe(0)
  expect(await publishSnapshot(store, snapshot, true, () => {})).toEqual({ state: 'verified', pages: 1 })
  expect(await publishSnapshot(store, snapshot, true, () => {})).toEqual({ state: 'verified', pages: 1 })
  expect(posted).toBe(1)
  expect(targeted).toBe(lost ? 0 : 1)
  const restored = await DatabaseEngine.open({ mode: 'lichess', reader: pageReader, store })
  expect((await restored.execute('SELECT name FROM users WHERE id = 1')).rows[0]?.values).toEqual(['Ritovan'])
  await expect(restored.execute('DELETE FROM users WHERE id = 1')).rejects.toMatchObject({ code: 'READ_ONLY' })
}, 100_000)

it('delays the whole queue for Retry-After and bounds retries for reads', async () => {
  let now = 0
  const waits: number[] = []
  const statuses = [429, 502, 401]
  const store = new LichessStore('token', {
    now: () => now,
    sleep: async (ms) => { waits.push(ms); now += ms },
    fetch: async () => new Response(null, { status: statuses.shift()!, headers: { 'Retry-After': '90' } }),
  })
  await expect(collect(store.scan())).rejects.toMatchObject({ code: 'UPSTREAM_REJECTED', message: 'Lichess returned HTTP 401' })
  expect(waits).toEqual([60_000, 30_000])
  expect(statuses).toEqual([])
})

it('rejects a stale local copy before POST', async () => {
  const store = new LichessStore('token', {
    now: Date.now, sleep: async () => {},
    fetch: async (url) => {
      if (!String(url).endsWith('/imports')) throw new Error('must not publish')
      return new Response(streamed(tagged), { headers: type })
    },
  })
  const shorter = cutPgn(pgn, 134)
  const engine = await DatabaseEngine.open({
    mode: 'lichess', reader: pageReader,
    store: { async get() { return shorter }, async *scan() { yield { pgn: shorter } } },
  })
  await expect(publishSnapshot(store, engine.read((value) => value), true, () => {})).rejects.toMatchObject({ code: 'CONFLICT' })
}, 20_000)
