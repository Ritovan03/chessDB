import { z } from 'zod'
import type { TableSchema } from '../catalog/schema/table-schema.js'
import { MAX_INT32, MAX_UVAR, MIN_INT32 } from '../records/serialization/bytes.js'
import type { Value } from '../records/serialization/row.js'
import type { RowVersion } from '../records/versions/history.js'

const identifier = z.string().regex(/^[a-z_][a-z0-9_]*$/)
const entry = z.tuple([
  z.union([z.number().int().min(MIN_INT32).max(MAX_INT32), z.boolean(), z.string().refine((key) => key.isWellFormed())]),
  z.number().int().min(0).max(MAX_INT32), z.number().int().min(1).max(MAX_UVAR),
])
const storedIndex = z.tuple([z.literal(1), identifier, identifier, z.array(entry)])
type Entry = z.infer<typeof entry>
export interface IndexSnapshot {
  readonly name: string
  readonly column: string
  readonly version: number
  readonly ready: boolean
  lookup(key: Value): Iterable<number>
}

function compareKey(a: Value, b: Value) {
  if (typeof a === 'string' && typeof b === 'string') return Buffer.compare(Buffer.from(a), Buffer.from(b))
  return Number(a) - Number(b)
}

export function indexBytes(name: string, column: string, rows: Iterable<RowVersion & { state: 'live' }>) {
  const entries: Entry[] = Array.from(rows, ({ source, values }) => [values[column]!, source.rowId, source.version])
  entries.sort(([a, row], [b, other]) => compareKey(a, b) || row - other)
  return Buffer.from(JSON.stringify([1, name, column, entries]))
}

export function recoverIndex(
  schema: TableSchema, version: number, bytes: Uint8Array, rows: Iterable<RowVersion & { state: 'live' }>,
): IndexSnapshot | undefined {
  try {
    const [, name, column, entries] = storedIndex.parse(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)))
    if (schema.columns.findIndex((part) => part.name === column) < 0 || schema.columns[schema.primaryKey]?.name === column) return
    const ready = Buffer.from(bytes).equals(indexBytes(name, column, rows))
    return Object.freeze({
      name, column, version, ready,
      *lookup(key: Value) {
        if (!ready) return
        let lo = 0
        let hi = entries.length
        while (lo < hi) {
          const mid = Math.floor((lo + hi) / 2)
          if (compareKey(entries[mid]![0], key) < 0) lo = mid + 1
          else hi = mid
        }
        for (let at = lo; at < entries.length && compareKey(entries[at]![0], key) === 0; at++) yield entries[at]![1]
      },
    })
  } catch { return }
}
