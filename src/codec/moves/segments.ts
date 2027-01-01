import type { Chess, Move } from 'chess.js'
import { DatabaseError } from '../../errors.js'
import { BitReader } from '../bits/bitstream.js'
import { eligibleMoves } from '../game-safety/candidates.js'

export const MAX_PLIES = 240
export const MAX_ATTEMPTS = 4096

export interface MoveTrace {
  ply: number
  uci: string
  san: string
  index: number
  eligibleMoveCount: number
  width: number
  value: number
  startBit: number
  endBit: number
  padding: number
}

export class CapacityError extends DatabaseError {
  constructor(readonly best: readonly MoveTrace[], readonly prefixPlies: number, readonly attempts: number) {
    super('CAPACITY_EXCEEDED',
      `Search stopped after ${attempts} attempts. Best path reached ply ${best.at(-1)?.ply ?? prefixPlies} and bit ${best.at(-1)?.endBit ?? 0}`)
  }
}

interface SearchOptions {
  bitLength?: number
  alternatives?: boolean
  maxPlies?: number
  maxAttempts?: number
  onAttempts?: (attempts: number) => void
}

interface SearchNode {
  candidates: Move[]
  start: number
  end: number
  width: number
  value: number
  next: number
}

export function placeSegment(board: Chess, bytes: Uint8Array, options: SearchOptions = {}): MoveTrace[] {
  const length = options.bitLength ?? bytes.length * 8
  const reader = new BitReader(bytes, length)
  const plyLimit = options.maxPlies ?? MAX_PLIES
  const attemptLimit = options.maxAttempts ?? MAX_ATTEMPTS
  if (!Number.isInteger(plyLimit) || plyLimit < 0 || plyLimit > MAX_PLIES ||
      !Number.isInteger(attemptLimit) || attemptLimit < 0 || attemptLimit > MAX_ATTEMPTS) {
    throw new RangeError('Invalid move search budget')
  }
  const prefixPlies = board.history().length
  const trace: MoveTrace[] = []
  let best: MoveTrace[] = []
  let attempts = 0
  if (length === 0) return trace

  function choices(start: number): SearchNode {
    const candidates = prefixPlies + trace.length < plyLimit ? eligibleMoves(board) : []
    const width = candidates.length ? Math.floor(Math.log2(candidates.length)) : 0
    const count = Math.min(width, length - start)
    reader.seek(start)
    const value = reader.readBits(count) << (width - count)
    return { candidates, start, end: start + count, width, value, next: value }
  }

  const stack = [choices(0)]
  try {
    while (stack.length && attempts < attemptLimit) {
      const node = stack.at(-1)!
      const index = node.next
      const move = node.candidates[index]
      if (!move) {
        stack.pop()
        if (trace.pop()) board.undo()
        continue
      }
      node.next = options.alternatives === false ? node.candidates.length : index + 2 ** node.width
      attempts++
      board.move(move)
      trace.push({
        ply: prefixPlies + trace.length + 1, uci: move.lan, san: move.san, index, eligibleMoveCount: node.candidates.length,
        width: node.width, value: node.value, startBit: node.start,
        endBit: node.end, padding: node.width - (node.end - node.start),
      })
      const previousBest = best.at(-1)?.endBit ?? -1
      if (node.end > previousBest || (node.end === previousBest && trace.length > best.length)) best = [...trace]
      if (node.end === length) return trace
      stack.push(choices(node.end))
    }
    throw new CapacityError(best, prefixPlies, attempts)
  } catch (error) {
    for (let index = trace.length; index > 0; index--) board.undo()
    throw error
  } finally {
    options.onAttempts?.(attempts)
  }
}
