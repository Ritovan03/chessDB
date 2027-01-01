import { defineConfig } from '@playwright/test'
import { existsSync } from 'node:fs'

const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const port = Number(process.env.LICHESSDB_TEST_PORT ?? 32180)
export default defineConfig({
  testDir: './tests/e2e/browser',
  timeout: 45_000,
  expect: { timeout: 15_000 },
  workers: 1,
  use: {
    baseURL: 'http://127.0.0.1:' + port,
    launchOptions: { ...(process.platform === 'win32' && existsSync(edge) && { executablePath: edge }) },
  },
  webServer: {
    command: 'node tests/e2e/browser/server.mjs',
    url: 'http://127.0.0.1:' + port + '/api/v1/health',
    env: { LICHESSDB_PORT: String(port) },
    timeout: 60_000,
  },
})
