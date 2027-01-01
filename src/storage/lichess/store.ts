import { setTimeout as delay } from 'node:timers/promises'
import { MAX_PGN_BYTES } from '../../codec/pgn/mainline.js'
import { DatabaseError } from '../../errors.js'
import { decodePage, pageReader } from '../../records/framing/pgn-page.js'
import { samePage, type VerifiedPage } from '../../records/framing/page.js'
import type { ReadSnapshot } from '../../sql/engine.js'
import { isPrefix } from '../discovery/rebuild.js'
import type { GameReference, GameStore, StoredGame } from '../game-store.js'
import { splitPgn } from './pgn-stream.js'

const BASE = 'https://lichess.org'
const gameId = /^[A-Za-z0-9]{8}$/
const unavailable = () => new DatabaseError('STORAGE_UNAVAILABLE', 'Lichess request failed')
const uncertain = () => new DatabaseError('WRITE_UNCERTAIN', 'Lichess may have imported the page. Check authenticated discovery before retrying')

type Transport = { fetch: typeof fetch; now: () => number; sleep: (ms: number) => Promise<unknown> }

function sameContent(expected: VerifiedPage, actual: VerifiedPage) {
  return samePage(expected.key, actual.key) && expected.moves.length === actual.moves.length &&
    isPrefix(expected.moves, actual.moves) && expected.records.length === actual.records.length &&
    expected.records.every((body, index) => Buffer.from(body).equals(actual.records[index]!))
}

export class LichessStore implements GameStore {
  #lane = Promise.resolve()
  #resume = 0

  constructor(
    private readonly token: string,
    private readonly transport: Transport = { fetch, now: Date.now, sleep: delay },
  ) {
    if (!token.trim()) throw new Error('LICHESS_TOKEN is required')
  }

  async #acquire() {
    const previous = this.#lane
    let release!: () => void
    this.#lane = new Promise<void>((resolve) => { release = resolve })
    await previous
    return release
  }

  async #request(path: string, accept: string, body?: URLSearchParams): Promise<Response> {
    for (let attempt = 0; attempt < (body ? 1 : 3); attempt++) {
      while (this.#resume > this.transport.now()) {
        await this.transport.sleep(Math.min(this.#resume - this.transport.now(), 60_000))
      }
      let response: Response
      try {
        response = await this.transport.fetch(BASE + path, {
          headers: { Authorization: 'Bearer ' + this.token, Accept: accept },
          ...(body && { method: 'POST', body }),
          redirect: 'error', signal: AbortSignal.timeout(30_000),
        })
      } catch {
        if (body) throw uncertain()
        continue
      }
      if (response.ok) return response
      await response.body?.cancel().catch(() => {})
      if (response.status === 429) {
        const retry = response.headers.get('retry-after')
        const numeric = retry && /^\d+$/.test(retry)
        const now = this.transport.now()
        const until = numeric ? now + Number(retry) * 1000 : Date.parse(retry ?? '')
        this.#resume = Math.max(now + 60_000, Number.isFinite(until) ? until : 0)
      }
      if (body && (response.status >= 500 || response.status === 408)) throw uncertain()
      if (body || (response.status !== 429 && response.status < 500)) {
        throw new DatabaseError('UPSTREAM_REJECTED', 'Lichess returned HTTP ' + response.status)
      }
    }
    throw unavailable()
  }

  async #read<T>(path: string, accept: string, consume: (response: Response) => Promise<T>, body?: URLSearchParams) {
    const release = await this.#acquire()
    try {
      const response = await this.#request(path, accept, body)
      try { return await consume(response) } catch (cause) {
        await response.body?.cancel().catch(() => {})
        if (body) throw uncertain()
        if (cause instanceof DatabaseError) throw cause
        throw unavailable()
      }
    } finally { release() }
  }

  async checkAccount(username: string) {
    if (!/^[a-zA-Z0-9_-]{2,30}$/.test(username)) throw new Error('Set LICHESSDB_ACCOUNT to the intended Lichess username')
    await this.#read('/api/account', 'application/json', async (response) => {
      const account = await response.json() as { id?: unknown }
      if (typeof account.id !== 'string' || account.id.toLowerCase() !== username.toLowerCase()) {
        throw new DatabaseError('UPSTREAM_REJECTED', 'The token does not belong to the configured account')
      }
    })
  }

  async get(reference: GameReference) {
    if (reference.store !== 'lichess' || !gameId.test(reference.id)) throw new DatabaseError('MISSING_GAME', 'Invalid Lichess game ID')
    return this.#read('/game/export/' + reference.id + '?clocks=false&evals=false&opening=false', 'application/x-chess-pgn', async (response) => {
      if (!response.body) throw unavailable()
      const games = splitPgn(response.body as unknown as AsyncIterable<Uint8Array>)
      const first = await games.next()
      if (first.done || Buffer.byteLength(first.value) > MAX_PGN_BYTES || !(await games.next()).done) {
        await games.return(undefined)
        throw new DatabaseError('INVALID_DATA', 'Expected one Lichess game')
      }
      return first.value
    })
  }

  async *scan(): AsyncGenerator<StoredGame> {
    const release = await this.#acquire()
    try {
      const response = await this.#request('/api/games/export/imports', 'application/x-chess-pgn')
      if (!response.body) throw unavailable()
      for await (const pgn of splitPgn(response.body as unknown as AsyncIterable<Uint8Array>)) {
        const id = /^\[Site "https:\/\/lichess\.org\/([A-Za-z0-9]{8})"\]/m.exec(pgn)?.[1]
        yield id ? { pgn, reference: { store: 'lichess', id } } : { pgn }
      }
    } catch (cause) {
      if (cause instanceof DatabaseError) throw cause
      throw unavailable()
    } finally { release() }
  }

  async import(pgn: string): Promise<GameReference> {
    return this.#read('/api/import', 'application/json', async (response) => {
      const { id, url } = await response.json() as { id?: unknown; url?: unknown }
      if (typeof id !== 'string' || !gameId.test(id) || url !== BASE + '/' + id) throw uncertain()
      return { store: 'lichess', id }
    }, new URLSearchParams({ pgn }))
  }
}

