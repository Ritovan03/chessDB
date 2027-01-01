import { expect, it } from 'vitest'
import { BitReader, BitWriter } from '../../../src/codec/bits/bitstream.js'

it('exhausts all bytes across scripted widths and unaligned boundaries', () => {
  for (const widths of [[0, 1, 3, 5, 6, 1], [6, 5, 3, 1, 1], [8, 8]]) {
    for (let byte = 0; byte < 256; byte++) {
      const input = Uint8Array.of(byte, 255 - byte)
      const reader = new BitReader(input)
      const writer = new BitWriter()
      for (const width of widths) writer.writeBits(reader.readBits(width), width)
      expect(reader.remaining()).toBe(0)
      expect(writer.toBytes()).toEqual(input)
    }
  }
})

it('checks widths, underflow and unsigned words, and pads partial bytes on the right', () => {
  const writer = new BitWriter()
  writer.writeBits(0xffff_ffff, 32)
  writer.writeBits(5, 3)
  expect(writer.toBytes()).toEqual(Uint8Array.of(255, 255, 255, 255, 0xa0))
  const reader = new BitReader(writer.toBytes(), 35)
  expect(reader.readBits(32)).toBe(0xffff_ffff)
  expect(() => reader.readBits(4)).toThrow('underflow')
  expect(reader.readBits(3)).toBe(5)
  expect(() => writer.writeBits(8, 3)).toThrow('fit')
  expect(() => reader.seek(-1)).toThrow('offset')
  expect(() => reader.readBits(-1)).toThrow('width')
})
