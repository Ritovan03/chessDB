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