function pageName({ tableId, stream, page }: VerifiedPage['key']) { return tableId + '/' + stream + '/' + page }

async function findPending(store: GameStore, intended: readonly VerifiedPage[]) {
  const expected = new Map(intended.map((page) => [pageName(page.key), page]))
  const seen = new Map<string, VerifiedPage>()
  for await (const { pgn } of store.scan()) {
    const probe = pageReader.probe(pgn)
    if (probe === 'unrelated') continue
    if (probe === 'unsupported') throw new DatabaseError('UNSUPPORTED_PROTOCOL', 'Remote collection contains an unsupported page')
    const page = decodePage(pgn)
    const name = pageName(page.key)
    const target = expected.get(name)
    if (!target || !isPrefix(page.moves, target.moves)) {
      throw new DatabaseError('CONFLICT', 'The remote collection has a divergent, newer or foreign page')
    }
    const prior = seen.get(name)
    if (!prior || page.moves.length > prior.moves.length) seen.set(name, page)
  }
  for (const prior of seen.values()) {
    const target = expected.get(pageName(prior.key))!
    const next = seen.get(pageName({ ...prior.key, page: prior.key.page + 1 }))
    if ((next && !sameContent(target, prior)) ||
        (prior.key.page > 1 && !seen.has(pageName({ ...prior.key, page: prior.key.page - 1 })))) {
      throw new DatabaseError('CONFLICT', 'Remote collection has a gap or a sealed shorter page')
    }
  }
  return intended.filter((page) => {
    const prior = seen.get(pageName(page.key))
    return !prior || !sameContent(page, prior)
  })
}

export async function publishSnapshot(store: LichessStore, snapshot: ReadSnapshot, confirm: boolean, preview: (description: string) => void) {
  const pages = [...snapshot.pages].sort((a, b) => a.key.tableId - b.key.tableId ||
    a.key.stream.localeCompare(b.key.stream) || a.key.page - b.key.page)
  const verified = pages.map(({ pgn }) => decodePage(pgn))
  const pending = await findPending(store, verified)
  for (const page of pending) preview(pageName(page.key) + ' — ' + page.records.length + ' records, ' + page.moves.length + ' plies')
  if (!confirm) return { state: 'preview', pending: pending.length }
  for (const page of pending) {
    const name = pageName(page.key)
    const pgn = pages.find(({ key }) => pageName(key) === name)!.pgn
    try {
      const ref = await store.import(pgn)
      if (!sameContent(page, decodePage(await store.get(ref)))) throw uncertain()
    } catch (cause) {
      if (cause instanceof DatabaseError && cause.code === 'UPSTREAM_REJECTED' && /HTTP (?:400|401|403|429)$/.test(cause.message)) throw cause
      const refreshed = await findPending(store, verified).catch(() => null)
      if (refreshed && !refreshed.some(({ key }) => pageName(key) === name)) continue
      throw uncertain()
    }
  }
  if ((await findPending(store, verified).catch(() => null))?.length !== 0) throw uncertain()
  return { state: 'verified', pages: verified.length }
}
