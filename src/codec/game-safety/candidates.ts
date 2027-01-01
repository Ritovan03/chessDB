import type { Chess, Move } from 'chess.js'

export function orderMoves<T extends { lan: string }>(moves: readonly T[]): T[] {
  return [...moves].sort((a, b) => a.lan < b.lan ? -1 : a.lan > b.lan ? 1 : 0)
}

export function eligibleMoves(board: Chess): Move[] {
  if (board.isGameOver()) return []
  const legal = board.moves({ verbose: true })
  return orderMoves(legal.filter((move) => {
    board.move(move)
    try {
      return !board.isGameOver()
    } finally {
      board.undo()
    }
  }))
}
