import fs from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { openLocalDatabase } from '../../../src/cli/local-database.js'
import { runSqlCli } from '../../../src/cli/sql.js'
import { encodeRecord } from '../../../src/records/framing/format.js'
import { pageReader, placePage } from '../../../src/records/framing/pgn-page.js'
import { DatabaseEngine } from '../../../src/sql/engine.js'
import type { GameStore } from '../../../src/storage/game-store.js'
import { MemoryPageStore } from '../../helpers/memory-game-stores.js'
import { cutPgn, fixturePgn } from '../../helpers/pgn-fixtures.js'

const first = fixturePgn('table-42-page-1')
const second = fixturePgn('table-42-page-2')
const key = { tableId: 42, page: 2, stream: 'data' } as const

async function physicalGames(dataDir: string): Promise<Record<string, string>> {
  const directory = join(dataDir, 'games')
  const entries = await fs.readdir(directory)
  return Object.fromEntries(await Promise.all(entries.filter((name) => name.endsWith('.pgn'))
    .map(async (name) => [name, await fs.readFile(join(directory, name), 'utf8')])))
}

let root: string
let close: (() => Promise<void>) | undefined

beforeEach(async () => {
  root = await fs.mkdtemp(join(tmpdir(), 'lichessdb-sql-'))
  close = undefined
})

afterEach(async () => {
  try {
    await close?.()
  } finally {
    await fs.rm(root, { recursive: true, force: true })
  }
})

it('persists CREATE and INSERT, binds SELECT and produces the same projected results through the CLI after restart', async () => {
  let database = await openLocalDatabase(root)
  close = database.close
  const { engine } = database
  await engine.execute('CREATE TABLE Users (id INT PRIMARY KEY, name TEXT, age INT)')
  await engine.execute("INSERT INTO users (name, age, id) VALUES ('Ritovan', 21, 1)")
  const usersBefore = engine.read(({ pages }) => pages.filter(({ key }) => key.tableId === 1))
  await engine.execute('CREATE TABLE Other (id INT PRIMARY KEY)')
  expect(engine.read(({ pages }) => pages.filter(({ key }) => key.tableId === 1))).toEqual(usersBefore)
  const otherBefore = engine.read(({ pages }) => pages.filter(({ key }) => key.tableId === 2))
  await engine.execute("INSERT INTO Users VALUES (2, 'Alice', 24)")
  await engine.execute("INSERT INTO Users VALUES (3, 'Bob', 21)")
  expect(engine.read(({ pages }) => pages.filter(({ key }) => key.tableId === 2))).toEqual(otherBefore)
  const before = await physicalGames(root)

  const names = 'SELECT name FROM users WHERE age = 21'
  const empty = 'SELECT age, name FROM users WHERE age < 0'
  const projected = await engine.execute(names)
  expect(projected).toEqual({
    columns: ['name'], affected: 0, rows: [
      { values: ['Ritovan'], source: { tableId: 1, rowId: 1, version: 1 } },
      { values: ['Bob'], source: { tableId: 1, rowId: 3, version: 1 } },
    ],
  })
  const fixture = await fs.readFile(new URL('../../fixtures/sql/filter-users.sql', import.meta.url), 'utf8')
  expect((await engine.execute(fixture)).rows.map(({ values }) => values)).toEqual([['Alice'], ['Bob']])
  expect((await engine.execute('SELECT id FROM users WHERE age = 21 OR age = 24 AND id >= 3'))
    .rows.map(({ values }) => values)).toEqual([[1], [3]])
  expect(await engine.execute(empty)).toEqual({ columns: ['age', 'name'], rows: [], affected: 0 })
  await expect(engine.execute("INSERT INTO Users VALUES (1, 'duplicate', 40)")).rejects.toMatchObject({ code: 'CONFLICT' })
  await expect(engine.execute("INSERT INTO Users VALUES (4, 'wrong type', '21')")).rejects.toMatchObject({ code: 'INVALID_VALUE' })
  await expect(engine.execute('SELECT absent FROM users')).rejects.toMatchObject({ code: 'UNKNOWN_COLUMN' })
  await expect(engine.execute('SELECT * FROM absent')).rejects.toMatchObject({ code: 'UNKNOWN_TABLE' })
  await expect(engine.execute("INSERT INTO Users VALUES (4, 'not written', 21); DROP TABLE users"))
    .rejects.toMatchObject({ code: 'UNSUPPORTED_SQL' })
  expect(await physicalGames(root)).toEqual(before)

  await database.close()
  expect(JSON.parse(await runSqlCli(['--data-dir', root, names], {}))).toEqual(projected)
  expect(JSON.parse(await runSqlCli([empty], { LICHESSDB_DATA_DIR: root })))
    .toEqual({ columns: ['age', 'name'], rows: [], affected: 0 })
  database = await openLocalDatabase(root)
  close = database.close
  expect(await database.engine.execute(names)).toEqual(projected)
  expect(await physicalGames(root)).toEqual(before)
}, 120_000)

