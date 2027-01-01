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
  // Validation, stale revision and definite storage failures reject before publication.
  // Use WRITE_UNCERTAIN if publication may have happened.
  commit(expectedTail: StoredGame | null, pages: readonly PageWrite[]): Promise<readonly GameReference[]>
}

export interface PagePublisher {
  publish(page: PageWrite): Promise<GameReference>
}
