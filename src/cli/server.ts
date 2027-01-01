import { createServer } from '../api/server.js'
import { readRuntimeConfig } from './config.js'
import { openLichessDatabase } from './lichess.js'
import { openLocalDatabase } from './local-database.js'

const { port, mode, dataDir } = readRuntimeConfig()
const database = mode === 'local'
  ? await openLocalDatabase(dataDir, { allowBlocked: true })
  : await openLichessDatabase(process.env, true)
const host = '127.0.0.1:' + port
const app = createServer(database.engine, {
  host, origin: process.env.LICHESSDB_ORIGIN ?? 'http://' + host, mode,
  webRoot: new URL('../../web/dist/', import.meta.url),
})
app.addHook('onClose', database.close)
try {
  await app.listen({ port, host: '127.0.0.1' })
  console.log('LichessDB listening at http://' + host)
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => { void app.close() })
} catch (error) {
  await app.close()
  console.error(error instanceof Error ? error.message : 'Unable to start LichessDB')
  process.exitCode = 1
}
