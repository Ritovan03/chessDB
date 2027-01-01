import { DatabaseError } from '../errors.js'
import { recoverDatabase, type DatabaseState, type RecoveryFrame } from '../catalog/rebuild/database-state.js'
import { samePage, verifyPage, type PagePlacer, type PageReader, type VerifiedPage } from '../records/framing/page.js'
import { planAppend } from '../records/framing/page-planner.js'
import { planObject } from '../records/chunks/plan.js'
import { reconcileAppend, type UncertainAppend } from '../records/versions/reconcile.js'
import { scanDatabase, type ScanReport } from '../storage/discovery/rebuild.js'
import type { GameReference, GameStore, LocalPageStore, PageKey, StoredGame } from '../storage/game-store.js'
import { bindMutation, selectRows, type QueryResult } from './executor/query.js'
import { parseSql } from './parser/mysql.js'

type SnapshotReference = GameReference | Readonly<{ store: 'snapshot'; id: symbol }>

export interface SnapshotPage extends Pick<VerifiedPage, 'key' | 'moves'> {
  readonly pgn: string
  readonly reference: SnapshotReference
  readonly recordCount: number
  readonly frames?: readonly RecoveryFrame[]
}

export interface ReadSnapshot {
  readonly pages: readonly SnapshotPage[]
  readonly database: DatabaseState
}

export interface AppendRecord {
  readonly stream: Omit<PageKey, 'page'>
  readonly record: Uint8Array
}

export type DatabaseOptions = { reader: PageReader } & (
  | { mode: 'local'; store: LocalPageStore; place: PagePlacer; largeRecords?: { compress: boolean; maxPlies?: number } }
  | { mode: 'lichess'; store: GameStore }
)

