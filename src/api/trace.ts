import { Chess } from 'chess.js'
import type { TableSchema } from '../catalog/schema/table-schema.js'
import { u32 } from '../records/framing/format.js'
import { decodeLegacy, decodePage, encodePagePrefix } from '../records/framing/pgn-page.js'
import { deserialize } from '../records/serialization/row.js'
import type { SnapshotPage } from '../sql/engine.js'
import type { DatabaseState } from '../catalog/rebuild/database-state.js'

export function tracedPage(pgn: string, database?: DatabaseState) {
  const decoded = decodePage(pgn)
  const { header, prefixSpans, frames, finalCrc } = decoded.details
  const board = new Chess()
  return {
    key: decoded.key, pgn, header, prefixSpans, finalCrc,
    records: frames.map(({ trace, payload, ...frame }, index) => ({
      ...frame,
      action: frame.header.kind === 'row' && (frame.header.version === 1 || database?.history(header.tableId, frame.header.rowId)
        .some(({ source, state }) => source.version === frame.header.version - 1 && state === 'deleted')) ? 'insert'
        : frame.header.kind === 'row' ? 'update' : frame.header.kind,
      payloadHex: Buffer.from(payload).toString('hex'),
      hex: Buffer.concat([
        ...(index === 0 ? [encodePagePrefix(header)] : []), decoded.records[index]!, u32(frame.checksum),
      ]).toString('hex'),
      moves: trace.map((move) => {
        const { after, before } = board.move(move.san)
        return { ...move, ordinal: frame.ordinal, fen: after, before }
      }),
    })),
  }
}

export function tracedPreview(pgn: string) {
  const { header, bytes, payload, checksum, headerSpans, trace } = decodeLegacy(pgn)
  if (header.kind !== 'preview') return null
  const board = new Chess()
  return {
    format: 'LDB1' as const, pgn, header, checksum, headerSpans, moves: trace.map((move) => {
      const { before, after } = board.move(move.san)
      return { ...move, before, fen: after }
    }),
    hex: Buffer.from(bytes).toString('hex'), payloadHex: Buffer.from(payload).toString('hex'),
  }
}

type RecordTrace = ReturnType<typeof tracedPage>['records'][number]

export function rowFields(schema: TableSchema, rowId: number, record: RecordTrace, payload: Uint8Array, offset: number) {
  const key = schema.columns[schema.primaryKey]!.name
  const id = record.headerSpans.find(({ field }) => field === 'rowId')!
  const primary = { column: key, startBit: id.startBit, endBit: id.endBit }
  if (record.header.kind !== 'row' || (record.header.flags & 1)) return [primary]
  const { fields, lengthPrefixes } = deserialize(schema, rowId, payload)
  const cutoff = offset + record.header.payloadLength * 8
  return [primary, ...[...fields, ...lengthPrefixes].flatMap(({ column, startBit, endBit }) => {
    if (startBit === endBit ? startBit < offset || startBit > cutoff : startBit >= cutoff || endBit <= offset) return []
    return [{
      column,
      startBit: record.payloadStartBit + Math.max(0, startBit - offset),
      endBit: record.payloadStartBit + Math.min(cutoff, endBit) - offset,
    }]
  })]
}

export function tablePages(pages: readonly SnapshotPage[], tableId: number, stream: 'data' | 'index') {
  return pages.filter(({ key }) => key.tableId === tableId && key.stream === stream)
    .sort((a, b) => a.key.page - b.key.page)
}
