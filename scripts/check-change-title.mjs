import { readFileSync } from 'node:fs'

const [mode, value] = process.argv.slice(2)
const format = /^(feat|fix|docs|refactor|test|build|ci|chore|perf|style|revert)(\([a-z0-9]+(?:[-/][a-z0-9]+)*\))?!?: \S(?:.*\S)?$/u

let title
try {
  if (mode === 'commit' && value) {
    title = readFileSync(value, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/, 1)[0]
  } else if (mode === 'pr' && value) {
    title = value
  } else {
    throw new Error('Usage: check-change-title.mjs commit <message-file> | pr <title>')
  }

  if (typeof title !== 'string' || /[\r\n]/u.test(title) || !format.test(title) || [...title].length > 72) {
    throw new Error('Use type(scope): short description, up to 72 characters. Example: docs(plan): describe page rollover')
  }
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