function snapshotPage(page: VerifiedPage, { pgn, reference }: StoredGame): SnapshotPage {
  return Object.freeze({
    key: Object.freeze({ ...page.key }),
    moves: Object.freeze([...page.moves]),
    pgn,
    recordCount: page.records.length,
    ...(page.details && { frames: Object.freeze(page.details.frames.map(({ header, ordinal, firstPly, lastPly, payload }) =>
      Object.freeze({
        header: Object.freeze({ ...header }), ordinal, firstPly, lastPly, payload: Object.freeze([...payload]),
      }))) }),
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
  for (const page of pages) {
    if (page.key.tableId !== stream.tableId || page.key.stream !== stream.stream) continue
    if (tail === null || page.key.page > tail.key.page) tail = page
  }
  return tail
}

export class DatabaseEngine {
  #snapshot: ReadSnapshot = Object.freeze({ pages: Object.freeze([]), database: recoverDatabase([]) })
  #queue = Promise.resolve()
  #issue: DatabaseError | null = null
  #report: ScanReport | null = null
  #stale = false
  #verified = false
  #uncertain: UncertainAppend | null = null
  #reconciliation: 'applied' | 'not-applied' | null = null

  private constructor(private readonly options: DatabaseOptions) {}

  static async open(options: DatabaseOptions, allowBlocked = false): Promise<DatabaseEngine> {
    const engine = new DatabaseEngine(options)
    try {
      await engine.rebuild()
    } catch (error) {
      if (!allowBlocked || engine.#issue !== error) throw error
    }
    return engine
  }

  read<T>(statement: (snapshot: ReadSnapshot) => T): T {
    if (this.#issue) throw this.#issue
    return statement(this.#snapshot)
  }

  status() {
    const state = this.#issue ? (this.#stale ? 'stale' : 'blocked') : 'ready'
    return { state, issue: this.#issue, report: this.#report, lastVerified: this.#snapshot, reconciliation: this.#reconciliation } as const
  }

  async execute(sql: string, observe?: (snapshot: ReadSnapshot) => void, rowLimit?: number): Promise<QueryResult> {
    const statement = parseSql(sql)
    if (statement.kind === 'select') return this.read((snapshot) => {
      observe?.(snapshot)
      return selectRows(snapshot.database, statement, rowLimit)
    })
    const page = await this.append(({ database }) => bindMutation(database, statement), observe)
    const header = page?.frames?.at(-1)?.header
    if (page && header && (header.kind === 'row' || header.kind === 'delete')) {
      return {
        columns: [], rows: [], affected: 1,
        source: { tableId: page.key.tableId, rowId: header.rowId, version: header.version },
      }
    }
    return { columns: [], rows: [], affected: 0 }
  }

  append(bind: (snapshot: ReadSnapshot) => AppendRecord | null, observe?: (snapshot: ReadSnapshot) => void): Promise<SnapshotPage | null> {
    return this.#enqueue(async () => {
      const { options } = this
      if (options.mode !== 'local') throw new DatabaseError('READ_ONLY', 'Published collections are read-only')
      const snapshot = this.read((current) => current)
      const operation = bind(snapshot)
      if (!operation) {
        observe?.(snapshot)
        return null
      }

      const tail = activeTail(snapshot.pages, operation.stream)
      const plan = options.largeRecords
        ? planObject(operation.stream, operation.record, tail, options.place, options.reader, options.largeRecords)
        : [planAppend(operation.stream, operation.record, tail, options.place, options.reader)]
      const previousPages = snapshot.pages.filter((existing) => !samePage(existing.key, plan[0]!.write.key))
      // Validate typed records before publishing a page that has passed frame checks.
      const database = recoverDatabase([...previousPages, ...plan.map(({ verified, write }) => snapshotPage(verified, write))])
      const confirmed: SnapshotPage[] = []
      let committed = false
      try {
        const references = await options.store.commit(storageTail(tail), plan.map(({ write }) => write))
        committed = true
        if (references.length !== plan.length || references.some(({ store }) => store !== 'local')) {
          throw new DatabaseError('INVALID_DATA', 'Local commit returned an invalid game reference')
        }
        for (const [index, { write, verified }] of plan.entries()) {
          const reference = references[index]!
          const pgn = await options.store.get(reference)
          const stored = pgn === write.pgn ? verified : verifyPage(options.reader, pgn)
          if (!samePage(stored.key, verified.key) || stored.moves.length !== verified.moves.length ||
              stored.moves.some((move, index) => move !== verified.moves[index])) {
            throw new DatabaseError('INVALID_DATA', 'Stored game differs from the verified plan')
          }
          confirmed.push(snapshotPage(stored, { pgn, reference }))
        }
      } catch (cause) {
        if (!committed && cause instanceof DatabaseError) {
          if (cause.code === 'STALE_WRITE') {
            this.#stale = true
            this.#issue = cause
          }
          if (cause.code === 'STALE_WRITE' || cause.code === 'STORAGE_UNAVAILABLE' ||
              cause.code === 'INVALID_DATA' || cause.code === 'UNSUPPORTED_PROTOCOL') throw cause
        }
        this.#uncertain = { prior: tail, planned: plan.map(({ verified }) => verified) }
        this.#reconciliation = null
        this.#issue = new DatabaseError('WRITE_UNCERTAIN', 'Rebuild the database before retrying the write', { cause })
        throw this.#issue
      }

      this.#snapshot = Object.freeze({ pages: Object.freeze([...previousPages, ...confirmed]), database })
      observe?.(this.#snapshot)
      return confirmed.at(-1)!
    })
  }

  rebuild(): Promise<ReadSnapshot> {
    return this.#enqueue(async () => {
      const { store, reader } = this.options
      const { pages, report } = await scanDatabase(store, reader)
      const snapshotPages = Object.freeze(pages.map(({ page, game }) => snapshotPage(page, game)))
      try {
        if (!report.complete) {
          const failure = report.issues[0]
          throw new DatabaseError(failure?.code ?? 'INVALID_DATA', failure?.detail ?? 'Incomplete game scan')
        }
        const database = recoverDatabase(snapshotPages)
        if (this.#uncertain) {
          this.#reconciliation = reconcileAppend(this.#uncertain, pages.map(({ page }) => page))
          this.#uncertain = null
        }
        this.#snapshot = Object.freeze({ pages: snapshotPages, database })
        this.#verified = true
      } catch (cause) {
        this.#stale = this.#uncertain === null && this.#verified
        this.#issue = cause instanceof DatabaseError ? cause : new DatabaseError('INVALID_DATA', 'Recovery failed', { cause })
        const issues = report.complete ? [...report.issues, { code: this.#issue.code, detail: this.#issue.message }] : report.issues
        this.#report = Object.freeze({ ...report, complete: false, issues: Object.freeze(issues.map((issue) => Object.freeze(issue))) })
        throw this.#issue
      }
      this.#report = Object.freeze({ ...report, issues: Object.freeze(report.issues.map((issue) => Object.freeze(issue))) })
      this.#stale = false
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
