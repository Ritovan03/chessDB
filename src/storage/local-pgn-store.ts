import { randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import { join } from 'node:path'
import { DatabaseError } from '../errors.js'
import { MAX_PGN_BYTES } from '../codec/pgn/mainline.js'
import { samePage } from '../records/framing/page.js'
import { decodePage, pageReader } from '../records/framing/pgn-page.js'
import { isPrefix, resolvePages, scanDatabase } from './discovery/rebuild.js'
import type { GameReference, LocalPageStore, PageWrite, StoredGame } from './game-store.js'

const LOCK = '.writer.lock'
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/

function errno(error: unknown, ...codes: string[]): boolean {
  return error instanceof Error && 'code' in error && codes.some((code) => code === error.code)
}

function availableName(name: string): boolean {
  return name.toLowerCase().endsWith('.pgn') && !name.startsWith('.') && !/[/\\:\u0000]/.test(name)
}

function batchName(name: string): boolean {
  return name.startsWith('batch-') && uuid.test(name.slice(6))
}

async function writeExclusive(path: string, text: string): Promise<void> {
  const file = await fs.open(path, 'wx')
  try {
    try {
      await file.writeFile(text, 'utf8')
      await file.sync()
    } finally {
      await file.close()
    }
  } catch (error) {
    await fs.unlink(path).catch(() => {})
    throw error
  }
}

async function syncDirectory(path: string): Promise<void> {
  if (process.platform === 'win32') return
  const dir = await fs.open(path, 'r')
  try {
    await dir.sync()
  } catch (error) {
    if (!errno(error, 'EINVAL', 'ENOTSUP')) throw error
  } finally {
    await dir.close()
  }
}

export interface LockOwner {
  readonly pid: number
  readonly token: string
}

export class LocalPgnStore implements LocalPageStore {
  #pending = Promise.resolve()
  #closing: Promise<void> | null = null

  private constructor(private readonly gamesDir: string, private readonly owner: LockOwner) {}

  static async open(dataDir: string): Promise<LocalPgnStore> {
    const path = join(dataDir, 'games')
    const owner = { pid: process.pid, token: randomUUID() }
    try {
      await fs.mkdir(path, { recursive: true })
      const gamesDir = await fs.realpath(path)
      await writeExclusive(join(gamesDir, LOCK), JSON.stringify(owner))
      return new LocalPgnStore(gamesDir, owner)
    } catch (cause) {
      const message = errno(cause, 'EEXIST') ? 'Local namespace already has a writer lock' : 'Could not acquire writer lock'
      throw new DatabaseError('STORAGE_UNAVAILABLE', message, { cause })
    }
  }

  static async readLock(dataDir: string): Promise<LockOwner> {
    return LocalPgnStore.#lockOwner(join(dataDir, 'games', LOCK))
  }

  static async #lockOwner(path: string): Promise<LockOwner> {
    let owner: unknown
    try {
      owner = JSON.parse(await fs.readFile(path, 'utf8'))
    } catch (cause) {
      throw new DatabaseError('STORAGE_UNAVAILABLE', 'Could not read writer lock; inspect it before recovery', { cause })
    }
    if (!owner || typeof owner !== 'object' || !('pid' in owner) || typeof owner.pid !== 'number' ||
        !Number.isSafeInteger(owner.pid) || owner.pid < 1 || !('token' in owner) ||
        typeof owner.token !== 'string' || !uuid.test(owner.token)) {
      throw new DatabaseError('STORAGE_UNAVAILABLE', 'Malformed writer lock requires manual recovery')
    }
    return { pid: owner.pid, token: owner.token }
  }

  static async recoverStaleLock(dataDir: string, confirmed: LockOwner): Promise<void> {
    const lock = join(dataDir, 'games', LOCK)
    const guard = lock + '.recovery'
    await writeExclusive(guard, String(process.pid))
    try {
      const owner = await LocalPgnStore.readLock(dataDir)
      if (owner.pid !== confirmed.pid || owner.token !== confirmed.token) {
        throw new DatabaseError('STALE_WRITE', 'Writer lock changed before recovery')
      }
      try {
        process.kill(owner.pid, 0)
      } catch (error) {
        if (!errno(error, 'ESRCH')) throw error
        await fs.unlink(lock)
        return
      }
      throw new DatabaseError('STORAGE_UNAVAILABLE', 'Writer process is still running')
    } finally {
      await fs.unlink(guard)
    }
  }

  close(): Promise<void> {
    this.#closing ??= this.#pending.then(async () => {
      const lock = join(this.gamesDir, LOCK)
      const current = await LocalPgnStore.#lockOwner(lock)
      if (current.token !== this.owner.token) {
        throw new DatabaseError('STALE_WRITE', 'Writer lock ownership changed')
      }
      await fs.unlink(lock)
    })
    return this.#closing
  }

  async get(reference: GameReference): Promise<string> {
    const parts = reference.id.split('/')
    const name = parts.at(-1)!
    if (reference.store !== 'local' || !availableName(name) ||
        !(parts.length === 1 || (parts.length === 2 && batchName(parts[0]!)))) {
      throw new DatabaseError('MISSING_GAME', 'Invalid local game reference')
    }
    const path = join(this.gamesDir, ...parts)
    try {
      if ((parts.length === 2 && !(await fs.lstat(join(this.gamesDir, parts[0]!))).isDirectory()) ||
          !(await fs.lstat(path)).isFile()) {
        throw new DatabaseError('MISSING_GAME', 'Local game is not a regular file')
      }
      const file = await fs.open(path, 'r')
      try {
        const chunks: Buffer[] = []
        let size = 0
        for await (const chunk of file.createReadStream({ end: MAX_PGN_BYTES, autoClose: false })) {
          size += chunk.length
          if (size > MAX_PGN_BYTES) throw new DatabaseError('INVALID_DATA', 'Local PGN exceeds 1 MiB')
          chunks.push(chunk)
        }
        try {
          return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(Buffer.concat(chunks))
        } catch (cause) {
          throw new DatabaseError('INVALID_DATA', 'Local PGN contains invalid UTF-8', { cause })
        }
      } finally {
        await file.close()
      }
    } catch (cause) {
      if (cause instanceof DatabaseError) throw cause
      if (errno(cause, 'ENOENT', 'ENOTDIR')) throw new DatabaseError('MISSING_GAME', 'Local game is missing', { cause })
      throw new DatabaseError('STORAGE_UNAVAILABLE', 'Could not read local game ' + reference.id, { cause })
    }
  }

  async *scan(): AsyncIterable<StoredGame> {
    const directory = await fs.opendir(this.gamesDir)
    for await (const entry of directory) {
      if (entry.isFile() && availableName(entry.name)) {
        yield await this.#game(entry.name)
      } else if (entry.isDirectory() && batchName(entry.name)) {
        for await (const file of await fs.opendir(join(this.gamesDir, entry.name))) {
          if (file.isFile() && availableName(file.name)) yield await this.#game(entry.name + '/' + file.name)
        }
      }
    }
  }

  async #game(id: string): Promise<StoredGame> {
    const reference = { store: 'local', id } as const
    return { pgn: await this.get(reference), reference }
  }

  commit(expectedTail: StoredGame | null, writes: readonly PageWrite[]): Promise<readonly GameReference[]> {
    if (this.#closing) return Promise.reject(new DatabaseError('STORAGE_UNAVAILABLE', 'Local writer is closed'))
    const task = this.#pending.then(() => this.#commit(expectedTail, writes))
    this.#pending = task.then(() => {}, () => {})
    return task
  }

  async #commit(expectedTail: StoredGame | null, writes: readonly PageWrite[]): Promise<GameReference[]> {
    const first = writes[0]
    if (!first) throw new DatabaseError('INVALID_DATA', 'Empty page commit')
    const { pages, report } = await scanDatabase(this, pageReader)
    if (!report.complete || (first.key.stream === 'index' && report.issues.length)) {
      throw new DatabaseError('STALE_WRITE', 'Reconcile the local scan before writing')
    }

    const stream = pages.filter(({ page }) => page.key.tableId === first.key.tableId && page.key.stream === first.key.stream)
    const tail = stream.at(-1)
    const expected = expectedTail && (expectedTail.pgn === tail?.game.pgn ? tail.page : decodePage(expectedTail.pgn))
    if ((!expected && tail) || (expected && (!tail || !samePage(tail.page.key, expected.key) ||
        tail.page.moves.length !== expected.moves.length || !isPrefix(expected.moves, tail.page.moves))) ||
        (expectedTail?.reference && expectedTail.reference.store !== 'local')) {
      throw new DatabaseError('STALE_WRITE', 'The local tail changed')
    }

    const extension = tail !== undefined && samePage(tail.page.key, first.key)
    const start = extension ? tail.page.key.page : (tail?.page.key.page ?? 0) + 1
    if ((extension && writes.length > 1) || writes.some(({ key }, index) =>
      !samePage(key, { ...first.key, page: start + index }))) {
      throw new DatabaseError('INVALID_DATA', 'Commit must extend the tail or publish consecutive fresh pages')
    }
    const planned = writes.map((write) => {
      const page = decodePage(write.pgn)
      if (!samePage(page.key, write.key)) throw new DatabaseError('INVALID_DATA', 'PGN page key differs from write key')
      return { page, game: { pgn: write.pgn } }
    })
    if (extension && (!isPrefix(tail.page.moves, planned[0]!.page.moves) ||
        tail.page.moves.length === planned[0]!.page.moves.length)) {
      throw new DatabaseError('INVALID_DATA', 'Replacement must preserve and extend the current mainline')
    }
    const resolved = resolvePages([...(extension ? stream.slice(0, -1) : stream), ...planned])
    if (resolved.issues.length) throw new DatabaseError('INVALID_DATA', resolved.issues[0]!.detail)

    const token = randomUUID()
    const stage = join(this.gamesDir, '.stage-' + token)
    const batch = writes.length > 1 ? 'batch-' + token : null
    const id = extension ? tail.game.reference!.id : token + '.pgn'
    const references = writes.map((_, index): GameReference => ({
      store: 'local', id: batch ? batch + '/' + (index + 1) + '.pgn' : id,
    }))
    const destination = join(this.gamesDir, ...(batch ?? id).split('/'))
    let published = false
    let staged = false
    try {
      if (batch) {
        await fs.mkdir(stage)
        staged = true
        for (const [index, write] of writes.entries()) {
          await writeExclusive(join(stage, (index + 1) + '.pgn'), write.pgn)
        }
        await syncDirectory(stage)
      } else {
        await writeExclusive(stage, first.pgn)
        staged = true
      }
      if (tail?.game.reference) {
        let current: string
        try {
          current = await this.get(tail.game.reference)
        } catch (error) {
          if (error instanceof DatabaseError && error.code === 'MISSING_GAME') {
            throw new DatabaseError('STALE_WRITE', 'The local tail disappeared before publication', { cause: error })
          }
          throw error
        }
        if (current !== tail.game.pgn) throw new DatabaseError('STALE_WRITE', 'The local tail changed before publication')
      }
      await fs.rename(stage, destination)
      published = true
      await syncDirectory(this.gamesDir)
      if (extension && id.includes('/')) await syncDirectory(join(this.gamesDir, id.split('/')[0]!))
      return references
    } catch (cause) {
      // Staging names are excluded from scans even if cleanup is interrupted.
      if (!published && staged) {
        if (batch) {
          await Promise.allSettled(writes.map((_, index) => fs.unlink(join(stage, (index + 1) + '.pgn'))))
          await fs.rmdir(stage).catch(() => {})
        } else {
          await fs.unlink(stage).catch(() => {})
        }
      }
      if (!published && cause instanceof DatabaseError && cause.code === 'STALE_WRITE') throw cause
      throw new DatabaseError(
        published ? 'WRITE_UNCERTAIN' : 'STORAGE_UNAVAILABLE',
        published ? 'Could not confirm durable local publication' : 'Could not publish local PGN',
        { cause },
      )
    }
  }
}
