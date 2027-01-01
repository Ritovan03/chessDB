export type DatabaseErrorCode =
  | 'CAPACITY_EXCEEDED'
  | 'INVALID_DATA'
  | 'MISSING_GAME'
  | 'READ_ONLY'
  | 'STALE_WRITE'
  | 'STORAGE_UNAVAILABLE'
  | 'UNSUPPORTED_PROTOCOL'
  | 'WRITE_UNCERTAIN'

export class DatabaseError extends Error {
  constructor(readonly code: DatabaseErrorCode, message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'DatabaseError'
  }
}
