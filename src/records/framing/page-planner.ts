import { DatabaseError } from '../../errors.js'
import type { PageKey, PageWrite } from '../../storage/game-store.js'
import { MAX_UVAR } from '../serialization/bytes.js'
import { samePage, verifyPage, type PagePlacer, type PageReader, type VerifiedPage } from './page.js'

interface PagePlan {
  readonly write: PageWrite
  readonly verified: VerifiedPage
}

export function planAppend(
  stream: Omit<PageKey, 'page'>,
  record: Uint8Array,
  tail: (Omit<VerifiedPage, 'records'> & { readonly pgn: string; readonly recordCount: number }) | null,
  place: PagePlacer,
  reader: PageReader,
): PagePlan {
  function attempt(key: PageKey, extendsTail: boolean): PagePlan | null {
    const pgn = place(key, record, tail?.pgn ?? null)
    if (pgn === null) return null

    const page = verifyPage(reader, pgn)
    if (!samePage(page.key, key)) throw new DatabaseError('INVALID_DATA', 'Planned page has the wrong key')
    if (extendsTail && tail && (
      page.moves.length <= tail.moves.length ||
      tail.moves.some((move, index) => move !== page.moves[index])
    )) {
      throw new DatabaseError('INVALID_DATA', 'Planned extension changed the committed mainline')
    }
    const expectedCount = extendsTail && tail ? tail.recordCount + 1 : 1
    const appended = page.records.at(-1)
    if (page.records.length !== expectedCount || !appended || appended.length !== record.length ||
        appended.some((byte, index) => byte !== record[index])) {
      throw new DatabaseError('INVALID_DATA', 'Planned page did not round-trip the new record')
    }

    // Confirmation runs after a store write and must compare against the original plan.
    const verified = {
      ...page, key: { ...page.key }, moves: [...page.moves],
      records: page.records.map((record) => Uint8Array.from(record)),
    }
    return { write: { key, pgn }, verified }
  }

  if (tail) {
    const extension = attempt(tail.key, true)
    if (extension) return extension
  }

  const page = (tail?.key.page ?? 0) + 1
  if (page <= MAX_UVAR) {
    const successor = attempt({ ...stream, page }, false)
    if (successor) return successor
  }
  throw new DatabaseError('CAPACITY_EXCEEDED', 'Record cannot fit on a new page')
}
