import { DatabaseError } from '../../errors.js'

export const MAX_PGN_BYTES = 1024 * 1024

function invalid(message: string): never {
  throw new DatabaseError('INVALID_DATA', message)
}

/** Yield SAN lazily so discovery can stop before the rest of an unrelated game. */
export function* mainline(pgn: string, checkMetadata = true): Generator<string, void> {
  if (Buffer.byteLength(pgn) > MAX_PGN_BYTES) invalid('PGN exceeds 1 MiB')

  const token = /\s+|\{[^}]*\}|[;%][^\r\n]*|\[\s*([A-Za-z0-9_]+)\s+"((?:\\.|[^"\\\r\n])*)"\s*\]|\(|\)|\$\d+|\d+\.(?:\.\.)?|[^\s{}[\]();%$]+/gy
  let offset = pgn.charCodeAt(0) === 0xfeff ? 1 : 0
  let variation = 0
  let started = false
  let finished = false
  let resultTag: string | undefined
  while (offset < pgn.length) {
    token.lastIndex = offset
    const match = token.exec(pgn)
    if (!match) invalid('Malformed PGN token at character ' + offset)
    const [text, tag, value] = match
    offset = token.lastIndex
    if (/^[\s{;%]/.test(text)) continue
    if (tag) {
      if (started || variation || finished) invalid('PGN tags must precede movetext')
      if (checkMetadata && /^(fen|setup|variant)$/i.test(tag)) invalid('PGN setup and variant overrides are unsupported')
      if (tag === 'Result') {
        if (resultTag !== undefined) invalid('Duplicate PGN Result tag')
        resultTag = value
      }
      continue
    }
    if (finished) invalid('Unexpected token after the PGN result')
    if (text === '(') { variation++; continue }
    if (text === ')') {
      if (variation === 0) invalid('Unmatched PGN variation')
      variation--
      continue
    }
    if (variation) continue
    if (/^(?:\$\d+|\d+\.(?:\.\.)?)$/.test(text)) continue
    if (['*', '1-0', '0-1', '1/2-1/2'].includes(text)) {
      if (text !== '*' || (resultTag !== undefined && resultTag !== text)) {
        invalid('Encoded games require an unfinished PGN result')
      }
      finished = true
      continue
    }
    started = true
    yield text.replace(/[!?]+$/, '')
  }
  if (variation !== 0) invalid('Unclosed PGN variation')
  if (!finished) invalid('Missing unfinished PGN result')
}
