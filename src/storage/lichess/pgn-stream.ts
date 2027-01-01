import { MAX_PGN_BYTES } from '../../codec/pgn/mainline.js'
import { DatabaseError } from '../../errors.js'

const result = /^(?:\*|1-0|0-1|1\/2-1\/2)$/

export async function* splitPgn(chunks: AsyncIterable<Uint8Array>): AsyncGenerator<string> {
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let game = ''
  let bytes = 0
  let token = ''
  let context: 'tag' | 'brace' | 'line' | null = null
  let quoted = false
  let escaped = false
  let variation = 0
  let started = false
  let hasTags = false

  function* consume(text: string) {
    for (const char of text) {
      if (!context && /[\s\[{}();%]/.test(char)) {
        if (!variation && result.test(token)) {
          yield game.trim()
          game = ''
          bytes = 0
          started = false
          hasTags = false
        }
        token = ''
      }
      game += char
      bytes += Buffer.byteLength(char)
      if (bytes > MAX_PGN_BYTES) throw new DatabaseError('INVALID_DATA', 'Lichess PGN exceeds 1 MiB')
      if (context === 'tag') {
        if (!escaped && char === '"') quoted = !quoted
        if (!quoted && char === ']') context = null
        escaped = quoted && !escaped && char === '\\'
      } else if (context === 'brace') {
        if (char === '}') context = null
      } else if (context === 'line') {
        if (char === '\n' || char === '\r') context = null
      } else if (char === '[') {
        if (started || variation) throw new DatabaseError('INVALID_DATA', 'Lichess export contains an unfinished game')
        context = 'tag'
        hasTags = true
      } else if (char === '{') context = 'brace'
      else if (char === ';' || char === '%') context = 'line'
      else if (char === '(') variation++
      else if (char === ')') {
        if (--variation < 0) throw new DatabaseError('INVALID_DATA', 'Invalid PGN variation')
      } else if (char === '}') throw new DatabaseError('INVALID_DATA', 'Unexpected PGN comment terminator')
      else if (!/\s/.test(char)) {
        started = true
        token += char
      }
    }
  }

  for await (const chunk of chunks) yield* consume(decoder.decode(chunk, { stream: true }))
  yield* consume(decoder.decode())
  if (!context && !variation && result.test(token)) yield game.trim()
  else if (started || hasTags || variation || context === 'brace' || context === 'tag') {
    throw new DatabaseError('INVALID_DATA', 'Truncated Lichess PGN export')
  }
}
