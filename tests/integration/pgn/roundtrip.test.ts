import { expect, it } from 'vitest'
import { decodeGame, encodeGame } from '../../../src/codec/pgn/game.js'

it('replays the same bytes without tags and with comments, annotations and a side variation', () => {
  const bytes = Uint8Array.of(0x4c)
  const { pgn } = encodeGame(bytes)
  expect(pgn).toContain('[Result "*"]')
  expect(pgn.match(/^\s*1\./m)).not.toBeNull()
  expect(decodeGame('1.b3!? {arbitrary text} (1. e4 $1 e5) f5 ; comment\n*', 8).bytes).toEqual(bytes)
  expect(decodeGame(pgn.replace(/^\[.*\]\s*/gm, ''), 8).bytes).toEqual(bytes)
})

it.each([
  '[SetUp "1"]\n1. b3 f5 *',
  '[Variant "Chess960"]\n1. b3 f5 *',
  '[Result "1-0"]\n1. b3 f5 *',
  '1. b3 e8 *',
  '1. b3 f5 * *',
  '1. b3 f5',
  '1. b3 f5 (2. c4 *',
])('rejects PGN overrides, illegal moves and malformed endings (%s)', (pgn) => {
  expect(() => decodeGame(pgn, 8)).toThrow()
})

it('rejects truncation, trailing moves and nonzero final padding', () => {
  expect(() => decodeGame('1. b3 *', 8)).toThrow('Truncated')
  expect(() => decodeGame('1. b3 f5 *', 4)).toThrow('Trailing')
  const game = encodeGame(Uint8Array.of(0xf0), 4)
  expect(() => decodeGame(game.pgn, 3)).toThrow('Nonzero padding')
  expect(decodeGame(encodeGame(Uint8Array.of(0xf0), 3).pgn, 3).bytes).toEqual(Uint8Array.of(0xe0))
  expect(decodeGame(encodeGame(new Uint8Array()).pgn, 0).bytes).toEqual(new Uint8Array())
})
