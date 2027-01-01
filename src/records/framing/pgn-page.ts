import { Chess } from 'chess.js'
import { crc32 } from 'node:zlib'
import { DatabaseError } from '../../errors.js'
import { renderPgn } from '../../codec/pgn/game.js'
import { MoveReplay, SegmentReplay } from '../../codec/pgn/replay.js'
import { CapacityError, MAX_ATTEMPTS, MAX_PLIES, placeSegment, type MoveTrace } from '../../codec/moves/segments.js'
import { ByteWriter, readUvar } from '../serialization/bytes.js'
import { SerializationError } from '../serialization/serialization-error.js'
import {
  invalidFrame, parseRecord, readField, readFrameHeader, readU32, u32,
  type FrameHeader, type HeaderSpan, type PageHeader,
} from './format.js'
import { samePage, type PagePlacer, type PageReader, type VerifiedPage } from './page.js'

const encoder = new TextEncoder()

class FrameCursor {
  readonly bytes: number[] = []
  readonly bits: SegmentReplay

  constructor(replay: MoveReplay) { this.bits = new SegmentReplay(replay) }

  get offset(): number { return this.bytes.length }

  readUint8(): number {
    const byte = this.bits.readBits(8)
    this.bytes.push(byte)
    return byte
  }

  readBytes(length: number): Uint8Array {
    const start = this.offset
    for (let i = 0; i < length; i++) this.readUint8()
    return Uint8Array.from(this.bytes.slice(start))
  }

  readUvar(): number { return readUvar(() => this.readUint8(), this.offset) }

  between(start: number, end = this.offset): Uint8Array {
    return Uint8Array.from(this.bytes.slice(start, end))
  }
}

export interface PageRecord {
  header: FrameHeader
  payload: Uint8Array
  payloadStartBit: number
  ordinal: number
  firstPly: number
  lastPly: number
  checksum: number
  headerSpans: HeaderSpan[]
  trace: MoveTrace[]
}

export interface PageDetails {
  header: PageHeader
  prefixSpans: HeaderSpan[]
  frames: PageRecord[]
  finalCrc: number
}

export type DecodedPage = VerifiedPage & { readonly details: PageDetails }
export type Probe = 'unrelated' | 'need-more' | 'unsupported' | 'candidate' | 'preview'

function readMagic(cursor: FrameCursor): string {
  const family = String.fromCharCode(...cursor.readBytes(3))
  if (family !== 'LDB' && family !== 'LDI') return family
  return family + String.fromCharCode(cursor.readUint8())
}

export function probePgn(pgn: string): Probe {
  const cursor = new FrameCursor(new MoveReplay(pgn, false))
  try {
    const magic = readMagic(cursor)
    if (magic === 'LDB2' || magic === 'LDI2') return 'candidate'
    if (magic === 'LDB1') {
      if (cursor.readUint8() !== 1) return 'unsupported'
      return cursor.readUint8() === 0 ? 'preview' : 'unsupported'
    }
    return magic.length === 4 ? 'unsupported' : 'unrelated'
  } catch (error) {
    if (!(error instanceof DatabaseError)) throw error
    const family = String.fromCharCode(...cursor.between(0, 3))
    return family === 'LDB' || family === 'LDI' ? 'need-more' : 'unrelated'
  }
}

function pageHeader(cursor: FrameCursor, spans: HeaderSpan[]): PageHeader {
  const magic = readField(cursor, spans, 'magic', () => readMagic(cursor))
  if (magic !== 'LDB2' && magic !== 'LDI2') {
    if (/^LD[BI]/.test(magic)) throw new DatabaseError('UNSUPPORTED_PROTOCOL', 'Unsupported page protocol ' + magic)
    invalidFrame('Missing page magic')
  }
  const tableId = readField(cursor, spans, 'tableId', () => cursor.readUvar())
  const page = readField(cursor, spans, 'page', () => cursor.readUvar())
  const previousCrc = readField(cursor, spans, 'previousCrc', () => readU32(cursor))
  if (!tableId || !page || (page === 1 && previousCrc !== 0)) invalidFrame('Invalid page identity or predecessor')
  return { stream: magic === 'LDB2' ? 'data' : 'index', tableId, page, previousCrc }
}

export function encodePagePrefix(header: PageHeader): Uint8Array {
  if (header.tableId <= 0 || header.page <= 0 || (header.page === 1 && header.previousCrc !== 0) ||
      !Number.isInteger(header.previousCrc) || header.previousCrc < 0 || header.previousCrc > 0xffff_ffff) {
    invalidFrame('Invalid page identity or predecessor')
  }
  const writer = new ByteWriter()
  writer.writeBytes(encoder.encode(header.stream === 'data' ? 'LDB2' : 'LDI2'))
  writer.writeUvar(header.tableId)
  writer.writeUvar(header.page)
  writer.writeBytes(u32(header.previousCrc))
  return writer.finish()
}

function checkPlacement(page: PageHeader, header: FrameHeader, ordinal: number): void {
  if ((page.stream === 'index') !== (header.kind === 'index')) invalidFrame('Record belongs to a different stream')
  if (header.count > 1 && ordinal !== 1) invalidFrame('Multipart record must start on a fresh page')
  if (page.stream === 'data' && ((page.page === 1 && ordinal === 1) !== (header.kind === 'catalog' && header.chunk === 0))) {
    invalidFrame('Catalog must start the first data page')
  }
}

