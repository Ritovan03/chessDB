export type DatabaseErrorCode =
  | 'CAPACITY_EXCEEDED'
  | 'CONFLICT'
  | 'INVALID_DATA'
  | 'INVALID_VALUE'
  | 'MISSING_GAME'
  | 'READ_ONLY'
  | 'RESULT_LIMIT'
  | 'STALE_WRITE'
  | 'STORAGE_UNAVAILABLE'
  | 'UNKNOWN_COLUMN'
  | 'UNKNOWN_TABLE'
  | 'UNSUPPORTED_PROTOCOL'
  | 'UNSUPPORTED_SQL'
  | 'UPSTREAM_REJECTED'
  | 'WRITE_UNCERTAIN'

export class DatabaseError extends Error {
  constructor(readonly code: DatabaseErrorCode, message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'DatabaseError'
  }
}
