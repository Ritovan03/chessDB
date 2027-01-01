import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { ByteReader, ByteWriter, MAX_UVAR } from '../../../src/records/serialization/bytes.js'

describe('byte cursors', () => {
  it.each([
    [0, '00'], [127, '7f'], [128, '8001'], [300, 'ac02'], [16_383, 'ff7f'],
    [16_384, '808001'], [0x7fff_ffff, 'ffffffff07'], [0x8000_0000, '8080808008'],
    [MAX_UVAR, 'ffffffff0f'],
  ])('uses canonical LEB128 for %d', (value, hex) => {
    const writer = new ByteWriter()
    writer.writeUvar(value)
    expect(Buffer.from(writer.finish()).toString('hex')).toBe(hex)

    const reader = new ByteReader(Buffer.from(hex, 'hex'))
    expect(reader.readUvar()).toBe(value)
    expect(reader.remaining).toBe(0)
  })

  it.each([
    ['80', 'Truncated'], ['8000', 'Non-canonical'], ['818000', 'Non-canonical'],
    ['8080808000', 'Non-canonical'], ['ffffffff10', 'overflow'], ['808080808000', 'overflow'],
  ])('rejects malformed LEB128 %s', (hex, message) => {
    const reader = new ByteReader(Buffer.from(hex, 'hex'))
    expect(() => reader.readUvar()).toThrow(message)
  })

  it.each([-1, 0.5, NaN, Infinity, MAX_UVAR + 1])('rejects invalid uvar input %s', (value) => {
    const writer = new ByteWriter()
    expect(() => writer.writeUvar(value)).toThrow('unsigned 32-bit integer')
    expect(writer.offset).toBe(0)
  })

  it('reads relative to a subarray and keeps failed fixed-width reads at their starting offset', () => {
    const reader = new ByteReader(Uint8Array.of(0xff, 0x80, 0, 0, 0, 0x12, 0xff).subarray(1, 6))
    expect(reader.readInt32()).toBe(-0x8000_0000)
    expect(() => reader.readInt32()).toThrow('Truncated input at byte 4')
    expect(() => reader.readBytes(-1)).toThrow('Invalid byte length at byte 4')
    expect(reader.readUint8()).toBe(0x12)
    expect(reader.remaining).toBe(0)
  })

  it('handles growth between adjacent writes and checks capacity before writing', () => {
    const writer = new ByteWriter(65)
    writer.writeBytes(new Uint8Array(64))
    expect(() => writer.writeUvar(128)).toThrow('Byte limit exceeded at byte 64')
    expect(() => writer.writeUint8(256)).toThrow('Expected an unsigned byte at byte 64')
    writer.writeUint8(0xab)
    expect(writer.finish().subarray(63)).toEqual(Uint8Array.of(0, 0xab))
  })

  it('round-trips seeded unsigned values', () => {
    fc.assert(fc.property(fc.integer({ min: 0, max: MAX_UVAR }), (value) => {
      const writer = new ByteWriter()
      writer.writeUvar(value)
      const reader = new ByteReader(writer.finish())
      expect(reader.readUvar()).toBe(value)
      expect(reader.remaining).toBe(0)
    }), { seed: 72201, numRuns: 300 })
  })
})