function replayPage(pgn: string): { decoded: DecodedPage; board: Chess } {
  const replay = new MoveReplay(pgn)
  let cursor = new FrameCursor(replay)
  const prefixSpans: HeaderSpan[] = []
  const header = pageHeader(cursor, prefixSpans)
  let checksum = crc32(cursor.between(0))
  const frames: PageRecord[] = []
  const records: Uint8Array[] = []
  let firstPly = 1
  do {
    if (frames.at(-1)?.header.kind === 'drop') invalidFrame('Record appears after DROP')
    const start = cursor.offset
    const headerSpans: HeaderSpan[] = []
    const { header: frame } = readFrameHeader(cursor, headerSpans)
    const payloadStartBit = cursor.offset * 8
    const payload = cursor.readBytes(frame.payloadLength)
    const body = cursor.between(start)
    const stored = readU32(cursor)
    checksum = crc32(body, checksum)
    if (checksum !== stored) invalidFrame('Running checksum mismatch at ply ' + replay.moves.length)
    cursor.bits.finish()
    const ordinal = frames.length + 1
    checkPlacement(header, frame, ordinal)
    frames.push({
      header: frame, payload, payloadStartBit, ordinal, firstPly, lastPly: replay.moves.length,
      checksum, headerSpans, trace: cursor.bits.trace,
    })
    records.push(body)
    cursor = new FrameCursor(replay)
    firstPly = replay.moves.length + 1
  } while (replay.hasMove())
  const { tableId, stream, page } = header
  return {
    decoded: {
      key: { tableId, stream, page }, moves: replay.moves, records,
      details: { header, prefixSpans, frames, finalCrc: checksum },
    },
    board: replay.board,
  }
}

export function decodePage(pgn: string): DecodedPage {
  try {
    return replayPage(pgn).decoded
  } catch (cause) {
    if (cause instanceof SerializationError) throw new DatabaseError('INVALID_DATA', cause.message, { cause })
    throw cause
  }
}

export const pageReader: PageReader = {
  probe(pgn) {
    const probe = probePgn(pgn)
    if (probe === 'candidate' || probe === 'need-more') return 'supported'
    return probe === 'preview' ? 'unrelated' : probe
  },
  verify: decodePage,
}

export const placePage: PagePlacer = (key, body, predecessor, budget) => {
  const frame = parseRecord(body)
  const prior = predecessor === null ? null : replayPage(predecessor)
  const extension = prior !== null && samePage(prior.decoded.key, key)
  if (!extension && (prior
    ? !samePage({ ...prior.decoded.key, page: prior.decoded.key.page + 1 }, key)
    : key.page !== 1)) {
    invalidFrame('Page does not follow its predecessor')
  }
  if (prior?.decoded.details.frames.at(-1)?.header.kind === 'drop') invalidFrame('Dropped table cannot be extended')
  const header = {
    ...key, previousCrc: extension ? prior.decoded.details.header.previousCrc : prior?.decoded.details.finalCrc ?? 0,
  }
  checkPlacement(header, frame, extension ? prior.decoded.records.length + 1 : 1)
  const prefix = extension ? new Uint8Array() : encodePagePrefix(header)
  const running = extension ? prior.decoded.details.finalCrc : crc32(prefix)
  const bytes = Buffer.concat([prefix, body, u32(crc32(body, running))])
  // Even a position with 255 legal moves cannot carry more than seven bits.
  const maxPlies = budget?.maxPlies ?? MAX_PLIES
  const availablePlies = maxPlies - (extension ? prior.decoded.moves.length : 0)
  if (bytes.length * 8 > availablePlies * 7) return null
  const board = extension ? prior.board : new Chess()
  try {
    placeSegment(board, bytes, budget ? {
      maxPlies, maxAttempts: Math.min(MAX_ATTEMPTS, budget.remaining),
      onAttempts: (attempts) => { budget.remaining -= attempts },
    } : {})
  } catch (error) {
    if (error instanceof CapacityError) return null
    throw error
  }
  return renderPgn(board)
}

export function decodeLegacy(pgn: string) {
  const replay = new MoveReplay(pgn)
  const cursor = new FrameCursor(replay)
  if (readMagic(cursor) !== 'LDB1') invalidFrame('Missing standalone frame magic')
  if (cursor.readUint8() !== 1) throw new DatabaseError('UNSUPPORTED_PROTOCOL', 'Unsupported standalone version')
  const headerSpans: HeaderSpan[] = []
  const { header, tableId } = readFrameHeader(cursor, headerSpans, true)
  const payload = cursor.readBytes(header.payloadLength)
  const bytes = cursor.between(0)
  const checksum = readU32(cursor)
  if (crc32(bytes) !== checksum) invalidFrame('Standalone frame checksum mismatch')
  cursor.bits.finish()
  if (replay.hasMove()) invalidFrame('Trailing move after standalone frame')
  return { header, tableId, payload, bytes: cursor.between(0), checksum, headerSpans, trace: cursor.bits.trace }
}

export function encodePreview(payload: Uint8Array): string {
  if (payload.length > 1024 * 1024) invalidFrame('Preview payload exceeds 1 MiB')
  const writer = new ByteWriter()
  writer.writeBytes(encoder.encode('LDB1'))
  writer.writeBytes(Uint8Array.of(1, 0, 0, 0, 0, 0, 0, 0, 1))
  writer.writeUvar(payload.length)
  writer.writeBytes(payload)
  const bytes = writer.finish()
  const board = new Chess()
  placeSegment(board, Buffer.concat([bytes, u32(crc32(bytes))]))
  const pgn = renderPgn(board)
  if (!Buffer.from(decodeLegacy(pgn).payload).equals(payload)) invalidFrame('Preview failed self-verification')
  return pgn
}
