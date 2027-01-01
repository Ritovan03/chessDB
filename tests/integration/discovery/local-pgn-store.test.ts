import fs from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openLocalDatabase } from '../../../src/cli/local-database.js'
import { encodeRecord } from '../../../src/records/framing/format.js'
import { decodePage, pageReader, placePage } from '../../../src/records/framing/pgn-page.js'
import { DatabaseEngine } from '../../../src/sql/engine.js'
import { scanDatabase } from '../../../src/storage/discovery/rebuild.js'
import { LocalPgnStore } from '../../../src/storage/local-pgn-store.js'
import type { GameStore } from '../../../src/storage/game-store.js'
import { cutPgn, fixtureHex, fixturePgn } from '../../helpers/pgn-fixtures.js'

const first = fixturePgn('table-42-page-1')
const second = fixturePgn('table-42-page-2')
const stream = { tableId: 42, stream: 'data' } as const
const firstKey = { ...stream, page: 1 }
const secondKey = { ...stream, page: 2 }

let root: string
let close: (() => Promise<void>) | undefined

beforeEach(async () => {
  root = await fs.mkdtemp(join(tmpdir(), 'lichessdb-test-'))
  close = undefined
})

afterEach(async () => {
  vi.restoreAllMocks()
  try {
    await close?.()
  } finally {
    await fs.rm(root, { recursive: true, force: true })
  }
})

function collection(games: string[]): GameStore {
  return {
    get: async () => { throw new Error('Scan supplies the PGN bytes') },
    async *scan() { for (const pgn of games) yield { pgn } },
  }
}

describe('cold discovery', () => {
  it('rebuilds shuffled exports with duplicate snapshots and unrelated games', async () => {
    const games = [second, cutPgn(first, 134), '1. e4 e5 *', fixturePgn('legacy-preview'), first]
    const a = await scanDatabase(collection(games), pageReader)
    const b = await scanDatabase(collection(games.toReversed()), pageReader)
    expect(a.report).toEqual({
      scanned: 5, unrelated: 2, verifiedPages: 2, verifiedRecords: 6,
      duplicateSnapshots: 1, complete: true, issues: [],
    })
    expect(b.report).toEqual(a.report)
    expect(b.pages.map(({ page }) => page)).toEqual(a.pages.map(({ page }) => page))
    expect(a.pages[1]?.page.details?.frames.at(-1)).toMatchObject({ header: { kind: 'delete' }, lastPly: 83 })
  }, 30_000)

  it('rejects a missing predecessor and a successor linked to a superseded prefix', async () => {
    const missing = await scanDatabase(collection([second]), pageReader)
    expect(missing.report).toMatchObject({ complete: false, issues: [{ detail: expect.stringContaining('Missing predecessor') }] })
    const shortened = await scanDatabase(collection([second, cutPgn(first, 134)]), pageReader)
    expect(shortened.report).toMatchObject({ complete: false, issues: [{ detail: expect.stringContaining('Predecessor checksum') }] })
  }, 20_000)

  it('rejects a fork and a damaged newer mainline, even alongside a valid older copy', async () => {
    const prefix = cutPgn(first, 87)
    const record = encodeRecord({ kind: 'row', schemaVersion: 1, rowId: 7, version: 1, payload: new Uint8Array() })
    const fork = placePage(firstKey, record, prefix)!
    const diverged = await scanDatabase(collection([cutPgn(first, 134), fork]), pageReader)
    expect(diverged.report).toMatchObject({ complete: false, issues: [{ detail: expect.stringContaining('Divergent') }] })
    const damaged = await scanDatabase(collection([prefix, cutPgn(first, 181)]), pageReader)
    expect(damaged.report.complete).toBe(false)
    expect(damaged.report.issues[0]?.code).toBe('INVALID_DATA')
  }, 30_000)

  it('retains the last verified snapshot for diagnosis when a scan is interrupted', async () => {
    let interrupt = false
    const store: GameStore = {
      get: async () => { throw new Error('Scan supplies the PGN bytes') },
      async *scan() {
        yield { pgn: cutPgn(first, 87) }
        if (interrupt) throw Object.assign(new Error('permission denied'), { code: 'EACCES' })
      },
    }
    const engine = await DatabaseEngine.open({ mode: 'lichess', store, reader: pageReader })
    const snapshot = engine.read((value) => value)
    interrupt = true
    await expect(engine.rebuild()).rejects.toMatchObject({ code: 'STORAGE_UNAVAILABLE' })
    expect(engine.status()).toMatchObject({ state: 'stale', lastVerified: snapshot })
    expect(engine.status().lastVerified).toBe(snapshot)
    expect(() => engine.read(() => 0)).toThrow('permission denied')
    interrupt = false
    await engine.rebuild()
    expect(engine.status().state).toBe('ready')
  }, 20_000)
})

