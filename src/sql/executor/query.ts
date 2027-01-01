import type { DatabaseState } from '../../catalog/rebuild/database-state.js'
import type { Column, TableSchema } from '../../catalog/schema/table-schema.js'
import { DatabaseError } from '../../errors.js'
import { encodeRecord } from '../../records/framing/format.js'
import { MAX_UVAR } from '../../records/serialization/bytes.js'
import { encodeCatalog } from '../../records/serialization/catalog.js'
import { serialize, type Value } from '../../records/serialization/row.js'
import { SerializationError } from '../../records/serialization/serialization-error.js'
import type { RowRef } from '../../records/versions/history.js'
import type { AppendRecord } from '../engine.js'
import type { Comparison, Predicate, Statement } from '../parser/statement.js'

export interface ResultRow {
  values: Value[]
  source: RowRef
}

export interface QueryResult {
  columns: string[]
  rows: ResultRow[]
  affected: number
  source?: RowRef
}

type Mutation = Exclude<Statement, { kind: 'select' }>
type Values = Readonly<Record<string, Value>>

function table(state: DatabaseState, name: string): TableSchema {
  const schema = state.table(name)
  if (!schema) throw new DatabaseError('UNKNOWN_TABLE', 'Unknown table ' + name)
  return schema
}

function column(schema: TableSchema, name: string): Column {
  const column = schema.columns.find((entry) => entry.name === name)
  if (!column) throw new DatabaseError('UNKNOWN_COLUMN', 'Unknown column ' + name + ' in ' + schema.name)
  return column
}

function validateValue(column: Column, value: Value): void {
  const expected = { INT: 'number', TEXT: 'string', BOOLEAN: 'boolean' } as const
  if (typeof value !== expected[column.type] || (typeof value === 'string' && !value.isWellFormed())) {
    throw new DatabaseError('INVALID_VALUE', 'Column ' + column.name + ' requires ' + column.type)
  }
}

function compare(order: number, operator: Comparison): boolean {
  switch (operator) {
    case '=': return order === 0
    case '!=':
    case '<>': return order !== 0
    case '<': return order < 0
    case '<=': return order <= 0
    case '>': return order > 0
    case '>=': return order >= 0
  }
}

function bindPredicate(schema: TableSchema, predicate: Predicate): (row: Values) => boolean {
  if (predicate.kind === 'comparison') {
    const { name, type } = column(schema, predicate.column)
    const { operator, value } = predicate
    validateValue({ name, type }, value)
    if (typeof value === 'boolean' && operator !== '=' && operator !== '!=' && operator !== '<>') {
      throw new DatabaseError('UNSUPPORTED_SQL', 'BOOLEAN comparisons support equality and inequality')
    }
    if (typeof value === 'string') {
      const right = Buffer.from(value, 'utf8')
      return (row) => compare(Buffer.compare(Buffer.from(row[name] as string, 'utf8'), right), operator)
    }
    return (row) => compare(Number(row[name]) - Number(value), operator)
  }
  const left = bindPredicate(schema, predicate.left)
  const right = bindPredicate(schema, predicate.right)
  return predicate.kind === 'AND' ? (row) => left(row) && right(row) : (row) => left(row) || right(row)
}

export function selectRows(state: DatabaseState, statement: Extract<Statement, { kind: 'select' }>): QueryResult {
  const schema = table(state, statement.table)
  const columns = statement.columns === '*' ? schema.columns.map(({ name }) => name) : statement.columns
  for (const name of columns) column(schema, name)
  const matches = statement.where ? bindPredicate(schema, statement.where) : () => true
  const rows: ResultRow[] = []
  for (const { source, values } of state.liveRows(schema.tableId)) {
    if (matches(values)) rows.push({ values: columns.map((name) => values[name]!), source })
  }
  return { columns, rows, affected: 0 }
}

function lookupKey(schema: TableSchema, where: Predicate): number {
  const key = schema.columns[schema.primaryKey]!
  if (where.kind !== 'comparison' || where.column !== key.name || where.operator !== '=') {
    throw new DatabaseError('UNSUPPORTED_SQL', 'Mutation requires equality on primary key ' + key.name)
  }
  if (typeof where.value !== 'number' || where.value < 0) {
    throw new DatabaseError('INVALID_VALUE', 'Primary-key equality requires a nonnegative INT')
  }
  return where.value
}

function nextVersion(previous: number): number {
  if (previous >= MAX_UVAR) throw new DatabaseError('CAPACITY_EXCEEDED', 'Row versions are exhausted')
  return previous + 1
}

function write(
  schema: TableSchema, kind: 'catalog' | 'row' | 'delete' | 'drop', rowId: number, version: number, payload: Uint8Array,
): AppendRecord {
  return {
    stream: { tableId: schema.tableId, stream: 'data' },
    record: encodeRecord({ kind, schemaVersion: schema.schemaVersion, rowId, version, payload }),
  }
}

function bindWrite(state: DatabaseState, statement: Mutation): AppendRecord | null {
  if (statement.kind === 'create') {
    if (state.table(statement.table)) throw new DatabaseError('CONFLICT', 'Table already exists: ' + statement.table)
    const schema = {
      tableId: state.nextTableId(), name: statement.table, schemaVersion: 1,
      columns: statement.columns, primaryKey: statement.primaryKey,
    }
    return write(schema, 'catalog', 0, 1, encodeCatalog(schema))
  }

  const schema = table(state, statement.table)
  if (statement.kind === 'drop') return write(schema, 'drop', 0, 2, new Uint8Array())
  if (statement.kind === 'insert') {
    const names = statement.columns ?? schema.columns.map(({ name }) => name)
    if (names.length !== schema.columns.length || names.length !== statement.values.length) {
      throw new DatabaseError('INVALID_VALUE', 'INSERT requires exactly one value per column')
    }
    const row = Object.fromEntries(names.map((name, index) => {
      const value = statement.values[index]!
      validateValue(column(schema, name), value)
      return [name, value]
    }))
    const { rowId, payload } = serialize(schema, row)
    const previous = state.latest(schema.tableId, rowId)
    if (previous?.state === 'live') throw new DatabaseError('CONFLICT', 'Primary key already exists: ' + rowId)
    return write(schema, 'row', rowId, nextVersion(previous?.source.version ?? 0), payload)
  }

  const rowId = lookupKey(schema, statement.where)
  const previous = state.latest(schema.tableId, rowId)
  if (statement.kind === 'delete') {
    return previous?.state === 'live'
      ? write(schema, 'delete', rowId, nextVersion(previous.source.version), new Uint8Array())
      : null
  }
  const key = schema.columns[schema.primaryKey]!.name
  const changes = Object.fromEntries(statement.assignments.map(({ column: name, value }) => {
    if (name === key) throw new DatabaseError('UNSUPPORTED_SQL', 'UPDATE cannot change the primary key')
    validateValue(column(schema, name), value)
    return [name, value]
  }))
  if (previous?.state !== 'live') return null
  const { payload } = serialize(schema, { ...previous.values, ...changes })
  return write(schema, 'row', rowId, nextVersion(previous.source.version), payload)
}

export function bindMutation(state: DatabaseState, statement: Mutation): AppendRecord | null {
  try {
    return bindWrite(state, statement)
  } catch (cause) {
    if (cause instanceof SerializationError) throw new DatabaseError('INVALID_VALUE', cause.message, { cause })
    throw cause
  }
}
