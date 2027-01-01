import { mkdir, rename, rmdir, writeFile, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { parseArgs } from 'node:util'
import { pageReader } from '../records/framing/pgn-page.js'
import { DatabaseEngine } from '../sql/engine.js'
import { LichessStore, publishSnapshot } from '../storage/lichess/store.js'
import { openLocalDatabase } from './local-database.js'

export async function openLichessDatabase(env = process.env, allowBlocked = false) {
  const store = new LichessStore(env.LICHESS_TOKEN ?? '')
  await store.checkAccount(env.LICHESSDB_ACCOUNT ?? '')
  const engine = await DatabaseEngine.open({ mode: 'lichess', store, reader: pageReader }, allowBlocked)
  return { engine, store, close: async () => {} }
}

async function restore(directory: string, engine: DatabaseEngine) {
  const pages = engine.read(({ pages }) => pages)
  await mkdir(directory)
  const stage = join(directory, '.restore-' + randomUUID())
  const files: string[] = []
  let staged = false
  try {
    await mkdir(stage)
    staged = true
    for (const [index, page] of pages.entries()) {
      const file = join(stage, (index + 1) + '.pgn')
      files.push(file)
      await writeFile(file, page.pgn, { flag: 'wx', flush: true })
    }
    await rename(stage, join(directory, 'games'))
    return { restoredPages: pages.length }
  } catch (error) {
    await Promise.allSettled(files.map((file) => unlink(file)))
    if (staged) await rmdir(stage).catch(() => {})
    await rmdir(directory).catch(() => {})
    throw error
  }
}

export async function runLichessCli(args: string[], env = process.env) {
  const { positionals, values } = parseArgs({
    args, allowPositionals: true,
    options: { 'data-dir': { type: 'string' }, 'confirm-public-synthetic': { type: 'boolean' } },
  })
  const [command] = positionals
  const directory = values['data-dir']
  if (positionals.length !== 1 || !directory || (command !== 'publish' && command !== 'restore')) {
    throw new Error('Use publish or restore with --data-dir PATH')
  }
  if (command === 'restore') {
    const { engine } = await openLichessDatabase(env)
    return restore(directory, engine)
  }
  const local = await openLocalDatabase(directory)
  try {
    const store = new LichessStore(env.LICHESS_TOKEN ?? '')
    await store.checkAccount(env.LICHESSDB_ACCOUNT ?? '')
    const snapshot = local.engine.read((current) => current)
    if (values['confirm-public-synthetic'] && snapshot.pages.length !== 1) {
      throw new Error('Live publication is limited to one synthetic demo page')
    }
    return await publishSnapshot(store, snapshot, values['confirm-public-synthetic'] ?? false, console.log)
  } finally { await local.close() }
}
