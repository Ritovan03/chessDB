export type StorageMode = 'local' | 'lichess'

export interface RuntimeConfig {
  mode: StorageMode
  dataDir: string
  port: number
}

export function readRuntimeConfig(env: Readonly<NodeJS.ProcessEnv> = process.env): RuntimeConfig {
  const mode = env.LICHESSDB_MODE ?? 'local'
  if (mode !== 'local' && mode !== 'lichess') {
    throw new Error('LICHESSDB_MODE must be local or lichess')
  }

  const dataDir = env.LICHESSDB_DATA_DIR ?? 'data/demo'
  if (dataDir.trim() === '') throw new Error('LICHESSDB_DATA_DIR must not be empty')

  const portText = env.LICHESSDB_PORT ?? '3000'
  const port = Number(portText)
  if (!/^[0-9]+$/.test(portText) || port < 1 || port > 65_535) {
    throw new Error('LICHESSDB_PORT must be a decimal port from 1 through 65535')
  }

  if (mode === 'lichess' && !env.LICHESS_TOKEN?.trim()) {
    throw new Error('LICHESS_TOKEN is required in lichess mode')
  }

  return { mode, dataDir, port }
}
