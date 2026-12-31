import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = new URL('../', import.meta.url)
const tracked = execFileSync('git', ['ls-files', '-z'], {
  cwd: fileURLToPath(root),
  encoding: 'utf8',
}).split('\0').filter(Boolean)

const errors = []
for (const directory of ['src', 'tests', 'docs', 'examples', 'scripts', 'benchmarks']) {
  if (!tracked.some((path) => path.startsWith(`${directory}/`))) {
    errors.push(`${directory}/ has no tracked files`)
  }
}

for (const path of tracked.filter((path) => path.endsWith('/.gitkeep'))) {
  try {
    const file = new URL(path.split('/').map(encodeURIComponent).join('/'), root)
    if (readFileSync(file).length !== 0) {
      errors.push(`${path} must be empty`)
    }
  } catch (error) {
    errors.push(`Cannot read ${path}: ${error.code ?? error.message}`)
  }
}

if (errors.length > 0) {
  console.error(errors.join('\n'))
  process.exitCode = 1
} else {
  console.log('Scaffold verification passed.')
}
