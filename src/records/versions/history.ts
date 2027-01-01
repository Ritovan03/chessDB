import type { Value } from '../serialization/row.js'

export interface RowRef {
  readonly tableId: number
  readonly rowId: number
  readonly version: number
}

export interface RowLocation {
  readonly page: number
  readonly ordinal: number
  readonly firstPly: number
  readonly lastPly: number
}

interface VersionOrigin {
  readonly source: RowRef
  readonly location: RowLocation
  readonly locations?: readonly RowLocation[]
}

export type RowVersion = VersionOrigin & (
  | { readonly state: 'live'; readonly values: Readonly<Record<string, Value>> }
  | { readonly state: 'deleted' }
)
