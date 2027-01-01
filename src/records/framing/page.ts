import { DatabaseError } from '../../errors.js'
import type { PageDetails } from './pgn-page.js'

export type PageKey = Readonly<{ tableId: number; stream: 'data' | 'index'; page: number }>

export interface VerifiedPage {
  readonly key: PageKey
  readonly moves: readonly string[]
  /** Verified record bodies in mainline order, excluding checksum trailers and move padding. */
  readonly records: readonly Uint8Array[]
  readonly details?: PageDetails
}

export interface PageReader {
  probe(pgn: string): 'unrelated' | 'supported' | 'unsupported'
  verify(pgn: string): VerifiedPage
}

export function verifyPage(reader: PageReader, pgn: string): VerifiedPage {
  try {
    return reader.verify(pgn)
  } catch (cause) {
    if (cause instanceof DatabaseError) throw cause
    throw new DatabaseError('INVALID_DATA', 'Could not validate the game page', { cause })
  }
}

export interface PlacementBudget {
  remaining: number
  maxPlies?: number
}

/** Continue on an equal page key, or use the predecessor to link a fresh board. Null means no fit. */
export type PagePlacer = (
  key: PageKey,
  record: Uint8Array,
  predecessor: string | null,
  budget?: PlacementBudget,
) => string | null

export function samePage(left: PageKey, right: PageKey): boolean {
  return left.tableId === right.tableId && left.stream === right.stream && left.page === right.page
}
