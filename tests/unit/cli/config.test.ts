import { describe, expect, it } from 'vitest'
import { readRuntimeConfig } from '../../../src/cli/config.js'

describe('runtime configuration', () => {
  it('defaults to local storage without credentials', () => {
    expect(readRuntimeConfig({})).toEqual({ mode: 'local', dataDir: 'data/demo', port: 3000 })
  })

  it('accepts explicit settings', () => {
    expect(readRuntimeConfig({
      LICHESSDB_MODE: 'lichess',
      LICHESSDB_DATA_DIR: 'data/test',
      LICHESSDB_PORT: '65535',
      LICHESS_TOKEN: 'test-token',
    })).toEqual({ mode: 'lichess', dataDir: 'data/test', port: 65_535 })
  })

  it.each(['', '0', '65536', '3.5', ' 3000', '1e3', '0x50', '3000\n'])(
    'rejects port %j', (port) => {
      expect(() => readRuntimeConfig({ LICHESSDB_PORT: port })).toThrow('LICHESSDB_PORT')
    },
  )

  it('rejects unsupported modes and invalid storage settings', () => {
    expect(() => readRuntimeConfig({ LICHESSDB_MODE: 'remote' })).toThrow('LICHESSDB_MODE')
    expect(() => readRuntimeConfig({ LICHESSDB_MODE: 'lichess' })).toThrow('LICHESS_TOKEN')
    expect(() => readRuntimeConfig({ LICHESSDB_DATA_DIR: ' ' })).toThrow('LICHESSDB_DATA_DIR')
  })
})
