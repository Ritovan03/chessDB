import { freezeSchema, type Column, type TableSchema } from '../../catalog/schema/table-schema.js'
import { ByteReader, ByteWriter, MAX_UVAR } from './bytes.js'
import { SerializationError } from './serialization-error.js'

const codes = [undefined, 'INT', 'TEXT', 'BOOLEAN'] as const
const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
const MAX_NAME_BYTES = 64 * 1024

function writeName(writer: ByteWriter, name: string): void {
  const bytes = encoder.encode(name)
  if (bytes.length > MAX_NAME_BYTES) throw new SerializationError('Identifier exceeds 64 KiB', writer.offset, name)
  writer.writeUvar(bytes.length)
  writer.writeBytes(bytes)
}

function readName(reader: ByteReader): string {
  const start = reader.offset
  const length = reader.readUvar()
  if (length === 0 || length > MAX_NAME_BYTES) throw new SerializationError('Invalid identifier length', start)
  const bytes = reader.readBytes(length)
  let name: string
  try {
    name = decoder.decode(bytes)
  } catch (cause) {
    throw new SerializationError('Invalid UTF-8 identifier', start, null, { cause })
  }
  if (!/^[a-z_][a-z0-9_]*$/.test(name)) throw new SerializationError('Noncanonical identifier', start, name)
  return name
}

export function encodeCatalog(definition: TableSchema): Uint8Array {
  const schema = freezeSchema(definition)
  const writer = new ByteWriter(1024 * 1024)
  writeName(writer, schema.name)
  writer.writeUvar(schema.columns.length)
  writer.writeUvar(schema.primaryKey)
  for (const column of schema.columns) {
    writeName(writer, column.name)
    writer.writeUint8(codes.indexOf(column.type))
  }
  return writer.finish()
}

export function decodeCatalog(tableId: number, schemaVersion: number, payload: Uint8Array): TableSchema {
  if (!Number.isInteger(tableId) || tableId < 1 || tableId > MAX_UVAR || schemaVersion !== 1) {
    throw new SerializationError('Invalid catalog identity', null)
  }
  if (payload.length > 1024 * 1024) throw new SerializationError('Catalog payload exceeds 1 MiB', 0)
  const reader = new ByteReader(payload)
  const name = readName(reader)
  const count = reader.readUvar()
  const primaryKey = reader.readUvar()
  if (primaryKey >= count || count > Math.floor(reader.remaining / 3)) {
    throw new SerializationError('Invalid column count or primary-key ordinal', reader.offset)
  }
  const columns: Column[] = []
  for (let index = 0; index < count; index++) {
    const name = readName(reader)
    const type = codes[reader.readUint8()]
    if (!type) throw new SerializationError('Unknown column type', reader.offset - 1, name)
    columns.push({ name, type })
  }
  if (reader.remaining) throw new SerializationError('Trailing catalog bytes', reader.offset)
  return freezeSchema({ tableId, schemaVersion, name, primaryKey, columns })
}
