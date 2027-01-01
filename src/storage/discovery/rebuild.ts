import { DatabaseError, type DatabaseErrorCode } from '../../errors.js'
import { verifyPage, type PageReader, type VerifiedPage } from '../../records/framing/page.js'
import { assemble } from '../../records/chunks/assemble.js'
import type { GameStore, StoredGame } from '../game-store.js'

export interface DiscoveredPage {
  game: StoredGame
  page: VerifiedPage
}

export interface ScanIssue {
  readonly locator?: string
  readonly code: DatabaseErrorCode
  readonly detail: string
}

export interface ScanReport {
  readonly scanned: number
  readonly unrelated: number
  readonly verifiedPages: number
  readonly verifiedRecords: number
  readonly duplicateSnapshots: number
  readonly issues: readonly ScanIssue[]
  readonly complete: boolean
}

export function isPrefix(prefix: readonly string[], moves: readonly string[]): boolean {
  return prefix.length <= moves.length && prefix.every((move, index) => move === moves[index])
}

function issue(cause: unknown, game?: StoredGame): ScanIssue {
  return {
    ...(game?.reference && { locator: game.reference.id }),
    code: cause instanceof DatabaseError ? cause.code : 'STORAGE_UNAVAILABLE',
    detail: cause instanceof Error ? cause.message : String(cause),
  }
}

function conflict(entry: DiscoveredPage, detail: string): never {
  const { tableId, stream, page } = entry.page.key
  throw new DatabaseError('INVALID_DATA', stream + ' table ' + tableId + ' page ' + page + ': ' + detail)
}

function canonicalChain(entries: DiscoveredPage[]): { chain: DiscoveredPage[]; duplicates: number } {
  const byNumber = new Map<number, DiscoveredPage>()
  let duplicates = 0
  for (const entry of entries) {
    const number = entry.page.key.page
    const current = byNumber.get(number)
    if (!current) {
      byNumber.set(number, entry)
      continue
    }
    const longer = entry.page.moves.length > current.page.moves.length ? entry : current
    const shorter = longer === entry ? current : entry
    if (!isPrefix(shorter.page.moves, longer.page.moves)) conflict(entry, 'Divergent page snapshots')
    byNumber.set(number, longer)
    duplicates++
  }

  const chain = [...byNumber.values()].sort((a, b) => a.page.key.page - b.page.key.page)
  const rowVersions = new Map<number, number>()
  let indexVersion = 0
  let dropped = false
  let previousCrc = 0
  for (const [index, entry] of chain.entries()) {
    const { page } = entry
    if (page.key.page !== index + 1) conflict(entry, 'Missing predecessor page')
    const details = page.details
    if (!details) continue
    if (details.header.previousCrc !== previousCrc) conflict(entry, 'Predecessor checksum mismatch')
    previousCrc = details.finalCrc
  }
  const parts = chain.flatMap(({ page }) => (page.details?.frames ?? []).map((frame) =>
    ({ ...frame, page: page.key.page })))
  for (const { header, parts: object } of assemble(parts)) {
      const entry = chain[object[0]!.page - 1]!
      if (dropped) conflict(entry, 'Record appears after DROP')
      if (header.kind === 'drop') dropped = true
      if (header.kind === 'index' && header.version !== ++indexVersion) {
        conflict(entry, 'Nonconsecutive index version')
      }
      if (header.kind === 'row' || header.kind === 'delete') {
        if (header.version !== (rowVersions.get(header.rowId) ?? 0) + 1) {
          conflict(entry, 'Nonconsecutive version for row ' + header.rowId)
        }
        rowVersions.set(header.rowId, header.version)
      }
  }
  return { chain, duplicates }
}

export function resolvePages(entries: readonly DiscoveredPage[]): {
  pages: DiscoveredPage[]
  duplicateSnapshots: number
  issues: ScanIssue[]
  complete: boolean
} {
  const streams = new Map<string, DiscoveredPage[]>()
  for (const entry of entries) {
    const { tableId, stream } = entry.page.key
    const name = stream + ':' + tableId
    const group = streams.get(name)
    if (group) group.push(entry)
    else streams.set(name, [entry])
  }
  const pages: DiscoveredPage[] = []
  const issues: ScanIssue[] = []
  const derivedIssues: ScanIssue[] = []
  let duplicateSnapshots = 0
  let complete = true
  for (const group of streams.values()) {
    try {
      const { chain, duplicates } = canonicalChain(group)
      pages.push(...chain)
      duplicateSnapshots += duplicates
    } catch (cause) {
      if (group[0]?.page.key.stream === 'index' && cause instanceof DatabaseError) {
        derivedIssues.push(issue(cause))
      } else {
        issues.push(issue(cause))
        complete = false
      }
    }
  }
  pages.sort((a, b) => a.page.key.tableId - b.page.key.tableId ||
    (a.page.key.stream === b.page.key.stream ? a.page.key.page - b.page.key.page : a.page.key.stream === 'data' ? -1 : 1))
  return { pages, duplicateSnapshots, issues: [...issues, ...derivedIssues], complete }
}

export async function scanDatabase(store: GameStore, reader: PageReader): Promise<{
  pages: DiscoveredPage[]
  report: ScanReport
}> {
  const entries: DiscoveredPage[] = []
  const issues: ScanIssue[] = []
  let scanned = 0
  let unrelated = 0
  try {
    for await (const game of store.scan()) {
      scanned++
      try {
        const prefix = reader.probe(game.pgn)
        if (prefix === 'unrelated') { unrelated++; continue }
        if (prefix === 'unsupported') {
          throw new DatabaseError('UNSUPPORTED_PROTOCOL', 'Game requires an unsupported storage protocol')
        }
        entries.push({ game, page: verifyPage(reader, game.pgn) })
      } catch (cause) {
        issues.push(issue(cause, game))
      }
    }
  } catch (cause) {
    issues.push(issue(cause))
  }
  const resolved = resolvePages(entries)
  return {
    pages: resolved.pages,
    report: {
      scanned, unrelated, verifiedPages: resolved.pages.length,
      verifiedRecords: resolved.pages.reduce((total, { page }) => total + page.records.length, 0),
      duplicateSnapshots: resolved.duplicateSnapshots,
      complete: issues.length === 0 && resolved.complete,
      issues: [...issues, ...resolved.issues],
    },
  }
}
