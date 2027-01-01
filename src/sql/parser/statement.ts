import type { Column } from '../../catalog/schema/table-schema.js'
import type { Value } from '../../records/serialization/row.js'

export type Comparison = '=' | '!=' | '<>' | '<' | '<=' | '>' | '>='
export type Predicate =
  | { kind: 'comparison'; column: string; operator: Comparison; value: Value }
  | { kind: 'AND' | 'OR'; left: Predicate; right: Predicate }

export type Statement =
  | { kind: 'create-index'; table: string; name: string; column: string }
  | { kind: 'create'; table: string; columns: Column[]; primaryKey: number }
  | { kind: 'insert'; table: string; columns: string[] | null; values: Value[] }
  | { kind: 'select'; table: string; columns: string[] | '*'; where: Predicate | null }
  | { kind: 'update'; table: string; assignments: { column: string; value: Value }[]; where: Predicate }
  | { kind: 'delete'; table: string; where: Predicate }
  | { kind: 'drop'; table: string }
