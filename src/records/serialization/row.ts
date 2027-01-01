import type { Column, TableSchema } from '../../catalog/schema/table-schema.js'
import { ByteReader, ByteWriter, MAX_INT32 } from './bytes.js'
import { SerializationError } from './serialization-error.js'

export type Value = number | string | boolean

export interface FieldSpan {
  column: string
  startBit: number
  endBit: number
}

interface RowSpans {
  fields: FieldSpan[]
  lengthPrefixes: FieldSpan[]
}

export interface RowBytes extends RowSpans {
  rowId: number
  payload: Uint8Array
}

export interface DecodedRow extends RowSpans {
  row: Record<string, Value>
}

const MAX_TEXT_BYTES = 64 * 1024
const MAX_PAYLOAD_BYTES = 1024 * 1024
const utf8Encoder = new TextEncoder()
// In TextDecoder, ignoreBOM keeps U+FEFF in the decoded value.
const utf8Decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

function checkSchema(schema: TableSchema): { key: Column; names: Set<string> } {
  const key = Number.isInteger(schema.primaryKey) ? schema.columns[schema.primaryKey] : undefined
  if (key?.type !== 'INT') throw new SerializationError('Expected one INT primary key', null)

  const names = new Set<string>()
  for (const column of schema.columns) {
    if (!column || typeof column.name !== 'string' || column.name === '') {
      throw new SerializationError('Invalid column name', null)
    }
    if (names.has(column.name)) throw new SerializationError('Duplicate field', null, column.name)
    if (column.type !== 'INT' && column.type !== 'TEXT' && column.type !== 'BOOLEAN') {
      throw new SerializationError('Unsupported column type', null, column.name)
    }
    names.add(column.name)
  }
  return { key, names }
}

function checkRowId(value: unknown, column: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > MAX_INT32) {
    throw new SerializationError('Expected a nonnegative INT32 row ID', null, column)
  }
  // The integer wire format has a single zero.
  return value + 0
}

function fieldValue(row: Readonly<Record<string, Value>>, column: string, offset: number | null): Value {
  const value = Object.hasOwn(row, column) ? row[column] : undefined
  if (value === undefined) throw new SerializationError('Missing field', offset, column)
  return value
}

function span(column: string, start: number, end: number): FieldSpan {
  return { column, startBit: start * 8, endBit: end * 8 }
}

function writeField(writer: ByteWriter, column: Column, value: Value, spans: RowSpans): void {
  let start = writer.offset
  try {
    switch (column.type) {
      case 'INT':
        if (typeof value !== 'number') throw new SerializationError('Expected a signed INT32', start)
        writer.writeInt32(value)
        break
      case 'BOOLEAN':
        if (typeof value !== 'boolean') throw new SerializationError('Expected a BOOLEAN', start)
        writer.writeUint8(value ? 1 : 0)
        break
      case 'TEXT': {
        if (typeof value !== 'string') throw new SerializationError('Expected TEXT', start)
        if (value.length > MAX_TEXT_BYTES) throw new SerializationError('TEXT exceeds 64 KiB', start)
        if (!value.isWellFormed()) throw new SerializationError('Expected well-formed Unicode text', start)
        const bytes = utf8Encoder.encode(value)
        if (bytes.length > MAX_TEXT_BYTES) throw new SerializationError('TEXT exceeds 64 KiB', start)
        writer.writeUvar(bytes.length)
        spans.lengthPrefixes.push(span(column.name, start, writer.offset))
        start = writer.offset
        writer.writeBytes(bytes)
        break
      }
    }
  } catch (error) {
    if (!(error instanceof SerializationError)) throw error
    throw new SerializationError(error.detail, error.byteOffset, column.name, { cause: error })
  }
  spans.fields.push(span(column.name, start, writer.offset))
}

function readField(reader: ByteReader, column: Column, spans: RowSpans): Value {
  let start = reader.offset
  let value: Value
  try {
    switch (column.type) {
      case 'INT':
        value = reader.readInt32()
        break
      case 'BOOLEAN': {
        const code = reader.readUint8()
        if (code > 1) throw new SerializationError('Invalid BOOLEAN code', start)
        value = code === 1
        break
      }
      case 'TEXT': {
        const length = reader.readUvar()
        if (length > MAX_TEXT_BYTES) throw new SerializationError('TEXT exceeds 64 KiB', start)
        spans.lengthPrefixes.push(span(column.name, start, reader.offset))
        start = reader.offset
        const bytes = reader.readBytes(length)
        try {
          value = utf8Decoder.decode(bytes)
        } catch (cause) {
          throw new SerializationError('Invalid UTF-8', start, null, { cause })
        }
        break
      }
    }
  } catch (error) {
    if (!(error instanceof SerializationError)) throw error
    throw new SerializationError(error.detail, error.byteOffset, column.name, { cause: error })
  }
  spans.fields.push(span(column.name, start, reader.offset))
  return value
}

export function serialize(schema: TableSchema, row: Readonly<Record<string, Value>>): RowBytes {
  const { key, names } = checkSchema(schema)
  if (row === null || typeof row !== 'object' || Array.isArray(row)) {
    throw new SerializationError('Expected a row object', null)
  }
  const rowId = checkRowId(fieldValue(row, key.name, null), key.name)
  for (const name of Reflect.ownKeys(row)) {
    if (typeof name !== 'string' || !names.has(name)) {
      throw new SerializationError('Unexpected field', null, String(name))
    }
  }

  const writer = new ByteWriter(MAX_PAYLOAD_BYTES)
  const spans: RowSpans = { fields: [], lengthPrefixes: [] }
  for (const column of schema.columns) {
    if (column === key) continue
    writeField(writer, column, fieldValue(row, column.name, writer.offset), spans)
  }
  return { rowId, payload: writer.finish(), ...spans }
}

export function deserialize(schema: TableSchema, rowId: number, payload: Uint8Array): DecodedRow {
  const { key } = checkSchema(schema)
  const id = checkRowId(rowId, key.name)
  if (payload.length > MAX_PAYLOAD_BYTES) {
    throw new SerializationError('Row payload exceeds 1 MiB', MAX_PAYLOAD_BYTES)
  }

  const reader = new ByteReader(payload)
  const spans: RowSpans = { fields: [], lengthPrefixes: [] }
  const entries = schema.columns.map((column): [string, Value] => [
    column.name,
    column === key ? id : readField(reader, column, spans),
  ])
  if (reader.remaining > 0) throw new SerializationError('Trailing bytes', reader.offset)
  return { row: Object.fromEntries(entries), ...spans }
}
