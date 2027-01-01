import { runLichessCli } from './lichess.js'

try {
  console.log(JSON.stringify(await runLichessCli(process.argv.slice(2))))
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Lichess operation failed')
  process.exitCode = 1
}
