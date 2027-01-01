import { Chess } from 'chess.js'
import { DatabaseError } from '../../errors.js'
import { eligibleMoves } from '../game-safety/candidates.js'
import { MAX_PLIES, type MoveTrace } from '../moves/segments.js'
import { mainline } from './mainline.js'

export class MoveReplay {
  readonly board = new Chess()
  readonly moves: string[] = []
  readonly #mainline: ReturnType<typeof mainline>
  #next: IteratorResult<string, void> | undefined

  constructor(pgn: string, checkMetadata = true) {
    this.#mainline = mainline(pgn, checkMetadata)
  }

  hasMove(): boolean {
    this.#next ??= this.#mainline.next()
    if (!this.#next.done && this.moves.length === MAX_PLIES) {
      throw new DatabaseError('INVALID_DATA', 'PGN exceeds the 240-ply page limit')
    }
    return !this.#next.done
  }

  next(startBit: number): MoveTrace {
    if (!this.hasMove()) throw new DatabaseError('INVALID_DATA', 'Truncated segment after ply ' + this.moves.length)
    const san = this.#next!.value
    this.#next = undefined
    const candidates = eligibleMoves(this.board)
    const index = candidates.findIndex((move) => move.san === san)
    const move = candidates[index]
    if (!move) {
      throw new DatabaseError('INVALID_DATA', 'Illegal or terminal move at ply ' + (this.moves.length + 1))
    }
    const width = Math.floor(Math.log2(candidates.length))
    this.board.move(move)
    this.moves.push(move.lan)
    return {
      ply: this.moves.length, uci: move.lan, san: move.san, index, width, eligibleMoveCount: candidates.length,
      value: index % 2 ** width, startBit, endBit: startBit + width, padding: 0,
    }
  }
}

export class SegmentReplay {
  readonly trace: MoveTrace[] = []
  #remaining = 0
  #value = 0
  #offset = 0

  constructor(private readonly replay: MoveReplay) {}

  get consumedBits(): number { return this.#offset }

  readBits(count: number): number {
    if (!Number.isInteger(count) || count < 0 || count > 32) throw new RangeError('Invalid bit width')
    let result = 0
    while (count) {
      if (this.#remaining === 0) {
        const move = this.replay.next(this.#offset)
        this.trace.push(move)
        this.#value = move.value
        this.#remaining = move.width
        if (move.width === 0) continue
      }
      const take = Math.min(count, this.#remaining)
      this.#remaining -= take
      count -= take
      this.#offset += take
      result = (result << take) | ((this.#value >>> this.#remaining) & ((1 << take) - 1))
    }
    return result >>> 0
  }

  finish(): void {
    if ((this.#value & ((1 << this.#remaining) - 1)) !== 0) {
      throw new DatabaseError('INVALID_DATA', 'Nonzero padding at ply ' + this.replay.moves.length)
    }
    const last = this.trace.at(-1)
    if (last) {
      last.padding = this.#remaining
      last.endBit = this.#offset
    }
  }
}
