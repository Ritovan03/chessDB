import { expect, it } from 'vitest'
import { recoverDatabase, type RecoveryFrame, type RecoveryPage } from '../../../src/catalog/rebuild/database-state.js'
import { encodeRecord, parseRecord, type RecordInput } from '../../../src/records/framing/format.js'
import { decodeCatalog, encodeCatalog } from '../../../src/records/serialization/catalog.js'
import { fixtureHex } from '../../helpers/pgn-fixtures.js'

const payload = fixtureHex('table-42-page-1')[0]!.subarray(18, -4)

function frame(record: RecordInput, ordinal = 1): RecoveryFrame {
  return { header: parseRecord(encodeRecord(record)), ordinal, firstPly: ordinal, lastPly: ordinal, payload: [...record.payload] }
}

const catalog = (source = payload, ordinal = 1) => frame({
  kind: 'catalog', schemaVersion: 1, rowId: 0, version: 1, payload: source,
}, ordinal)

const row = frame({
  kind: 'row', schemaVersion: 1, rowId: 1, version: 1,
  payload: Buffer.from('075269746f76616e00000015', 'hex'),
})

function page(tableId: number, number: number, ...frames: RecoveryFrame[]): RecoveryPage {
  return { key: { tableId, page: number, stream: 'data' }, frames }
}

it('decodes and re-encodes the frozen catalog in schema order', () => {
  const schema = decodeCatalog(42, 1, payload)
  expect(schema).toEqual({
    tableId: 42, schemaVersion: 1, name: 'users', primaryKey: 0,
    columns: [{ name: 'id', type: 'INT' }, { name: 'name', type: 'TEXT' }, { name: 'age', type: 'INT' }],
  })
  expect(Buffer.from(encodeCatalog(schema))).toEqual(payload)
  expect(Object.isFrozen(schema.columns)).toBe(true)
  expect(Object.isFrozen(schema.columns[0])).toBe(true)
})

it('rejects truncated and malformed catalog payloads', () => {
  for (let count = 0; count < payload.length; count++) {
    expect(() => decodeCatalog(42, 1, payload.subarray(0, count))).toThrow()
  }
  expect(() => decodeCatalog(42, 1, Buffer.concat([payload, Buffer.of(0)]))).toThrow('Trailing')
  expect(() => decodeCatalog(42, 1, Buffer.from('017402000269640102696403', 'hex'))).toThrow('Duplicate')
  expect(() => decodeCatalog(42, 1, Buffer.from('0174010002696402', 'hex'))).toThrow('INT primary key')
  expect(() => decodeCatalog(42, 1, Buffer.from('01ff010002696401', 'hex'))).toThrow('UTF-8')
  expect(() => decodeCatalog(42, 1, Buffer.from('0154010002696401', 'hex'))).toThrow('Noncanonical')
})

it('binds a continuation arriving before its catalog and rejects orphans or conflicting active definitions', () => {
  const continuation = page(42, 2, row)
  const definition = page(42, 1, catalog())
  const state = recoverDatabase([continuation, definition])
  expect(state.latest(42, 1)).toMatchObject({ values: { id: 1, name: 'Ritovan', age: 21 } })
  expect(state.tables).toEqual(recoverDatabase([definition, continuation]).tables)
  expect(() => recoverDatabase([continuation])).toThrow('no matching schema')
  expect(() => recoverDatabase([definition, page(43, 1, catalog())])).toThrow('Conflicting active definitions')
  expect(() => recoverDatabase([definition, page(42, 2, catalog())])).toThrow('Conflicting catalog definitions')
})

it('retains dropped table schemas and never wraps an exhausted table ID', () => {
  const drop = frame({ kind: 'drop', schemaVersion: 1, rowId: 0, version: 2, payload: new Uint8Array() }, 2)
  const state = recoverDatabase([page(0xffff_ffff, 1, catalog(), drop)])
  expect(state.table('users')).toBeUndefined()
  expect(state.schema(0xffff_ffff)?.name).toBe('users')
  expect(() => state.nextTableId()).toThrow('exhausted')
})

it('rejects a tombstone without a live predecessor', () => {
  const tombstone = frame({ kind: 'delete', schemaVersion: 1, rowId: 1, version: 1, payload: new Uint8Array() }, 2)
  expect(() => recoverDatabase([page(42, 1, catalog(), tombstone)])).toThrow('no live predecessor')
})
