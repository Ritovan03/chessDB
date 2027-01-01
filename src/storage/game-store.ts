import type { PageKey } from '../records/framing/page.js'
export type { PageKey } from '../records/framing/page.js'

export type GameReference = Readonly<{ store: 'local' | 'lichess'; id: string }>
export type StoredGame = Readonly<{ pgn: string; reference?: GameReference }>

export interface GameStore {
  get(reference: GameReference): Promise<string>
  scan(): AsyncIterable<StoredGame>
}

export type PageWrite = Readonly<{ key: PageKey; pgn: string }>

export interface LocalPageStore extends GameStore {
  /** Replace the expected tail and/or create consecutive successors atomically. */
  // A stale revision or definite storage failure rejects before publication; use WRITE_UNCERTAIN otherwise.
  commit(expectedTail: StoredGame | null, pages: readonly PageWrite[]): Promise<readonly GameReference[]>
}

export interface PagePublisher {
  publish(page: PageWrite): Promise<GameReference>
}
