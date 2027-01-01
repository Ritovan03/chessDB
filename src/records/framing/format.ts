import { DatabaseError } from '../../errors.js'
import { ByteReader, ByteWriter, MAX_INT32 } from '../serialization/bytes.js'
import type { PageKey } from './page.js'

const kinds = ['preview', 'catalog', 'row', 'delete', 'drop', 'index'] as const
export type FrameKind = (typeof kinds)[number]
export type PageHeader = PageKey & { readonly previousCrc: number }

export interface FrameHeader {
  kind: FrameKind
  flags: number
  schemaVersion: number
  rowId: number
  version: number
  chunk: number
  count: number
  payloadLength: number
  originalLength?: number
  wholeCrc?: number
}

export const MAX_PARTS = 256
export const MAX_OBJECT_BYTES = 1024 * 1024

export interface HeaderSpan {
  field: string
  startBit: number
  endBit: number
}

export interface Cursor {
  readonly offset: number
  readUint8(): number
  readUvar(): number
  readBytes(length: number): Uint8Array
}

export function invalidFrame(message: string): never {
  throw new DatabaseError('INVALID_DATA', message)
}

export function readU32(cursor: Cursor): number {
  const bytes = cursor.readBytes(4)
  return new DataView(bytes.buffer, bytes.byteOffset, 4).getUint32(0)
}

export function u32(value: number): Uint8Array {
  const bytes = new Uint8Array(4)
  new DataView(bytes.buffer).setUint32(0, value)
  return bytes
}

export function readField<T>(cursor: Cursor, spans: HeaderSpan[], field: string, read: () => T): T {
  const startBit = cursor.offset * 8
  const value = read()
  spans.push({ field, startBit, endBit: cursor.offset * 8 })
  return value
}

export function readFrameHeader(
  cursor: Cursor,
  spans: HeaderSpan[],
  legacy = false,
): { header: FrameHeader; tableId?: number } {
  const byte = (field: string) => readField(cursor, spans, field, () => cursor.readUint8())
  const uvar = (field: string) => readField(cursor, spans, field, () => cursor.readUvar())
  const kind = kinds[byte('kind')]
  if (!kind || (!legacy && kind === 'preview')) invalidFrame('Invalid frame kind')
  const flags = byte('flags')
  if (flags & ~3) invalidFrame('Reserved frame flags')
  if (legacy && flags) throw new DatabaseError('UNSUPPORTED_PROTOCOL', 'Compressed or multipart legacy frames are unsupported')
  const tableId = legacy ? uvar('tableId') : undefined
  const header: FrameHeader = {
    kind, flags, schemaVersion: uvar('schemaVersion'), rowId: uvar('rowId'), version: uvar('version'),
    chunk: uvar('chunk'), count: uvar('count'), payloadLength: uvar('payloadLength'),
  }
  if (flags) {
    header.originalLength = uvar('originalLength')
    header.wholeCrc = readField(cursor, spans, 'wholeCrc', () => readU32(cursor))
  }
  checkFrame(header)
  if (legacy) {
    if (kind === 'preview' ? tableId !== 0 : tableId === 0) invalidFrame('Invalid legacy table ID')
  }
  return tableId === undefined ? { header } : { header, tableId }
}

function checkFrame(header: FrameHeader): void {
  const { kind, flags, schemaVersion, rowId, version, chunk, count, payloadLength, originalLength, wholeCrc } = header
  if (flags & ~3 || chunk >= count || count > MAX_PARTS || Boolean(flags & 2) !== (count > 1) ||
      payloadLength > MAX_OBJECT_BYTES) invalidFrame('Invalid frame bounds')
  if (flags && (!originalLength || originalLength > MAX_OBJECT_BYTES || !payloadLength ||
      (!(flags & 1) && payloadLength >= originalLength) || wholeCrc === undefined ||
      !Number.isInteger(wholeCrc) || wholeCrc < 0 || wholeCrc > 0xffff_ffff)) invalidFrame('Invalid whole-record bounds')
  if (kind === 'preview') {
    if (schemaVersion || rowId || version) invalidFrame('Invalid preview identity')
    return
  }
  if (schemaVersion !== 1) throw new DatabaseError('UNSUPPORTED_PROTOCOL', 'Unsupported schema version')
  if (version === 0 || rowId > MAX_INT32) invalidFrame('Invalid record identity')
  if ((kind === 'catalog' || kind === 'drop' || kind === 'index') && rowId !== 0) {
    invalidFrame('Record kind requires row ID zero')
  }
  if ((kind === 'catalog' && version !== 1) || (kind === 'drop' && version !== 2)) {
    invalidFrame('Invalid catalog event version')
  }
  if ((kind === 'delete' || kind === 'drop') && (payloadLength !== 0 || flags)) invalidFrame('Tombstone has a payload')
  if ((kind === 'catalog' || kind === 'index') && payloadLength === 0) invalidFrame('Metadata payload is empty')
}

export type RecordInput = Pick<FrameHeader, 'schemaVersion' | 'rowId' | 'version'> &
  Partial<Pick<FrameHeader, 'chunk' | 'count' | 'flags' | 'originalLength' | 'wholeCrc'>> & {
  kind: Exclude<FrameKind, 'preview'>
  payload: Uint8Array
}

export function encodeRecord(record: RecordInput): Uint8Array {
  const writer = new ByteWriter()
  const { flags = 0, chunk = 0, count = 1 } = record
  checkFrame({ ...record, flags, chunk, count, payloadLength: record.payload.length })
  writer.writeUint8(kinds.indexOf(record.kind))
  writer.writeUint8(flags)
  for (const value of [record.schemaVersion, record.rowId, record.version, chunk, count, record.payload.length]) {
    writer.writeUvar(value)
  }
  if (flags) {
    writer.writeUvar(record.originalLength!)
    writer.writeBytes(u32(record.wholeCrc!))
  }
  writer.writeBytes(record.payload)
  return writer.finish()
}

export function parseRecord(bytes: Uint8Array): FrameHeader {
  const cursor = new ByteReader(bytes)
  const { header } = readFrameHeader(cursor, [])
  if (cursor.remaining !== header.payloadLength) invalidFrame('Record payload length mismatch')
  return header
}
