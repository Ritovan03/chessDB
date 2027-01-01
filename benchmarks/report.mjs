import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { arch, cpus, platform, release, totalmem } from 'node:os'

export function distribution(values) {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  const middle = (sorted.length - 1) / 2
  return {
    median: (sorted[Math.floor(middle)] + sorted[Math.ceil(middle)]) / 2,
    p95: sorted[Math.ceil(.95 * sorted.length) - 1],
  }
}
assert.deepEqual(distribution([6, 2, 10, 1, 4]), { median: 4, p95: 10 })
assert.deepEqual(distribution([8, 2]), { median: 5, p95: 8 })

export async function report(name, details) {
  const dir = new URL('./results/', import.meta.url)
  const lock = JSON.parse(await readFile(new URL('../package-lock.json', import.meta.url)))
  const environment = {
    node: process.version, chessJs: lock.packages['node_modules/chess.js'].version,
    platform: platform(), release: release(), arch: arch(), cpu: cpus()[0]?.model, memoryBytes: totalmem(),
  }
  const result = { format: 1, seed: 42, environment, ...details }
  await mkdir(dir, { recursive: true })
  const file = new URL(name + '.json', dir)
  await writeFile(file, JSON.stringify(result, null, 2) + '\n')
  console.log('Saved ' + name + ' to benchmarks/results/')
}
