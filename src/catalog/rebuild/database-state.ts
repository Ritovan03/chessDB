import { DatabaseError } from '../../errors.js'
import type { FrameHeader } from '../../records/framing/format.js'
import type { PageKey } from '../../records/framing/page.js'
import { MAX_UVAR } from '../../records/serialization/bytes.js'
import { decodeCatalog } from '../../records/serialization/catalog.js'
import { deserialize } from '../../records/serialization/row.js'
import type { RowLocation, RowVersion } from '../../records/versions/history.js'
import type { TableSchema } from '../schema/table-schema.js'

export interface RecoveryFrame extends Omit<RowLocation, 'page'> {
  readonly header: Readonly<FrameHeader>
  readonly payload: readonly number[]
}

export interface RecoveryPage {
  readonly key: PageKey
  readonly frames?: readonly RecoveryFrame[]
}

export interface DatabaseState {
  readonly tables: readonly TableSchema[]
  table(name: string): TableSchema | undefined
  schema(tableId: number): TableSchema | undefined
  nextTableId(): number
  latest(tableId: number, rowId: number): RowVersion | undefined
  history(tableId: number, rowId: number): readonly RowVersion[]
  liveRows(tableId: number): Iterable<RowVersion & { state: 'live' }>
}

export function recoverDatabase(pages: readonly RecoveryPage[]): DatabaseState {
  const ordered = pages.filter(({ key }) => key.stream === 'data').sort((a, b) =>
    a.key.tableId - b.key.tableId || a.key.page - b.key.page)
  const definitions = new Map<number, TableSchema>()
  const active = new Map<string, TableSchema>()
  const dropped = new Set<number>()
  const versions = new Map<number, Map<number, RowVersion[]>>()
  let highestId = 0

  function fail(page: RecoveryPage, frame: RecoveryFrame, cause: unknown): never {
    const detail = cause instanceof Error ? cause.message : String(cause)
    throw new DatabaseError('INVALID_DATA',
      'Table ' + page.key.tableId + ', page ' + page.key.page + ', record ' + frame.ordinal + ': ' + detail,
      { cause })
  }

  // Resolve definitions before binding any row payload, regardless of scan order.
  for (const page of ordered) {
    const { tableId } = page.key
    for (const frame of page.frames ?? []) {
      try {
        const { kind, schemaVersion } = frame.header
        if (dropped.has(tableId)) throw new Error('Record after DROP')
        if (kind === 'catalog') {
          if (definitions.has(tableId)) throw new Error('Conflicting catalog definitions')
          const schema = decodeCatalog(tableId, schemaVersion, Uint8Array.from(frame.payload))
          definitions.set(tableId, schema)
          highestId = Math.max(highestId, tableId)
        } else if (kind === 'drop') {
          if (definitions.get(tableId)?.schemaVersion !== schemaVersion) throw new Error('DROP has no matching schema')
          dropped.add(tableId)
        }
      } catch (cause) {
        fail(page, frame, cause)
      }
    }
  }
  for (const schema of definitions.values()) {
    if (dropped.has(schema.tableId)) continue
    if (active.has(schema.name)) throw new DatabaseError('INVALID_DATA', 'Conflicting active definitions for ' + schema.name)
    active.set(schema.name, schema)
  }

  for (const page of ordered) {
    const { tableId } = page.key
    for (const frame of page.frames ?? []) {
      const { kind, schemaVersion, rowId, version } = frame.header
      if (kind !== 'row' && kind !== 'delete') continue
      try {
        const schema = definitions.get(tableId)
        if (!schema || schema.schemaVersion !== schemaVersion) throw new Error('Row has no matching schema')
        let table = versions.get(tableId)
        if (!table) {
          table = new Map()
          versions.set(tableId, table)
        }
        let history = table.get(rowId)
        if (!history) {
          history = []
          table.set(rowId, history)
        }
        const previous = history.at(-1)
        if (version !== (previous?.source.version ?? 0) + 1) throw new Error('Nonconsecutive version for row ' + rowId)
        const source = Object.freeze({ tableId, rowId, version })
        const { ordinal, firstPly, lastPly } = frame
        const location = Object.freeze({ page: page.key.page, ordinal, firstPly, lastPly })
        if (kind === 'delete') {
          if (previous?.state !== 'live') throw new Error('Tombstone has no live predecessor')
          history.push(Object.freeze({ state: 'deleted', source, location }))
        } else {
          const { row } = deserialize(schema, rowId, Uint8Array.from(frame.payload))
          history.push(Object.freeze({ state: 'live', source, location, values: Object.freeze(row) }))
        }
      } catch (cause) {
        fail(page, frame, cause)
      }
    }
  }

  return Object.freeze({
    tables: Object.freeze([...active.values()]),
    table: (name: string) => active.get(name),
    schema: (tableId: number) => definitions.get(tableId),
    nextTableId() {
      if (highestId === MAX_UVAR) throw new DatabaseError('CAPACITY_EXCEEDED', 'Table IDs are exhausted')
      return highestId + 1
    },
    latest: (tableId: number, rowId: number) => versions.get(tableId)?.get(rowId)?.at(-1),
    history: (tableId: number, rowId: number) => Object.freeze(versions.get(tableId)?.get(rowId)?.toReversed() ?? []),
    *liveRows(tableId: number) {
      if (dropped.has(tableId)) return
      for (const history of versions.get(tableId)?.values() ?? []) {
        const latest = history.at(-1)
        if (latest?.state === 'live') yield latest
      }
    },
  })
}
