import { describe, expect, it, vi } from 'vitest'
import { DatabaseError } from '../../../src/errors.js'
import type { PagePlacer, PageReader, VerifiedPage } from '../../../src/records/framing/page.js'
import { DatabaseEngine, type AppendRecord } from '../../../src/sql/engine.js'
import type { GameStore } from '../../../src/storage/game-store.js'
import { MemoryPageStore, MemoryPublisher } from '../../helpers/memory-game-stores.js'

const stream = { tableId: 42, stream: 'data' } as const
const key = { ...stream, page: 1 }
const opening = '1. e4 e5 *'
const extension = '1. e4 e5 2. Nf3 Nc6 *'
const third = '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 *'
const successor = '1. c4 c5 *'
const rewritten = '1. d4 d5 2. c4 e6 *'

const game = (page: number, moves: string[], ...records: number[]): VerifiedPage => ({
  key: { ...stream, page }, moves, records: records.map((record) => Uint8Array.of(record)),
})
// The fixture reader supplies framing results so these tests only exercise the engine and its ports.
const verified = new Map([
  [opening, game(1, ['e2e4', 'e7e5'], 1)],
  [extension, game(1, ['e2e4', 'e7e5', 'g1f3', 'b8c6'], 1, 2)],
  [third, game(1, ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1b5', 'a7a6'], 1, 2, 3)],
  [successor, game(2, ['c2c4', 'c7c5'], 2)],
  [rewritten, game(1, ['d2d4', 'd7d5', 'c2c4', 'e7e6'], 1, 2)],
])
const reader: PageReader = {
  probe(pgn) {
    if (pgn === '1. h4 *') return 'unsupported'
    return verified.has(pgn) || pgn === '1. e4 *' ? 'supported' : 'unrelated'
  },
  verify(pgn) {
    const page = verified.get(pgn)
    if (!page) throw new DatabaseError('INVALID_DATA', 'Incomplete page')
    return page
  },
}
const place: PagePlacer = (target, record, previous) => {
  if (record[0] === 1 && previous === null && target.page === 1) return opening
  if (record[0] === 2 && previous === opening && target.page === 1) return extension
  if (record[0] === 3 && previous === extension && target.page === 1) return third
  return null
}

function append(record: number): AppendRecord {
  return { stream, record: Uint8Array.of(record) }
}

async function collect(store: GameStore) {
  const games = []
  for await (const stored of store.scan()) games.push(stored)
  return games
}

describe('shared database engine', () => {
  it('commits and fetches PGN, then opens the same game through the remote store', async () => {
    const store = new MemoryPageStore()
    const remote = new MemoryPublisher()
    const local = await DatabaseEngine.open({ mode: 'local', store, reader, place })
    const first = await local.append(() => append(1))
    const oldRemote = await remote.publish({ key, pgn: opening })
    const latest = await local.append(() => append(2))

    expect(first?.reference).toEqual(latest?.reference)
    expect(await store.get({ store: 'local', id: '1' })).toBe(extension)
    expect(await collect(store)).toEqual([{ pgn: extension, reference: latest?.reference }])
    expect(await collect(remote)).toHaveLength(1)
    expect(await remote.get(oldRemote)).toBe(opening)

    const exported = new MemoryPublisher()
    const reference = await exported.publish({ key, pgn: extension })
    const reopened = await DatabaseEngine.open({ mode: 'lichess', store: exported, reader })
    expect(await exported.get(reference)).toBe(extension)
    expect(reopened.read(({ pages }) => pages)).toEqual([{ ...latest, reference }])
    await expect(reopened.append(() => append(3))).rejects.toMatchObject({ code: 'READ_ONLY' })
  })

  it('retains games without reusable IDs in the captured snapshot', async () => {
    const get = vi.fn<GameStore['get']>()
    const store: GameStore = {
      get,
      async *scan() {
        yield { pgn: extension }
        yield { pgn: '1. b4 *' }
      },
    }
    const engine = await DatabaseEngine.open({ mode: 'lichess', store, reader })
    const first = engine.read(({ pages }) => pages[0])
    await engine.rebuild()
    const second = engine.read(({ pages }) => pages[0])
    expect(first).toMatchObject({ pgn: extension, reference: { store: 'snapshot' } })
    expect(first?.reference.id).not.toBe(second?.reference.id)
    expect(get).not.toHaveBeenCalled()
  })

  it('rebinds queued writes to the latest state and leaves captured reads immutable', async () => {
    const store = new MemoryPageStore()
    const engine = await DatabaseEngine.open({ mode: 'local', store, reader, place })
    await engine.append(() => append(1))

    const pending = Promise.all([
      engine.append(() => append(2)),
      engine.append(({ pages }) => append((pages[0]?.recordCount ?? 0) + 1)),
    ])
    const read = engine.read(async (snapshot) => {
      await pending
      return snapshot
    })
    const [second, thirdPage] = await pending
    const captured = await read
    expect(captured.pages[0]?.pgn).toBe(opening)
    expect(Object.isFrozen(captured.pages[0]?.key)).toBe(true)
    expect(Object.isFrozen(captured.pages[0]?.moves)).toBe(true)
    expect(second?.pgn).toBe(extension)
    expect(thirdPage?.pgn).toBe(third)
    expect(await engine.append(() => null)).toBeNull()
  })

  it('rejects stale writers until a rebuild', async () => {
    const store = new MemoryPageStore()
    const options = { mode: 'local', store, reader, place } as const
    const first = await DatabaseEngine.open(options)
    const stale = await DatabaseEngine.open(options)
    await first.append(() => append(1))
    await expect(stale.append(() => append(1))).rejects.toMatchObject({ code: 'STALE_WRITE' })
    expect(() => stale.read(({ pages }) => pages)).toThrow('stale')
    await stale.rebuild()
    expect(await stale.append(() => append(2))).toMatchObject({ pgn: extension })
    await expect(first.append(() => append(2))).rejects.toMatchObject({ code: 'STALE_WRITE' })
  })

  it('rejects a gapped local batch without publishing a replacement', async () => {
    const store = new MemoryPageStore()
    const [reference] = await store.commit(null, [{ key, pgn: opening }])
    const [expected] = await collect(store)
    await expect(store.commit(expected ?? null, [
      { key, pgn: extension },
      { key: { ...key, page: 3 }, pgn: successor },
    ])).rejects.toMatchObject({ code: 'INVALID_DATA' })
    expect(await collect(store)).toEqual([{ pgn: opening, reference }])
  })

  it('opens a successor only after the tail cannot fit the record', async () => {
    const store = new MemoryPageStore()
    const tryPage = vi.fn<PagePlacer>((target, record, previous) => {
      if (record[0] === 1) return opening
      return target.page === 2 ? successor : null
    })
    const engine = await DatabaseEngine.open({ mode: 'local', store, reader, place: tryPage })
    await engine.append(() => append(1))
    await engine.append(() => append(2))
    expect(tryPage.mock.calls.map(([target, , previous]) => [target.page, previous])).toEqual([
      [1, null], [1, opening], [2, opening],
    ])
    expect(engine.read(({ pages }) => pages.map((page) => page.pgn))).toEqual([opening, successor])
  })

  it.each([
    [null, 'CAPACITY_EXCEEDED'], [rewritten, 'INVALID_DATA'], [third, 'INVALID_DATA'],
    [extension, 'INVALID_DATA', 3],
  ])('rejects an unplaceable or invalid plan before commit (%s)', async (candidate, code, record = 2) => {
    const store = new MemoryPageStore()
    const engine = await DatabaseEngine.open({
      mode: 'local', store, reader,
      place: (_target, record) => record[0] === 1 ? opening : candidate,
    })
    const page = await engine.append(() => append(1))
    await expect(engine.append(() => append(record))).rejects.toMatchObject({ code })
    expect(await collect(store)).toEqual([{ pgn: opening, reference: page?.reference }])
  })

  it('blocks statements after an unconfirmed commit until reconciliation', async () => {
    const store = new MemoryPageStore()
    const get = vi.spyOn(store, 'get').mockRejectedValueOnce(new DatabaseError('MISSING_GAME', 'Temporarily missing'))
    const engine = await DatabaseEngine.open({ mode: 'local', store, reader, place })
    await expect(engine.append(() => append(1))).rejects.toMatchObject({ code: 'WRITE_UNCERTAIN' })
    expect(() => engine.read(({ pages }) => pages)).toThrow('Rebuild')
    const bind = vi.fn(() => append(1))
    await expect(engine.append(bind)).rejects.toMatchObject({ code: 'WRITE_UNCERTAIN' })
    expect(bind).not.toHaveBeenCalled()
    get.mockRestore()
    await engine.rebuild()
    expect(engine.read(({ pages }) => pages[0]?.pgn)).toBe(opening)
  })

  it('reconciles an unconfirmed write that left the exact prior page in place', async () => {
    const store = new MemoryPageStore()
    const engine = await DatabaseEngine.open({ mode: 'local', store, reader, place })
    await engine.append(() => append(1))
    const commit = vi.spyOn(store, 'commit').mockRejectedValueOnce(new Error('Unknown publication outcome'))
    await expect(engine.append(() => append(2))).rejects.toMatchObject({ code: 'WRITE_UNCERTAIN' })
    commit.mockRestore()
    await engine.rebuild()
    expect(engine.status()).toMatchObject({ state: 'ready', reconciliation: 'not-applied' })
    expect(await engine.append(() => append(2))).toMatchObject({ pgn: extension })
  })

  it('keeps writes blocked when recovery matches neither the previous tail nor the intended append', async () => {
    const store = new MemoryPageStore()
    const engine = await DatabaseEngine.open({ mode: 'local', store, reader, place })
    await engine.append(() => append(1))
    const [expected] = await collect(store)
    vi.spyOn(store, 'commit').mockRejectedValueOnce(new Error('Unknown publication outcome'))
    await expect(engine.append(() => append(2))).rejects.toMatchObject({ code: 'WRITE_UNCERTAIN' })
    await store.commit(expected!, [{ key, pgn: rewritten }])
    await expect(engine.rebuild()).rejects.toMatchObject({ code: 'WRITE_UNCERTAIN' })
    expect(engine.status()).toMatchObject({ state: 'blocked', reconciliation: null })
  })

  it.each([
    ['1. h4 *', 'UNSUPPORTED_PROTOCOL'], ['1. e4 *', 'INVALID_DATA'],
  ])('reports recognized unusable games separately (%s)', async (pgn, code) => {
    const store = new MemoryPublisher()
    await store.publish({ key, pgn })
    await expect(DatabaseEngine.open({ mode: 'lichess', store, reader })).rejects.toMatchObject({ code })
  })

  it('surfaces an unavailable store without treating a partial scan as a valid snapshot', async () => {
    const store: GameStore = {
      get: vi.fn(),
      async *scan() {
        yield { pgn: opening }
        throw new Error('scan interrupted')
      },
    }
    await expect(DatabaseEngine.open({ mode: 'lichess', store, reader })).rejects.toMatchObject({ code: 'STORAGE_UNAVAILABLE' })
  })

  it('classifies reader failures separately from store failures', async () => {
    const store = new MemoryPublisher()
    await store.publish({ key, pgn: opening })
    const broken: PageReader = {
      probe: () => 'supported',
      verify() { throw new Error('malformed record') },
    }
    await expect(DatabaseEngine.open({ mode: 'lichess', store, reader: broken }))
      .rejects.toMatchObject({ code: 'INVALID_DATA' })
  })
})
