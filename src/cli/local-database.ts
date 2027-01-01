import { DatabaseEngine } from '../sql/engine.js'
import { LocalPgnStore } from '../storage/local-pgn-store.js'
import { pageReader, placePage } from '../records/framing/pgn-page.js'

export async function openLocalDatabase(dataDir: string, options: { compress?: boolean; allowBlocked?: boolean } = {}) {
  const store = await LocalPgnStore.open(dataDir)
  try {
    const engine = await DatabaseEngine.open({
      mode: 'local', store, reader: pageReader, place: placePage,
      largeRecords: { compress: options.compress ?? process.env.LICHESSDB_COMPRESSION === 'auto' },
    }, options.allowBlocked)
    return { engine, close: () => store.close() }
  } catch (error) {
    try {
      await store.close()
    } catch (closeError) {
      throw new AggregateError([error, closeError], 'Could not open or release the local database')
    }
    throw error
  }
}
