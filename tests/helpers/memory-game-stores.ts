import { DatabaseError } from '../../src/errors.js'
import type {
  GameReference, GameStore, LocalPageStore, PagePublisher, PageWrite, StoredGame,
} from '../../src/storage/game-store.js'

export class MemoryPageStore implements LocalPageStore {
  #pages = new Map<string, PageWrite>()
  #nextId = 1

  async get(reference: GameReference): Promise<string> {
    const page = reference.store === 'local' ? this.#pages.get(reference.id) : undefined
    if (!page) throw new DatabaseError('MISSING_GAME', 'Unknown local game')
    return page.pgn
  }

  async *scan(): AsyncIterable<StoredGame> {
    for (const [id, { pgn }] of this.#pages) yield { pgn, reference: { store: 'local', id } }
  }

  async commit(expectedTail: StoredGame | null, pages: readonly PageWrite[]): Promise<GameReference[]> {
    const [first] = pages
    if (!first) throw new DatabaseError('INVALID_DATA', 'Empty page batch')
    const { tableId, stream, page: firstPage } = first.key
    let tail: { id: string; write: PageWrite } | undefined
    for (const [id, write] of this.#pages) {
      if (write.key.tableId === tableId && write.key.stream === stream &&
          (!tail || write.key.page > tail.write.key.page)) {
        tail = { id, write }
      }
    }
    if (tail ? expectedTail?.pgn !== tail.write.pgn || expectedTail.reference?.store !== 'local' ||
        expectedTail.reference.id !== tail.id : expectedTail !== null) {
      throw new DatabaseError('STALE_WRITE', 'The expected page revision is stale')
    }

    const tailNumber = tail?.write.key.page ?? 0
    if (firstPage < Math.max(1, tailNumber) || firstPage > tailNumber + 1 || pages.some(({ key }, index) => (
      key.tableId !== tableId || key.stream !== stream || key.page !== firstPage + index
    ))) {
      throw new DatabaseError('INVALID_DATA', 'Expected consecutive pages in the active stream')
    }

    const next = new Map(this.#pages)
    const references = pages.map(({ key, pgn }, index): GameReference => {
      const id = index === 0 && tail && key.page === tailNumber ? tail.id : String(this.#nextId++)
      next.set(id, { key: { ...key }, pgn })
      return { store: 'local', id }
    })
    this.#pages = next
    return references
  }
}

export class MemoryPublisher implements GameStore, PagePublisher {
  #games = new Map<string, string>()

  async publish({ pgn }: PageWrite): Promise<GameReference> {
    const id = String(this.#games.size + 1)
    this.#games.set(id, pgn)
    return { store: 'lichess', id }
  }

  async get(reference: GameReference): Promise<string> {
    const pgn = reference.store === 'lichess' ? this.#games.get(reference.id) : undefined
    if (pgn === undefined) throw new DatabaseError('MISSING_GAME', 'Unknown published game')
    return pgn
  }

  async *scan(): AsyncIterable<StoredGame> {
    for (const [id, pgn] of this.#games) yield { pgn, reference: { store: 'lichess', id } }
  }
}