it('serializes concurrent mutations, retains history, and gives a recreated name a fresh ID', async () => {
  await fs.mkdir(join(root, 'games'))
  await fs.writeFile(join(root, 'games', 'b.pgn'), first)
  await fs.writeFile(join(root, 'games', 'a.pgn'), second)
  const database = await openLocalDatabase(root)
  close = database.close
  const { engine } = database
  expect((await engine.execute('SELECT name FROM users WHERE age = 21')).rows.map(({ values }) => values)).toEqual([['Bob']])
  expect(engine.read(({ database }) => database.history(42, 2)).map(({ state }) => state)).toEqual(['deleted', 'live'])

  const updates = await Promise.all([
    engine.execute('UPDATE users SET age = 30 WHERE id = 1'),
    engine.execute("UPDATE users SET name = 'Rita' WHERE id = 1"),
  ])
  expect(updates.map(({ source }) => source)).toEqual([
    { tableId: 42, rowId: 1, version: 3 }, { tableId: 42, rowId: 1, version: 4 },
  ])
  expect((await engine.execute('SELECT * FROM users WHERE id = 1')).rows[0]?.values).toEqual([1, 'Rita', 30])
  expect(await engine.execute('DELETE FROM users WHERE id = 1')).toMatchObject({ affected: 1, source: { version: 5 } })
  expect((await engine.execute('SELECT id FROM users WHERE id = 1')).rows).toEqual([])
  const before = await physicalGames(root)
  expect((await engine.execute('DELETE FROM users WHERE id = 1')).affected).toBe(0)
  expect((await engine.execute('UPDATE users SET age = 31 WHERE id = 99')).affected).toBe(0)
  await expect(engine.execute('UPDATE users SET id = 9 WHERE id = 1')).rejects.toMatchObject({ code: 'UNSUPPORTED_SQL' })
  await expect(engine.execute('DELETE FROM users WHERE age = 30')).rejects.toMatchObject({ code: 'UNSUPPORTED_SQL' })
  expect(await physicalGames(root)).toEqual(before)
  expect(await engine.execute("INSERT INTO users VALUES (1, 'New', 32)")).toMatchObject({ affected: 1, source: { version: 6 } })
  expect(engine.read(({ database }) => database.history(42, 1)).map(({ source }) => source.version))
    .toEqual([6, 5, 4, 3, 2, 1])
  await engine.execute('DROP TABLE users')
  await expect(engine.execute('SELECT * FROM users')).rejects.toMatchObject({ code: 'UNKNOWN_TABLE' })
  await engine.execute('CREATE TABLE users (id INT PRIMARY KEY)')
  expect((await engine.execute('SELECT * FROM users')).rows).toEqual([])
  expect(engine.read(({ database }) => database.table('users')?.tableId)).toBe(43)

  await database.close()
  const reopened = await openLocalDatabase(root)
  close = reopened.close
  expect(reopened.engine.read(({ database }) => database.schema(42)?.columns)).toHaveLength(3)
  expect(reopened.engine.read(({ database }) => database.table('users')?.tableId)).toBe(43)
  expect(reopened.engine.read(({ database }) => database.history(42, 1))[1])
    .toMatchObject({ state: 'deleted', source: { version: 5 } })
  expect(reopened.engine.read(({ database }) => database.history(42, 1)).at(-1))
    .toMatchObject({ location: { page: 1, ordinal: 2, firstPly: 88, lastPly: 134 } })
}, 120_000)

it('reconciles a durable append whose read-back failed without duplicating the version', async () => {
  const store = new MemoryPageStore()
  await store.commit(null, [{ key: { ...key, page: 1 }, pgn: first }, { key, pgn: second }])
  const engine = await DatabaseEngine.open({ mode: 'local', store, reader: pageReader, place: placePage })
  const get = vi.spyOn(store, 'get').mockRejectedValueOnce(new Error('Read-back interrupted'))
  try {
    await expect(engine.execute('UPDATE users SET age = 40 WHERE id = 1')).rejects.toMatchObject({ code: 'WRITE_UNCERTAIN' })
    await expect(engine.execute('SELECT age FROM users WHERE id = 1')).rejects.toMatchObject({ code: 'WRITE_UNCERTAIN' })
    await expect(engine.execute('DELETE FROM users WHERE id = 1')).rejects.toMatchObject({ code: 'WRITE_UNCERTAIN' })
    await engine.rebuild()
    expect(engine.status()).toMatchObject({ state: 'ready', reconciliation: 'applied' })
    expect(await engine.execute('SELECT age FROM users WHERE id = 1')).toMatchObject({
      rows: [{ values: [40], source: { tableId: 42, rowId: 1, version: 3 } }],
    })
    expect(engine.read(({ database }) => database.history(42, 1)).map(({ source }) => source.version)).toEqual([3, 2, 1])
  } finally {
    get.mockRestore()
  }
}, 60_000)

it('refuses to expose old rows after a newer typed payload or tombstone is damaged', async () => {
  const old = cutPgn(second, 62)
  let games = [old, first, cutPgn(first, 134)]
  const store: GameStore = {
    get: async () => { throw new Error('Scan supplies the PGN') },
    async *scan() { for (const pgn of games) yield { pgn } },
  }
  const engine = await DatabaseEngine.open({ mode: 'lichess', reader: pageReader, store })
  expect((await engine.execute('SELECT name FROM users WHERE id = 2')).rows).toHaveLength(1)
  games = [cutPgn(second, 82), first, old]
  await expect(engine.rebuild()).rejects.toMatchObject({ code: 'INVALID_DATA' })
  expect(engine.status()).toMatchObject({ state: 'stale', report: { complete: false } })
  await expect(engine.execute('SELECT name FROM users WHERE id = 2')).rejects.toMatchObject({ code: 'INVALID_DATA' })

  const body = encodeRecord({ kind: 'row', rowId: 1, version: 3, schemaVersion: 1, payload: Uint8Array.of(1, 0xff) })
  const malformed = placePage(key, body, second)!
  games = [first, second, malformed]
  await expect(engine.rebuild()).rejects.toMatchObject({ code: 'INVALID_DATA', message: expect.stringContaining('Invalid UTF-8') })
  await expect(engine.execute('SELECT age FROM users WHERE id = 1')).rejects.toMatchObject({ code: 'INVALID_DATA' })
}, 60_000)
