import { Chess } from 'chess.js'
import { DatabaseError } from '../../errors.js'
import { BitWriter } from '../bits/bitstream.js'
import { MAX_PLIES, placeSegment, type MoveTrace } from '../moves/segments.js'
import { MoveReplay, SegmentReplay } from './replay.js'

export interface EncodedGame {
  pgn: string
  moves: string[]
  trace: MoveTrace[]
  payloadBytes: number
  totalPlies: number
}

export interface DecodedGame {
  bytes: Uint8Array
  trace: MoveTrace[]
  consumedBits: number
}

export function renderPgn(board: Chess): string {
  board.setHeader('Result', '*')
  return board.pgn()
}

export function decodeGame(pgn: string, bits: number): DecodedGame {
  // Standard chess offers fewer than 256 legal choices at any position.
  if (!Number.isSafeInteger(bits) || bits < 0 || bits > MAX_PLIES * 7) {
    throw new DatabaseError('INVALID_DATA', 'Invalid raw segment bit length')
  }
  const replay = new MoveReplay(pgn)
  const segment = new SegmentReplay(replay)
  const writer = new BitWriter()
  while (writer.offset < bits) {
    const count = Math.min(8, bits - writer.offset)
    writer.writeBits(segment.readBits(count), count)
  }
  segment.finish()
  if (replay.hasMove()) throw new DatabaseError('INVALID_DATA', 'Trailing move after raw segment')
  return { bytes: writer.toBytes(), trace: segment.trace, consumedBits: bits }
}

export function encodeGame(bytes: Uint8Array, bits = bytes.length * 8, alternatives = true): EncodedGame {
  const board = new Chess()
  const trace = placeSegment(board, bytes, { bitLength: bits, alternatives })
  const pgn = renderPgn(board)
  const decoded = decodeGame(pgn, bits)
  if (decoded.trace.some(({ uci }, index) => uci !== trace[index]?.uci) ||
      decoded.bytes.some((byte, i) => byte !== (bytes[i]! & (0xff << Math.max(0, 8 * (i + 1) - bits))))) {
    throw new DatabaseError('INVALID_DATA', 'Generated PGN failed self-verification')
  }
  return {
    pgn, moves: trace.map(({ uci }) => uci), trace, payloadBytes: decoded.bytes.length, totalPlies: trace.length,
  }
}
