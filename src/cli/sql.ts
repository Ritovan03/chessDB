import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { DatabaseError } from '../errors.js'
import { readRuntimeConfig } from './config.js'
import { openLocalDatabase } from './local-database.js'

export async function runSqlCli(args: readonly string[], env: Readonly<NodeJS.ProcessEnv> = process.env): Promise<string> {
  const { values, positionals } = parseArgs({
    args: [...args],
    allowPositionals: true,
    options: { 'data-dir': { type: 'string' } },
  })
  if (positionals.length !== 1) throw new Error('Usage: npm run sql -- [--data-dir PATH] "SQL statement"')
  const config = readRuntimeConfig({ ...env, ...(values['data-dir'] !== undefined && { LICHESSDB_DATA_DIR: values['data-dir'] }) })
  if (config.mode !== 'local') throw new DatabaseError('UNSUPPORTED_SQL', 'The SQL CLI opens local databases')

  const { engine, close } = await openLocalDatabase(config.dataDir, { compress: env.LICHESSDB_COMPRESSION === 'auto' })
  try {
    const result = await engine.execute(positionals[0]!)
    return JSON.stringify(result)
  } finally {
    await close()
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    console.log(await runSqlCli(process.argv.slice(2)))
  } catch (error) {
    console.error(error instanceof DatabaseError ? error.code + ' ' + error.message : (error as Error).message)
    process.exitCode = 1
  }
}
