import { readFileSync } from 'node:fs'
import { Chess } from 'chess.js'

export function fixturePgn(name: string): string {
  return readFileSync(new URL('../fixtures/pgn/' + name + '.pgn', import.meta.url), 'utf8')
}

export function fixtureHex(name: string): Buffer[] {
  const text = readFileSync(new URL('../fixtures/records/' + name + '.hex', import.meta.url), 'utf8')
  return text.trim().split(/\s+/).map((hex) => Buffer.from(hex, 'hex'))
}

export function cutPgn(pgn: string, plies: number): string {
  const board = new Chess()
  board.loadPgn(pgn, { strict: true })
  for (let current = board.history().length; current > plies; current--) board.undo()
  return board.pgn()
}
