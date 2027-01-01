import { copyFile, mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openLocalDatabase } from '../../../dist/cli/local-database.js'
import { createServer } from '../../../dist/api/server.js'

const data = await mkdtemp(join(tmpdir(), 'lichessdb-browser-'))
await mkdir(join(data, 'games'))
for (const page of [1, 2]) {
  const file = 'table-42-page-' + page + '.pgn'
  await copyFile(new URL('../../fixtures/pgn/' + file, import.meta.url), join(data, 'games', file))
}
const database = await openLocalDatabase(data)
const port = Number(process.env.LICHESSDB_PORT)
const host = '127.0.0.1:' + port
const app = createServer(database.engine, {
  host, origin: 'http://' + host, webRoot: new URL('../../../web/dist/', import.meta.url),
})
app.addHook('onClose', async () => {
  await database.close()
  await rm(data, { recursive: true, force: true })
})
try {
  await app.listen({ port, host: '127.0.0.1' })
  for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => { void app.close() })
} catch (error) {
  await app.close()
  throw error
}
