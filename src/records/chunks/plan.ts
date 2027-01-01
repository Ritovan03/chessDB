import { crc32, deflateSync } from 'node:zlib'
import { DatabaseError } from '../../errors.js'
import type { PageKey } from '../../storage/game-store.js'
import { encodePagePrefix } from '../framing/pgn-page.js'
import { encodeRecord, MAX_PARTS, parseRecord, type RecordInput } from '../framing/format.js'
import { tryPage, type PagePlan, type PlacementTail } from '../framing/page-planner.js'
import type { PagePlacer, PageReader, PlacementBudget } from '../framing/page.js'
import { MAX_UVAR } from '../serialization/bytes.js'

export function planObject(
  stream: Omit<PageKey, 'page'>, body: Uint8Array, tail: PlacementTail | null,
  place: PagePlacer, reader: PageReader, options: { compress: boolean; maxPlies?: number; freshPage?: boolean },
): PagePlan[] {
  const header = parseRecord(body)
  const budget: PlacementBudget = { remaining: 65_536, ...(options.maxPlies !== undefined && { maxPlies: options.maxPlies }) }
  if (header.flags) throw new DatabaseError('INVALID_DATA', 'Expected a complete raw record')
  const raw = body.subarray(body.length - header.payloadLength)
  const first = (tail?.key.page ?? 0) + 1
  const representations = [{ bytes: raw, flag: 0 }]
  if (options.compress && raw.length) {
    const bytes = deflateSync(raw)
    if (bytes.length <= raw.length) representations.push({ bytes, flag: 1 })
  }
  const integrity = { originalLength: raw.length, wholeCrc: crc32(raw) }
  const identity = { ...header, kind: header.kind as RecordInput['kind'] }
  const whole = representations.map(({ bytes, flag }) =>
    flag ? encodeRecord({ ...identity, ...integrity, flags: flag, payload: bytes }) : body)
    .sort((a, b) => a.length - b.length)

  for (const page of [...(tail && !options.freshPage ? [tail.key.page] : []), first]) {
    if (page > MAX_UVAR) break
    for (const record of whole) {
      const fit = tryPage({ ...stream, page }, record, tail, place, reader, budget)
      if (fit) return [fit]
    }
  }

  let best: { plan: PagePlan[]; length: number } | undefined
  for (const { bytes, flag } of representations) {
    for (let size = Math.floor(bytes.length / 2); size >= 1 && budget.remaining; size = Math.floor(size / 2)) {
      const count = Math.ceil(bytes.length / size)
      if (count > MAX_PARTS || first + count - 1 > MAX_UVAR) break
      const plan: PagePlan[] = []
      let previous = tail
      let length = 0
      for (let chunk = 0; chunk < count; chunk++) {
        const record = encodeRecord({
          ...identity, ...integrity, flags: flag | 2, chunk, count, payload: bytes.subarray(chunk * size, (chunk + 1) * size),
        })
        const fit = tryPage({ ...stream, page: first + chunk }, record, previous, place, reader, budget)
        if (!fit) break
        plan.push(fit)
        previous = { ...fit.verified, pgn: fit.write.pgn, recordCount: 1 }
        length += record.length + 4 + encodePagePrefix(fit.verified.details!.header).length
      }
      if (plan.length === count) {
        if (!best || length < best.length) best = { plan, length }
        break
      }
    }
  }
  if (best) return best.plan
  throw new DatabaseError('CAPACITY_EXCEEDED', 'Record exceeds the page or statement work budget')
}
