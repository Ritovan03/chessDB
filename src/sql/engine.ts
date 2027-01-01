import { DatabaseError } from '../errors.js'
import { samePage, verifyPage, type PagePlacer, type PageReader, type VerifiedPage } from '../records/framing/page.js'
import { planAppend } from '../records/framing/page-planner.js'
import type { GameReference, GameStore, LocalPageStore, PageKey, StoredGame } from '../storage/game-store.js'

type SnapshotReference = GameReference | Readonly<{ store: 'snapshot'; id: symbol }>

export interface SnapshotPage extends Omit<VerifiedPage, 'records'> {
  readonly pgn: string
  readonly reference: SnapshotReference
  readonly recordCount: number
}

export interface ReadSnapshot {
  readonly pages: readonly SnapshotPage[]
}

export interface AppendRecord {
  readonly stream: Omit<PageKey, 'page'>
  readonly record: Uint8Array
}

export type DatabaseOptions = { reader: PageReader } & (
  | { mode: 'local'; store: LocalPageStore; place: PagePlacer }
  | { mode: 'lichess'; store: GameStore }
)

function snapshotPage(page: VerifiedPage, { pgn, reference }: StoredGame): SnapshotPage {
  return Object.freeze({
    key: Object.freeze({ ...page.key }),
    moves: Object.freeze([...page.moves]),
    pgn,
    recordCount: page.records.length,
    reference: Object.freeze(reference ? { ...reference } : { store: 'snapshot', id: Symbol() }),
  })
}

function storageTail(page: SnapshotPage | null): StoredGame | null {
  if (page === null) return null
  const { pgn, reference } = page
  return reference.store === 'snapshot' ? { pgn } : { pgn, reference }
}

function activeTail(pages: readonly SnapshotPage[], stream: AppendRecord['stream']): SnapshotPage | null {
  let tail: SnapshotPage | null = null
  let ambiguous = false
  for (const page of pages) {
    if (page.key.tableId !== stream.tableId || page.key.stream !== stream.stream) continue
    if (tail === null || page.key.page > tail.key.page) {
      tail = page
      ambiguous = false
    } else if (page.key.page === tail.key.page) {
      ambiguous = true
    }
  }
  if (ambiguous) throw new DatabaseError('INVALID_DATA', 'Multiple copies of the active page require reconciliation')
  return tail
}

export class DatabaseEngine {
  #snapshot: ReadSnapshot = Object.freeze({ pages: Object.freeze([]) })
  #queue = Promise.resolve()
  #issue: DatabaseError | null = null

  private constructor(private readonly options: DatabaseOptions) {}

  static async open(options: DatabaseOptions): Promise<DatabaseEngine> {
    const engine = new DatabaseEngine(options)
    await engine.rebuild()
    return engine
  }

  read<T>(statement: (snapshot: ReadSnapshot) => T): T {
    if (this.#issue) throw this.#issue
    return statement(this.#snapshot)
  }

  append(bind: (snapshot: ReadSnapshot) => AppendRecord | null): Promise<SnapshotPage | null> {
    return this.#enqueue(async () => {
      const { options } = this
      if (options.mode !== 'local') throw new DatabaseError('READ_ONLY', 'Published collections are read-only')
      const snapshot = this.read((current) => current)
      const operation = bind(snapshot)
      if (!operation) return null

      const tail = activeTail(snapshot.pages, operation.stream)
      const { write, verified } = planAppend(operation.stream, operation.record, tail, options.place, options.reader)
      let page: SnapshotPage
      let committed = false
      try {
        const references = await options.store.commit(storageTail(tail), [write])
        committed = true
        const [reference] = references
        if (references.length !== 1 || reference?.store !== 'local') {
          throw new DatabaseError('INVALID_DATA', 'Local commit returned an invalid game reference')
        }
        const pgn = await options.store.get(reference)
        const stored = verifyPage(options.reader, pgn)
        if (!samePage(stored.key, verified.key) || stored.moves.length !== verified.moves.length ||
            stored.moves.some((move, index) => move !== verified.moves[index])) {
          throw new DatabaseError('INVALID_DATA', 'Stored game differs from the verified plan')
        }
        page = snapshotPage(stored, { pgn, reference })
      } catch (cause) {
        if (!committed && cause instanceof DatabaseError) {
          if (cause.code === 'STALE_WRITE') this.#issue = cause
          if (cause.code === 'STALE_WRITE' || cause.code === 'STORAGE_UNAVAILABLE') throw cause
        }
        this.#issue = new DatabaseError('WRITE_UNCERTAIN', 'Rebuild the database before retrying the write', { cause })
        throw this.#issue
      }

      const pages = snapshot.pages.filter((existing) => !samePage(existing.key, page.key))
      this.#snapshot = Object.freeze({ pages: Object.freeze([...pages, page]) })
      return page
    })
  }

  rebuild(): Promise<ReadSnapshot> {
    return this.#enqueue(async () => {
      const { store, reader } = this.options
      const pages: SnapshotPage[] = []
      try {
        for await (const game of store.scan()) {
          const prefix = reader.probe(game.pgn)
          if (prefix === 'unrelated') continue
          if (prefix === 'unsupported') {
            throw new DatabaseError('UNSUPPORTED_PROTOCOL', 'Game requires an unsupported storage protocol')
          }
          pages.push(snapshotPage(verifyPage(reader, game.pgn), game))
        }
      } catch (cause) {
        this.#issue = cause instanceof DatabaseError
          ? cause
          : new DatabaseError('STORAGE_UNAVAILABLE', 'Could not scan the game collection', { cause })
        throw this.#issue
      }
      this.#snapshot = Object.freeze({ pages: Object.freeze(pages) })
      this.#issue = null
      return this.#snapshot
    })
  }

  #enqueue<T>(work: () => Promise<T>): Promise<T> {
    const result = this.#queue.then(work)
    // A failed statement leaves the queue available for reconciliation.
    this.#queue = result.then(() => {}, () => {})
    return result
  }
}
