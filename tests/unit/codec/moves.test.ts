import { Chess } from 'chess.js'
import { expect, it } from 'vitest'
import { eligibleMoves, orderMoves } from '../../../src/codec/game-safety/candidates.js'
import { placeSegment } from '../../../src/codec/moves/segments.js'
import { decodeGame, encodeGame } from '../../../src/codec/pgn/game.js'

it('orders by ASCII UCI and matches the independent opening vector for L', () => {
  const board = new Chess()
  const sorted = eligibleMoves(board)
  expect(sorted.map(({ lan }) => lan)).toEqual([
    'a2a3', 'a2a4', 'b1a3', 'b1c3', 'b2b3', 'b2b4', 'c2c3', 'c2c4', 'd2d3', 'd2d4',
    'e2e3', 'e2e4', 'f2f3', 'f2f4', 'g1f3', 'g1h3', 'g2g3', 'g2g4', 'h2h3', 'h2h4',
  ])
  expect(orderMoves([...sorted].reverse())).toEqual(sorted)
  const result = encodeGame(Uint8Array.of(0x4c), 8, false)
  expect(result.moves).toEqual(['b2b3', 'f7f5'])
  expect(result.trace.map(({ value, width }) => [value, width])).toEqual([[4, 4], [12, 4]])
})

it('round-trips HELLO WORLD with the lowest-choice baseline', () => {
  const bytes = new TextEncoder().encode('HELLO WORLD')
  const game = encodeGame(bytes, 88, false)
  expect(game.totalPlies).toBe(21)
  const replayed = decodeGame(game.pgn, 88)
  expect(replayed.bytes).toEqual(bytes)
  expect(replayed.trace).toEqual(game.trace)
  expect(replayed.trace.at(-1)?.endBit).toBe(88)
})

it('counts a forced move as a ply without consuming bits', () => {
  const board = new Chess('7k/8/8/8/8/7P/8/K7 w - - 99 1')
  const trace = placeSegment(board, Uint8Array.of(0), { bitLength: 1 })
  expect(trace).toHaveLength(2)
  expect(trace[0]).toMatchObject({ uci: 'h3h4', startBit: 0, endBit: 0, width: 0 })
  expect(trace[1]).toMatchObject({ startBit: 0, endBit: 1 })
})

it('rolls back a dead end and tries the next congruent index', () => {
  const fen = '7k/8/8/8/8/8/7P/K7 w - - 98 1'
  const board = new Chess(fen)
  const bytes = Uint8Array.of(0)
  expect(() => placeSegment(board, bytes, { bitLength: 3, alternatives: false }))
    .toThrow(expect.objectContaining({ code: 'CAPACITY_EXCEEDED', best: [expect.objectContaining({ uci: 'a1a2' })] }))
  expect(board.fen()).toBe(fen)
  expect(board.history()).toEqual([])
  expect(() => placeSegment(board, bytes, { bitLength: 3, maxAttempts: 1 }))
    .toThrow(expect.objectContaining({ attempts: 1 }))
  const trace = placeSegment(board, bytes, { bitLength: 3 })
  expect(trace[0]).toMatchObject({ index: 4, value: 0, uci: 'h2h4' })
  expect(board.history()).toEqual(trace.map(({ san }) => san))
})

it('preserves castling, en passant and ASCII promotion suffixes', () => {
  const castle = new Chess('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1')
  expect(eligibleMoves(castle).map(({ lan }) => lan)).toEqual(expect.arrayContaining(['e1c1', 'e1g1']))
  const enPassant = new Chess('4k3/8/8/3pP3/8/8/8/4K2R w - d6 0 1')
  expect(eligibleMoves(enPassant).find(({ lan }) => lan === 'e5d6')?.isEnPassant()).toBe(true)
  const promote = new Chess('4k3/P7/8/8/8/8/8/4K2R w - - 0 1')
  expect(eligibleMoves(promote).map(({ lan }) => lan).filter((lan) => lan.startsWith('a7a8')))
    .toEqual(['a7a8b', 'a7a8n', 'a7a8q', 'a7a8r'])
})

it.each([
  '7k/6Q1/5K2/8/8/8/8/8 b - - 0 1',
  '7k/5K2/6Q1/8/8/8/8/8 b - - 0 1',
  '7k/8/8/8/8/8/8/K6B w - - 0 1',
  '7k/8/8/8/8/8/8/K6R w - - 100 1',
])('rejects terminal starting boards %s', (fen) => {
  const board = new Chess(fen)
  expect(board.isGameOver()).toBe(true)
  expect(eligibleMoves(board)).toEqual([])
  expect(() => placeSegment(board, Uint8Array.of(1))).toThrow('Search stopped')
  expect(board.fen()).toBe(fen)
})

it('excludes moves that would trigger repetition and restores the full history', () => {
  const board = new Chess()
  const plies = ['Nf3', 'Nf6', 'Ng1', 'Ng8', 'Nf3', 'Nf6', 'Ng1']
  for (const san of plies) board.move(san)
  expect(board.moves()).toContain('Ng8')
  expect(eligibleMoves(board).map(({ san }) => san)).not.toContain('Ng8')
  expect(board.history()).toEqual(plies)
  board.move('Ng8')
  expect(board.isThreefoldRepetition()).toBe(true)
})
