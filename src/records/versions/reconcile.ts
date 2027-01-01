import { DatabaseError } from '../../errors.js'
import { isPrefix } from '../../storage/discovery/rebuild.js'
import { samePage, type VerifiedPage } from '../framing/page.js'

export interface UncertainAppend {
  readonly prior: Pick<VerifiedPage, 'key' | 'moves'> | null
  readonly planned: readonly VerifiedPage[]
}

export function reconcileAppend(intent: UncertainAppend, pages: readonly VerifiedPage[]): 'applied' | 'not-applied' {
  const { prior, planned } = intent
  const first = planned[0]!
  const stream = pages.filter(({ key }) => key.tableId === first.key.tableId && key.stream === first.key.stream)
  if (planned.every((page) => {
    const recovered = stream.find(({ key }) => samePage(key, page.key))
    return recovered && isPrefix(page.moves, recovered.moves) && page.records.every((record, index) => {
      const stored = recovered.records[index]
      return stored?.length === record.length && record.every((byte, offset) => byte === stored[offset])
    })
  })) return 'applied'

  const tail = stream.at(-1)
  if ((!tail && !prior) || (tail && prior && samePage(tail.key, prior.key) &&
      tail.moves.length === prior.moves.length && isPrefix(prior.moves, tail.moves))) {
    return 'not-applied'
  }
  throw new DatabaseError('WRITE_UNCERTAIN', 'Recovered pages do not match the original tail or the attempted append')
}
