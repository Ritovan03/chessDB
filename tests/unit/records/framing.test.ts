import { Chess } from 'chess.js'
import { crc32 } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { encodeGame, renderPgn } from '../../../src/codec/pgn/game.js'
import { placeSegment } from '../../../src/codec/moves/segments.js'
import { encodeRecord, parseRecord, u32 } from '../../../src/records/framing/format.js'
import {
  decodeLegacy, decodePage, encodePagePrefix, encodePreview, pageReader, placePage, probePgn,
} from '../../../src/records/framing/pgn-page.js'
import { cutPgn, fixtureHex, fixturePgn } from '../../helpers/pgn-fixtures.js'

describe('fixed protocol vectors', () => {
  it.each([
    ['table-42-page-1', [87, 134, 182, 239], [2, 0, 1, 1]],
    ['table-42-page-2', [62, 83], [0, 4]],
  ] as const)('decodes %s independently of the encoder', (name, ends, padding) => {
    const { records, details } = decodePage(fixturePgn(name))
    expect(details.frames.map(({ lastPly }) => lastPly)).toEqual(ends)
    expect(details.frames.map(({ trace }) => trace.at(-1)?.padding)).toEqual(padding)
    expect(details.frames.map(({ firstPly }) => firstPly)).toEqual(ends.map((_, i) => (ends[i - 1] ?? 0) + 1))
    const prefix = encodePagePrefix(details.header)
    expect(details.frames.map(({ checksum }, index) =>
      Buffer.concat([index === 0 ? prefix : new Uint8Array(), records[index]!, u32(checksum)]),
    )).toEqual(fixtureHex(name))
    expect(details.frames[0]?.headerSpans.find(({ field }) => field === 'rowId'))
      .toEqual({ field: 'rowId', startBit: 104, endBit: 112 })
  }, 20_000)

  it.each([['legacy-preview', 1], ['legacy-catalog', 3], ['legacy-row', 1]] as const)(
    'preserves %s standalone bytes and padding',
    (name, padding) => {
      const pgn = fixturePgn(name)
      const decoded = decodeLegacy(pgn)
      expect(Buffer.from(decoded.bytes)).toEqual(fixtureHex(name)[0])
      expect(decoded.trace.at(-1)?.padding).toBe(padding)
      expect(probePgn(pgn)).toBe(name === 'legacy-preview' ? 'preview' : 'unsupported')
      expect(pageReader.probe(pgn)).toBe(name === 'legacy-preview' ? 'unrelated' : 'unsupported')
    },
    15_000,
  )

  it('compares new previews against the fixed bytes and excludes unrelated games', () => {
    const preview = encodePreview(new TextEncoder().encode('HELLO WORLD'))
    expect(Buffer.from(decodeLegacy(preview).bytes)).toEqual(fixtureHex('legacy-preview')[0])
    expect(probePgn('1.e4 e5 2.Nf3 Nc6 *')).toBe('unrelated')
    expect(probePgn(encodeGame(Buffer.from('LDB9')).pgn)).toBe('unsupported')
    expect(probePgn(encodeGame(Buffer.from('LDB')).pgn)).toBe('need-more')
  }, 20_000)
})

describe('frame boundaries and integrity', () => {
  it('encodes the exact INSERT record body and rejects every byte truncation', () => {
    const payload = Buffer.from('075269746f76616e00000015', 'hex')
    const body = encodeRecord({ kind: 'row', schemaVersion: 1, rowId: 1, version: 1, payload })
    expect(Buffer.from(body)).toEqual(fixtureHex('table-42-page-1')[1]?.subarray(0, -4))
    for (let length = 0; length < body.length; length++) {
      expect(() => parseRecord(body.subarray(0, length))).toThrow()
    }
    expect(() => parseRecord(Buffer.concat([body, Buffer.of(0)]))).toThrow('length mismatch')
  })

  it('rejects reserved flags, truncated multipart headers, invalid varints and excessive lengths', () => {
    expect(() => parseRecord(Buffer.from('0280', 'hex'))).toThrow('Reserved')
    expect(() => parseRecord(Buffer.from('0202', 'hex'))).toThrow('Truncated')
    expect(() => parseRecord(Buffer.from('02008000', 'hex'))).toThrow('Non-canonical')
    expect(() => parseRecord(Buffer.from('0200ffffffff10', 'hex'))).toThrow('overflow')
    expect(() => parseRecord(Buffer.from('02000101010001818040', 'hex'))).toThrow('bounds')
  })

  it('keeps the exact multipart header bytes and whole-record CRC', () => {
    const fixed = Buffer.from('02020101010002050b0d4a118568656c6c6f', 'hex')
    const header = parseRecord(fixed)
    expect(header).toMatchObject({ flags: 2, chunk: 0, count: 2, originalLength: 11, wholeCrc: 0x0d4a1185 })
    expect(Buffer.from(encodeRecord({
      kind: 'row', schemaVersion: 1, rowId: 1, version: 1, flags: 2, count: 2,
      payload: Buffer.from('hello'), originalLength: 11, wholeCrc: 0x0d4a1185,
    }))).toEqual(fixed)
  })

  it('rejects a corrupted record checksum before exposing its payload', () => {
    expect(crc32(Buffer.from('123456789'))).toBe(0xcbf4_3926)
    const bytes = Buffer.from(fixtureHex('table-42-page-2')[0]!)
    bytes[20] = bytes[20]! ^ 1
    const { pgn } = encodeGame(bytes)
    expect(() => decodePage(pgn)).toThrow('Running checksum mismatch')
  }, 20_000)

  it('rejects a damaged CRC in a shared page after a valid earlier record', () => {
    const board = new Chess()
    board.loadPgn(cutPgn(fixturePgn('table-42-page-1'), 87), { strict: true })
    const frame = Buffer.from(fixtureHex('table-42-page-1')[1]!)
    frame[frame.length - 1] = frame.at(-1)! ^ 1
    placeSegment(board, frame)
    expect(() => decodePage(renderPgn(board))).toThrow('Running checksum mismatch')
  }, 20_000)

  it.each([[87, 1], [134, 2], [182, 3]] as const)('accepts the verified ending at ply %d', (plies, count) => {
    expect(decodePage(cutPgn(fixturePgn('table-42-page-1'), plies)).records).toHaveLength(count)
  }, 20_000)

  it.each([86, 88, 181])('rejects a cut through a frame at ply %d', (plies) => {
    expect(() => decodePage(cutPgn(fixturePgn('table-42-page-1'), plies))).toThrow('Truncated')
  }, 20_000)

  it('recognizes an encoded page even when its tags violate the standard-start rule', () => {
    const pgn = '[Variant "Chess960"]\n' + fixturePgn('table-42-page-2')
    expect(pageReader.probe(pgn)).toBe('supported')
    expect(() => decodePage(pgn)).toThrow('variant overrides')
  })

  it('starts a fresh segment after a checked position and preserves the committed prefix', () => {
    const prior = cutPgn(fixturePgn('table-42-page-1'), 87)
    const original = decodePage(prior)
    const body = fixtureHex('table-42-page-1')[1]!.subarray(0, -4)
    const next = decodePage(placePage(original.key, body, prior)!)
    expect(next.moves.slice(0, 87)).toEqual(original.moves)
    expect(next.details.frames[1]).toMatchObject({ firstPly: 88, checksum: 0x9e1f552a })
    expect(next.details.frames[1]?.trace[0]?.uci).toBe('b2b1b')
  }, 20_000)
})
