import { afterEach, expect, it } from 'vitest'
import { createServer } from '../../../src/api/server.js'
import { DatabaseError } from '../../../src/errors.js'
import { decodePage, pageReader, placePage } from '../../../src/records/framing/pgn-page.js'
import { DatabaseEngine } from '../../../src/sql/engine.js'
import { fixturePgn } from '../../helpers/pgn-fixtures.js'
import { MemoryPageStore } from '../../helpers/memory-game-stores.js'

const origin = 'http://127.0.0.1:3000'
const headers = { host: '127.0.0.1:3000' }
const makeServer = async (store = new MemoryPageStore(), seed = true) => {
  if (seed) {
    const first = fixturePgn('table-42-page-1')
    const second = fixturePgn('table-42-page-2')
    await store.commit(null, [first, second].map((pgn) => ({ key: decodePage(pgn).key, pgn })))
  }
  const engine = await DatabaseEngine.open({ mode: 'local', reader: pageReader, store, place: placePage })
  const app = createServer(engine, { host: headers.host, origin })
  cleanups.push(() => app.close())
  return { app, engine }
}
const cleanups: (() => Promise<void>)[] = []
afterEach(async () => { await Promise.all(cleanups.splice(0).map((close) => close())) })

it('returns lightweight SQL results and opens the exact old version after rollover', async () => {
  const { app, engine } = await makeServer()
  const sql = 'SELECT name, age FROM users WHERE id = 1'
  const result = await app.inject({ method: 'POST', url: '/api/v1/query', headers, payload: { sql } })
  expect(result.statusCode).toBe(200)
  const { snapshot, elapsedMs, ...query } = result.json()
  expect(snapshot).toEqual(expect.any(String))
  expect(elapsedMs).toBeGreaterThanOrEqual(0)
  expect(query).toEqual(await engine.execute(sql))
  expect(result.body).not.toContain('moves')

  const trace = (await app.inject({ url: '/api/v1/records/42/1/trace?version=1', headers })).json()
  expect(trace.source).toEqual({ tableId: 42, rowId: 1, version: 1 })
  expect(trace.row).toEqual({ id: 1, name: 'Ritovan', age: 21 })
  expect(trace.spans).toMatchObject([{ firstPly: 88, lastPly: 134, ordinal: 2, page: 1 }])
  expect(trace.fields).toContainEqual({ column: 'age', startBit: 128, endBit: 160 })
  expect(trace.fields).toContainEqual({ column: 'id', startBit: 24, endBit: 32 })
  expect(trace.record.moves[0]).toMatchObject({ ply: 88, ordinal: 2, fen: expect.any(String) })
  const rev = trace.page.revision
  await app.inject({ method: 'POST', url: '/api/v1/storage/rebuild', headers, payload: {} })
  expect((await app.inject({ url: '/api/v1/tables/42/pages/1?revision=' + rev, headers })).statusCode).toBe(409)
  expect((await app.inject({ url: '/api/v1/records/42/2', headers })).statusCode).toBe(404)
  expect((await app.inject({ url: '/api/v1/records/42/1/trace?version=7', headers })).statusCode).toBe(404)
}, 75_000)

it('bounds and validates requests before execution and previews without writing', async () => {
  const { app, engine } = await makeServer(new MemoryPageStore(), false)
  const body = { sql: 'CREATE TABLE t (id INT PRIMARY KEY)' }
  const post = (url: string, payload: object, more: Record<string, string> = {}) =>
    app.inject({ method: 'POST', url: '/api/v1' + url, headers: { ...headers, ...more }, payload })
  expect((await post('/query', body, { origin: 'https://example.test' })).statusCode).toBe(403)
  expect((await post('/query', body, { host: 'example.test' })).statusCode).toBe(400)
  expect((await post('/query', body, { 'content-type': 'text/plain' })).statusCode).toBe(400)
  expect((await post('/query', { sql: 'X'.repeat(65_537) })).statusCode).toBe(413)
  expect((await post('/query', { sql: 'X'.repeat(1024 * 1024) })).statusCode).toBe(413)
  expect((await post('/query', { sql: 1 })).statusCode).toBe(400)
  expect((await app.inject({ url: '/api/v1/tables/0001', headers })).statusCode).toBe(400)
  expect((await post('/codec/encode', { hex: 'z0' })).statusCode).toBe(400)
  const preview = await post('/codec/encode', { hex: '48656c6c6f' }, { origin })
  expect(preview.statusCode).toBe(200)
  const decoded = await post('/codec/decode', { pgn: preview.json().pgn })
  expect(decoded.json()).toMatchObject({ format: 'LDB1', payloadHex: '48656c6c6f' })
  expect(engine.read(({ pages }) => pages.length)).toBe(0)
}, 30_000)

it('reports an uncertain commit without attempting a second append', async () => {
  let commits = 0
  class Interrupted extends MemoryPageStore {
    override async commit(): Promise<never> {
      commits++
      throw new DatabaseError('WRITE_UNCERTAIN', 'Private storage detail')
    }
  }
  const { app } = await makeServer(new Interrupted(), false)
  const response = await app.inject({
    method: 'POST', url: '/api/v1/query', headers,
    payload: { sql: 'CREATE TABLE t (id INT PRIMARY KEY)' },
  })
  expect(response.statusCode).toBe(503)
  expect(response.json().error).toMatchObject({ code: 'WRITE_UNCERTAIN', retryable: false })
  expect(response.body).not.toContain('Private storage detail')
  expect(commits).toBe(1)
}, 15_000)
