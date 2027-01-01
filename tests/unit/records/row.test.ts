import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import type { TableSchema } from '../../../src/catalog/schema/table-schema.js'
import { deserialize, serialize } from '../../../src/records/serialization/row.js'
import { SerializationError } from '../../../src/records/serialization/serialization-error.js'

const users = {
  tableId: 42,
  name: 'users',
  schemaVersion: 1,
  primaryKey: 0,
  columns: [{ name: 'id', type: 'INT' }, { name: 'name', type: 'TEXT' }, { name: 'age', type: 'INT' }],
} as const satisfies TableSchema

const typed = {
  ...users,
  primaryKey: 2,
  columns: [...users.columns.slice(1), users.columns[0], { name: 'active', type: 'BOOLEAN' }],
} as const satisfies TableSchema

function bytes(hex: string): Uint8Array {
  return Uint8Array.from(Buffer.from(hex, 'hex'))
}

describe('row serialization', () => {
  it('matches the worked INSERT vector in both directions', () => {
    const row = { id: 1, name: 'Ritovan', age: 21 }
    const payload = bytes('075269746f76616e00000015')
    const spans = {
      fields: [{ column: 'name', startBit: 8, endBit: 64 }, { column: 'age', startBit: 64, endBit: 96 }],
      lengthPrefixes: [{ column: 'name', startBit: 0, endBit: 8 }],
    }
    expect(serialize(users, row)).toEqual({ rowId: 1, payload, ...spans })
    expect(serialize(users, { age: 21, name: 'Ritovan', id: 1 }).payload).toEqual(payload)
    expect(deserialize(users, 1, payload)).toEqual({ row, ...spans })
  })

  it.each([
    { name: '', age: -0x8000_0000, active: false, hex: '008000000000', nameEnd: 8 },
    { name: '\0🦊', age: 0x7fff_ffff, active: true, hex: '0500f09fa68a7fffffff01', nameEnd: 48 },
    { name: '\uFEFFe\u0301', age: -1, active: true, hex: '06efbbbf65cc81ffffffff01', nameEnd: 56 },
  ])('recovers $name with exact UTF-8 and int32 bytes', ({ name, age, active, hex, nameEnd }) => {
    const row = { id: 0, name, age, active }
    const payload = bytes(hex)
    const encoded = serialize(typed, row)
    expect(encoded.payload).toEqual(payload)
    expect(encoded.fields).toEqual([
      { column: 'name', startBit: 8, endBit: nameEnd },
      { column: 'age', startBit: nameEnd, endBit: nameEnd + 32 },
      { column: 'active', startBit: nameEnd + 32, endBit: nameEnd + 40 },
    ])
    expect(deserialize(typed, 0, payload)).toEqual({
      row, fields: encoded.fields, lengthPrefixes: encoded.lengthPrefixes,
    })
  })

  it('permits key-only rows and rejects payload bytes after them', () => {
    const schema = { ...users, columns: [users.columns[0]] }
    const row = { id: 0x7fff_ffff }
    const payload = new Uint8Array()
    expect(serialize(schema, row)).toEqual({ rowId: row.id, payload, fields: [], lengthPrefixes: [] })
    expect(deserialize(schema, row.id, payload)).toEqual({ row, fields: [], lengthPrefixes: [] })
    expect(() => deserialize(schema, row.id, Uint8Array.of(0))).toThrow('Trailing bytes at byte 0')
  })

  it('uses byte lengths and separately traces multibyte prefixes at the TEXT limit', () => {
    const row = { id: 1, name: '🦊'.repeat(16_384), age: 21 }
    const encoded = serialize(users, row)
    expect(encoded.payload.subarray(0, 3)).toEqual(bytes('808004'))
    expect(encoded.lengthPrefixes).toEqual([{ column: 'name', startBit: 0, endBit: 24 }])
    expect(encoded.fields[0]).toEqual({ column: 'name', startBit: 24, endBit: 524_312 })
    expect(deserialize(users, 1, encoded.payload).row).toEqual(row)
    expect(() => serialize(users, { ...row, name: `${row.name}é` })).toThrow('TEXT exceeds 64 KiB')
  })

  it('preserves column names that also exist on Object.prototype', () => {
    const schema = { ...users, columns: [users.columns[0], { name: '__proto__', type: 'TEXT' }] } as const
    const row = { id: 1, ['__proto__']: 'value' }
    const decoded = deserialize(schema, 1, serialize(schema, row).payload).row
    expect(Object.hasOwn(decoded, '__proto__')).toBe(true)
    expect(Object.getPrototypeOf(decoded)).toBe(Object.prototype)
    expect(decoded).toEqual(row)
  })

  it.each([
    [{ id: -1, name: '', age: 0 }, 'id', null],
    [{ id: 0x8000_0000, name: '', age: 0 }, 'id', null],
    [{ id: 1, name: '' }, 'age', 1],
    [{ id: 1, name: '', age: 0, extra: true }, 'extra', null],
    [{ id: 1, name: '', age: 0x8000_0000 }, 'age', 1],
    [{ id: 1, name: '', age: -0x8000_0001 }, 'age', 1],
    [{ id: 1, name: '', age: 3.2 }, 'age', 1],
    [{ id: 1, name: '', age: '21' }, 'age', 1],
    [{ id: 1, name: '\ud800', age: 0 }, 'name', 0],
    [{ id: 1, name: '\udc00', age: 0 }, 'name', 0],
  ] as const)('rejects invalid values or row shape %#', (row, column, byteOffset) => {
    expect(() => serialize(users, row)).toThrow(expect.objectContaining({ column, byteOffset }))
  })

  it('rejects invalid schemas and non-boolean values', () => {
    const row = { id: 1, name: '', age: 0 }
    expect(() => serialize({ ...users, primaryKey: 1 }, row)).toThrow('Expected one INT primary key')
    expect(() => serialize({ ...users, columns: [...users.columns, users.columns[1]] }, row))
      .toThrow(expect.objectContaining({ column: 'name', detail: 'Duplicate field' }))
    expect(() => serialize(typed, { ...row, active: 1 })).toThrow(expect.objectContaining({ column: 'active', byteOffset: 5 }))
    expect(() => deserialize(users, -1, bytes('0000000000'))).toThrow('nonnegative INT32 row ID')
  })

  it.each([
    ['80', 'name', 1, 'Truncated'], ['02ff', 'name', 1, 'Truncated'],
    ['02c080', 'name', 1, 'Invalid UTF-8'], ['03eda080', 'name', 1, 'Invalid UTF-8'],
    ['01f0', 'name', 1, 'Invalid UTF-8'], ['8000', 'name', 0, 'Non-canonical'],
    ['818004', 'name', 0, 'TEXT exceeds 64 KiB'], ['000000', 'age', 1, 'Truncated'],
    ['000000000002', 'active', 5, 'Invalid BOOLEAN'], ['000000000000ff', null, 6, 'Trailing bytes'],
  ] as const)('rejects malformed payload %s with location', (hex, column, byteOffset, message) => {
    const decode = () => deserialize(typed, 0, bytes(hex))
    expect(decode).toThrow(SerializationError)
    expect(decode).toThrow(expect.objectContaining({ column, byteOffset, message: expect.stringContaining(message) }))
  })

  it('bounds whole row payloads', () => {
    const columns = Array.from({ length: 16 }, (_, index) => ({ name: `text${index}`, type: 'TEXT' } as const))
    const schema = { ...users, columns: [users.columns[0], ...columns] }
    const row = { id: 1, ...Object.fromEntries(columns.map(({ name }) => [name, 'a'.repeat(65_536)])) }
    expect(() => serialize(schema, row)).toThrow(expect.objectContaining({ column: 'text15', detail: 'Byte limit exceeded' }))
    expect(() => deserialize(schema, 1, new Uint8Array(1_048_577))).toThrow('Row payload exceeds 1 MiB')
  })

  it('round-trips seeded mixed values with matching spans', () => {
    const values = fc.record({
      id: fc.integer({ min: 0, max: 0x7fff_ffff }),
      name: fc.string({ unit: 'binary', maxLength: 200 }),
      age: fc.integer({ min: -0x8000_0000, max: 0x7fff_ffff }),
      active: fc.boolean(),
    })
    fc.assert(fc.property(values, (row) => {
      const { rowId, payload, fields, lengthPrefixes } = serialize(typed, row)
      expect(deserialize(typed, rowId, payload)).toEqual({ row, fields, lengthPrefixes })
      expect(fields.at(-1)?.endBit).toBe(payload.length * 8)
    }), { seed: 72202, numRuns: 300 })
  })
})