describe('local PGN persistence', () => {
  it('extends a copied page, confirms the write, and cold-opens the same frames', async () => {
    const games = join(root, 'games')
    await fs.mkdir(games)
    const prior = cutPgn(first, 87)
    await fs.writeFile(join(games, 'renamed-export.pgn'), prior)
    const database = await openLocalDatabase(root)
    close = database.close
    const record = fixtureHex('table-42-page-1')[1]!.subarray(0, -4)
    const page = await database.engine.append(() => ({ stream, record }))
    expect(page).toMatchObject({ reference: { id: 'renamed-export.pgn' }, recordCount: 2 })
    expect(page?.frames?.[1]).toMatchObject({ firstPly: 88, lastPly: 134 })
    await database.close()
    const reopened = await openLocalDatabase(root)
    close = reopened.close
    expect(reopened.engine.read(({ pages }) => pages)).toEqual([page])
  }, 30_000)

  it('rolls a full page over and links the new page without altering its predecessor', async () => {
    const games = join(root, 'games')
    await fs.mkdir(games)
    await fs.writeFile(join(games, 'old.pgn'), first)
    const database = await openLocalDatabase(root)
    close = database.close
    const record = fixtureHex('table-42-page-2')[0]!.subarray(10, -4)
    const newPage = await database.engine.append(() => ({ stream, record }))
    expect(newPage?.key).toEqual(secondKey)
    expect(decodePage(newPage!.pgn).details.header.previousCrc).toBe(0x3385_9f94)
    expect(await fs.readFile(join(games, 'old.pgn'), 'utf8')).toBe(first)
  }, 30_000)

  it('publishes a consecutive batch together and ignores abandoned staging files', async () => {
    const store = await LocalPgnStore.open(root)
    close = () => store.close()
    await fs.writeFile(join(root, 'games', '.stage-abandoned.pgn'), second)
    const refs = await store.commit(null, [{ key: firstKey, pgn: first }, { key: secondKey, pgn: second }])
    expect(refs[0]?.id.split('/')[0]).toBe(refs[1]?.id.split('/')[0])
    expect(await store.get(refs[1]!)).toBe(second)
    expect((await scanDatabase(store, pageReader)).report).toMatchObject({ scanned: 2, verifiedRecords: 6, complete: true })
    await expect(store.get({ store: 'local', id: '../outside.pgn' })).rejects.toMatchObject({ code: 'MISSING_GAME' })
  }, 30_000)

  it('leaves the old page in place when rename fails and rejects stale tail revisions', async () => {
    const store = await LocalPgnStore.open(root)
    close = () => store.close()
    const pgn = cutPgn(first, 87)
    const longer = cutPgn(first, 134)
    const write = { key: firstKey, pgn: longer }
    const [reference] = await store.commit(null, [{ key: firstKey, pgn }])
    const expected = { pgn, reference: reference! }
    const rename = vi.spyOn(fs, 'rename').mockRejectedValueOnce(new Error('interrupted before rename'))
    await expect(store.commit(expected, [write])).rejects.toMatchObject({ code: 'STORAGE_UNAVAILABLE' })
    rename.mockRestore()
    expect(await store.get(reference!)).toBe(pgn)
    await store.commit(expected, [write])
    await expect(store.commit(expected, [write])).rejects.toMatchObject({ code: 'STALE_WRITE' })
    expect(await store.get(reference!)).toBe(longer)
  }, 30_000)

  it('rejects a validly framed but nonconsecutive row version before publication', async () => {
    const database = await openLocalDatabase(root)
    close = database.close
    const catalog = fixtureHex('table-42-page-1')[0]!.subarray(10, -4)
    const initial = await database.engine.append(() => ({ stream, record: catalog }))
    const skipped = encodeRecord({ kind: 'row', rowId: 1, version: 2, schemaVersion: 1, payload: new Uint8Array() })
    await expect(database.engine.append(() => ({ stream, record: skipped })))
      .rejects.toMatchObject({ code: 'INVALID_DATA', message: expect.stringContaining('Nonconsecutive version') })
    expect(database.engine.read(({ pages }) => pages)).toEqual([initial])
    expect((await fs.readdir(join(root, 'games'))).filter((name) => name.endsWith('.pgn'))).toHaveLength(1)
  }, 30_000)

  it('requires explicit stale-lock recovery and refuses to recover a live writer lock', async () => {
    const store = await LocalPgnStore.open(root)
    close = () => store.close()
    const owner = await LocalPgnStore.readLock(root)
    await expect(LocalPgnStore.open(root)).rejects.toThrow('already has a writer')
    await expect(LocalPgnStore.recoverStaleLock(root, owner)).rejects.toThrow('still running')
    await expect(LocalPgnStore.recoverStaleLock(root, { ...owner, pid: owner.pid + 1 }))
      .rejects.toMatchObject({ code: 'STALE_WRITE' })
    await store.close()
    await fs.writeFile(join(root, 'games', '.writer.lock'), JSON.stringify(owner))
    await expect(LocalPgnStore.open(root)).rejects.toThrow('already has a writer')
    const kill = vi.spyOn(process, 'kill').mockImplementationOnce(() => {
      throw Object.assign(new Error('No such process'), { code: 'ESRCH' })
    })
    await LocalPgnStore.recoverStaleLock(root, owner)
    kill.mockRestore()
    const reopened = await LocalPgnStore.open(root)
    close = () => reopened.close()
  })
})
