import { expect, it } from 'vitest'
import { decodePage, pageReader, placePage } from '../../../src/records/framing/pgn-page.js'
import { DatabaseEngine } from '../../../src/sql/engine.js'
import { selectRows, type QueryPlan } from '../../../src/sql/executor/query.js'
import { parseSql } from '../../../src/sql/parser/mysql.js'
import { MemoryPageStore } from '../../helpers/memory-game-stores.js'
import { fixturePgn } from '../../helpers/pgn-fixtures.js'

it('uses only verified secondary coverage and falls back after mutation or lost index games', async () => {
  const store = new MemoryPageStore()
  const pgn = fixturePgn('table-42-page-1')
  await store.commit(null, [{ key: decodePage(pgn).key, pgn }])
  const engine = await DatabaseEngine.open({ mode: 'local', reader: pageReader, place: placePage, store, largeRecords: { compress: false } })
  function match(sql: string, access: QueryPlan['access'], ids: number[]) {
    const statement = parseSql(sql)
    if (statement.kind !== 'select') throw new Error('Expected SELECT')
    let metric: QueryPlan | undefined
    const run = engine.read(({ database }) => {
      const selected = selectRows(database, statement, Infinity, (value) => { metric = value })
      expect(selected).toEqual(selectRows(database, statement, Infinity, undefined, true))
      return selected
    })
    expect(run.rows.map(({ source }) => source.rowId)).toEqual(ids)
    expect(metric?.access).toBe(access)
  }
  await engine.execute('CREATE INDEX by_age ON users (age)')
  match('SELECT name FROM users WHERE age = 21', 'secondary-equality', [1, 3])
  match('SELECT name FROM users WHERE age = 21 AND name = \'Bob\'', 'secondary-equality', [3])
  match('SELECT name FROM users WHERE id = 3', 'primary-key', [3])
  await engine.execute('UPDATE users SET age = 21 WHERE id = 2')
  await engine.execute('DELETE FROM users WHERE id = 1')
  match('SELECT name FROM users WHERE age = 21', 'full-scan', [2, 3])
  await engine.rebuild()
  match('SELECT name FROM users WHERE age = 21', 'full-scan', [2, 3])
  await engine.execute('CREATE INDEX by_age ON users (age)')
  await engine.rebuild()
  match('SELECT name FROM users WHERE age = 21', 'secondary-equality', [2, 3])
  const recovered = await DatabaseEngine.open({
    mode: 'lichess', reader: pageReader, store: {
      get: (reference) => store.get(reference),
      async *scan() { for await (const game of store.scan()) if (decodePage(game.pgn).key.stream === 'data') yield game },
    },
  })
  expect(await recovered.execute('SELECT id FROM users WHERE age = 21'))
    .toEqual(await engine.execute('SELECT id FROM users WHERE age = 21'))
}, 120_000)
