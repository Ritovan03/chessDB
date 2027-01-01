import { expect, it } from 'vitest'
import { parseSql } from '../../../src/sql/parser/mysql.js'

it('normalizes names and preserves the parser precedence in WHERE', () => {
  expect(parseSql(' SELECT Name, Age FROM Users WHERE (Age = 21 OR Age <> 42) AND ID >= -1; ')).toEqual({
    kind: 'select', table: 'users', columns: ['name', 'age'],
    where: {
      kind: 'AND',
      left: {
        kind: 'OR',
        left: { kind: 'comparison', column: 'age', operator: '=', value: 21 },
        right: { kind: 'comparison', column: 'age', operator: '<>', value: 42 },
      },
      right: { kind: 'comparison', column: 'id', operator: '>=', value: -1 },
    },
  })
})

it('preserves single-quoted Unicode and MySQL escapes without mistaking quoted semicolons for statements', () => {
  expect(parseSql("INSERT INTO t VALUES (-2147483648, 'O''Brien; 🦊', 'x\\0y\\n', TRUE, FALSE) -- comment")).toEqual({
    kind: 'insert', table: 't', columns: null,
    values: [-2147483648, "O'Brien; 🦊", 'x\0y\n', true, false],
  })
  expect(() => parseSql('INSERT INTO t VALUES (2147483648)')).toThrow(expect.objectContaining({ code: 'INVALID_VALUE' }))
})

it('binds AND before OR when there are no parentheses', () => {
  expect(parseSql('SELECT a FROM t WHERE a = 1 OR b = 2 AND c = 3')).toMatchObject({
    where: { kind: 'OR', left: { column: 'a' }, right: { kind: 'AND', left: { column: 'b' }, right: { column: 'c' } } },
  })
})

it.each([
  '', ';', 'SELECT * FROM t;;', 'SELECT * FROM t; DROP TABLE t', 'SELECT * FROM t GO', 'SELECT * FROM t--malformed',
  'SELECT t.id FROM t', 'SELECT * FROM \`t\`', 'SELECT "id" FROM t', 'SELECT id AS a FROM t',
  'SELECT a, A FROM t', 'SELECT *, a FROM t', 'SELECT a FROM t JOIN u ON t.id = u.id',
  'SELECT a FROM t ORDER BY a', 'SELECT DISTINCT a FROM t', 'SELECT a FROM t GROUP BY a',
  'SELECT COUNT(*) FROM t', 'SELECT a FROM t LIMIT 3', 'SELECT a FROM t FOR UPDATE',
  'SELECT a INTO @x FROM t', 'SELECT a FROM t UNION SELECT a FROM u',
  'SELECT a FROM t WHERE a = b', 'SELECT a FROM t WHERE 1 = a', 'SELECT a FROM t WHERE a = NULL',
  "SELECT a FROM t WHERE a LIKE 'x'", 'SELECT a FROM t WHERE NOT a = 1',
  'INSERT INTO t VALUES (1.0)', 'INSERT INTO t VALUES (1e0)', 'INSERT INTO t VALUES (0x11)',
  'INSERT INTO t VALUES (NULL)', 'INSERT INTO t VALUES (1 + 2)',
  'INSERT INTO t VALUES (1), (2)', 'INSERT INTO t (id, ID) VALUES (1, 2)',
  'INSERT INTO t SET id = 1', 'INSERT IGNORE INTO t VALUES (1)',
  'INSERT INTO t VALUES (1) ON DUPLICATE KEY UPDATE id = 2',
  'CREATE TABLE IF NOT EXISTS t (id INT PRIMARY KEY)', 'CREATE TABLE t (id INT, PRIMARY KEY (id))',
  'CREATE TABLE t (id INT PRIMARY KEY, name TEXT DEFAULT NULL)', 'CREATE TABLE t (id TEXT PRIMARY KEY)',
  'CREATE TABLE t (id INT PRIMARY KEY, a TEXT, A BOOLEAN)', 'CREATE TABLE t (id INT(10) PRIMARY KEY)',
  'CREATE TABLE t (id INT UNSIGNED PRIMARY KEY)', 'CREATE TABLE t (a INT PRIMARY KEY, b INT PRIMARY KEY)',
  'ALTER TABLE t ADD x INT', 'DELETE FROM t', 'UPDATE t SET a = 1',
  'DELETE t FROM t WHERE id = 1', 'UPDATE t SET a = 1, A = 2 WHERE id = 1',
  'UPDATE t SET a = 1 WHERE id = 1 ORDER BY a', 'DROP TABLE IF EXISTS t',
  'DROP TABLE t, u', 'DROP TABLE t CASCADE', '/*! DROP TABLE t */',
])('rejects unsupported SQL before binding (%s)', (sql) => {
  expect(() => parseSql(sql)).toThrow(expect.objectContaining({ code: 'UNSUPPORTED_SQL' }))
})
