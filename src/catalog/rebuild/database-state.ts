import { DatabaseError } from '../../errors.js'
import type { FrameHeader } from '../../records/framing/format.js'
import type { PageKey } from '../../records/framing/page.js'
import { MAX_UVAR } from '../../records/serialization/bytes.js'
import { decodeCatalog } from '../../records/serialization/catalog.js'
import { deserialize } from '../../records/serialization/row.js'
import type { RowLocation, RowVersion } from '../../records/versions/history.js'
import type { TableSchema } from '../schema/table-schema.js'
import { assemble } from '../../records/chunks/assemble.js'
import { recoverIndex, type IndexSnapshot } from '../../indexing/snapshot.js'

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
  index(tableId: number): IndexSnapshot | undefined
  indexVersion(tableId: number): number
}

function* pageParts(pages: readonly RecoveryPage[]) {
  for (const { key, frames } of pages) {
    for (const frame of frames ?? []) yield { ...frame, page: key.page }
  }
}

export function recoverDatabase(pages: readonly RecoveryPage[]): DatabaseState {
  const ordered = pages.filter(({ key }) => key.stream === 'data').sort((a, b) =>
    a.key.tableId - b.key.tableId || a.key.page - b.key.page)
  const definitions = new Map<number, TableSchema>()
  const active = new Map<string, TableSchema>()
  const dropped = new Set<number>()
  const versions = new Map<number, Map<number, RowVersion[]>>()
  let highestId = 0

  function fail(tableId: number, frame: RowLocation, cause: unknown): never {
    const detail = cause instanceof Error ? cause.message : String(cause)
    throw new DatabaseError('INVALID_DATA',
      'Table ' + tableId + ', page ' + frame.page + ', record ' + frame.ordinal + ': ' + detail,
      { cause })
  }

  for (const [tableId, stream] of Map.groupBy(ordered, ({ key }) => key.tableId)) {
    for (const { header, payload, parts } of assemble(pageParts(stream))) {
      try {
        const { kind, schemaVersion, rowId, version } = header
        if (dropped.has(tableId)) throw new Error('Record after DROP')
        if (kind === 'catalog') {
          if (definitions.has(tableId)) throw new Error('Conflicting catalog definitions')
          const schema = decodeCatalog(tableId, schemaVersion, payload)
          definitions.set(tableId, schema)
          highestId = Math.max(highestId, tableId)
          continue
        }
        const schema = definitions.get(tableId)
        if (!schema || schema.schemaVersion !== schemaVersion) throw new Error('Record has no matching schema')
        if (kind === 'drop') {
          dropped.add(tableId)
          continue
        }
        if (kind !== 'row' && kind !== 'delete') throw new Error('Unexpected record in the data stream')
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
        const locations = Object.freeze(parts.map(({ page, ordinal, firstPly, lastPly }) =>
          Object.freeze({ page, ordinal, firstPly, lastPly })))
        const location = locations[0]!
        if (kind === 'delete') {
          if (previous?.state !== 'live') throw new Error('Tombstone has no live predecessor')
          history.push(Object.freeze({ state: 'deleted', source, location }))
        } else {
          const { row } = deserialize(schema, rowId, payload)
          history.push(Object.freeze({
            state: 'live', source, location, values: Object.freeze(row),
            ...(locations.length > 1 && { locations }),
          }))
        }
      } catch (cause) {
        fail(tableId, parts[0]!, cause)
      }
    }
  }

  for (const schema of definitions.values()) {
    if (dropped.has(schema.tableId)) continue
    if (active.has(schema.name)) throw new DatabaseError('INVALID_DATA', 'Conflicting active definitions for ' + schema.name)
    active.set(schema.name, schema)
  }

  function* liveRows(tableId: number): Iterable<RowVersion & { state: 'live' }> {
    if (dropped.has(tableId)) return
    for (const history of versions.get(tableId)?.values() ?? []) {
      const latest = history.at(-1)
      if (latest?.state === 'live') yield latest
    }
  }
  const indexes = new Map<number, IndexSnapshot>()
  const indexVersions = new Map<number, number>()
  const streams = Map.groupBy(pages.filter(({ key }) => key.stream === 'index'), ({ key }) => key.tableId)
  for (const [tableId, stream] of streams) {
    const schema = definitions.get(tableId)
    if (!schema || dropped.has(tableId)) continue
    let latest: { header: Readonly<FrameHeader>; payload: Uint8Array } | undefined
    for (const record of assemble(pageParts(stream.sort((a, b) => a.key.page - b.key.page)))) {
      latest = record
    }
    if (latest) {
      indexVersions.set(tableId, latest.header.version)
      const index = recoverIndex(schema, latest.header.version, latest.payload, liveRows(tableId))
      if (index) indexes.set(tableId, index)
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
    liveRows,
    index: (tableId: number) => indexes.get(tableId),
    indexVersion: (tableId: number) => indexVersions.get(tableId) ?? 0,
  })
}
