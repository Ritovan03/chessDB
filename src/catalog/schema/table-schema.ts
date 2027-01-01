import { DatabaseError } from '../../errors.js'

export interface Column {
  readonly name: string
  readonly type: 'INT' | 'TEXT' | 'BOOLEAN'
}

export interface TableSchema {
  readonly tableId: number
  readonly name: string
  readonly schemaVersion: number
  readonly columns: readonly Column[]
  readonly primaryKey: number
}
export function normalizeIdentifier(value: string): string {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(value)) {
    throw new DatabaseError('INVALID_DATA', 'Invalid unquoted identifier ' + JSON.stringify(value))
  }
  return value.toLowerCase()
}

export function freezeSchema(schema: TableSchema): TableSchema {
  const name = normalizeIdentifier(schema.name)
  if (!Number.isInteger(schema.primaryKey) || schema.columns[schema.primaryKey]?.type !== 'INT') {
    throw new DatabaseError('INVALID_DATA', 'A table requires one INT primary key')
  }
  const names = new Set<string>()
  const columns = schema.columns.map((column) => {
    const name = normalizeIdentifier(column.name)
    if (names.has(name)) throw new DatabaseError('INVALID_DATA', 'Duplicate column ' + name)
    if (column.type !== 'INT' && column.type !== 'TEXT' && column.type !== 'BOOLEAN') {
      throw new DatabaseError('INVALID_DATA', 'Unsupported column type')
    }
    names.add(name)
    return Object.freeze({ name, type: column.type })
  })
  return Object.freeze({ ...schema, name, columns: Object.freeze(columns) })
}
