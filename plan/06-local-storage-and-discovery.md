# 06 · Local storage and discovery

Use the local PGN collection as the durable database. A rebuild must work on another machine with only the games.

[Roadmap](README.md) · Requires [05](05-record-framing-and-integrity.md) · [PDF](../LichessDB_Research_and_Architecture.pdf) §§ 3–4, 7, 15–16

**Work areas** `src/storage/`, `src/storage/discovery/`, `src/storage/cache/`, `tests/integration/discovery/`, `tests/fixtures/pgn/`

## Proposed contract

```ts
type ScanIssue = { locator?: string, code: string, detail: string }
interface ScanReport {
  scanned: number
  unrelated: number
  verified: number
  issues: ScanIssue[]
  complete: boolean
}
declare function rebuild(store: GameStore): Promise<ScanReport>
```

```mermaid
flowchart LR
    Scan --> Probe --> Validate --> Group --> Snapshot
```

## Implementation sequence

- [ ] Implement LocalPgnStore alongside the existing storage subdirectories. Use one game per opaque filename under `data/demo/games/`. Restrict reads to IDs from the active store.
- [ ] Validate generated PGN before append. Write an exclusive temporary file in the same directory, flush, close and rename to a new unique final name. Ignore unfinished temporary files during scans.
- [ ] Read games in a bounded stream. Decode prefixes, discard unrelated games and previews, then validate all recognized frames. Collect per-game issues and counts.
- [ ] Build a fresh snapshot separately. Publish it only after successful enumeration and resolution. Retain the last valid snapshot with a visible stale status after interrupted scans.
- [ ] Keep the first cache in memory. A cold start always rebuilds from PGN. Hold validated game bytes for scan results without reusable references.
- [ ] Use a single process as writer per directory. Acquire an exclusive writer lock on open and release on orderly shutdown. Require confirmed stale-lock recovery after a crash.

## Worked case

Copy two database games and one unrelated chess game into an empty directory. Rename all three arbitrarily. Scanning should find one catalog and one row, skip the unrelated game and retain their current locators.

## Deterministic checks

- Interrupt a write before rename. Reopen the directory and check that only complete games are visible.
- Shuffle enumeration and clear caches between runs. Compare logical snapshots, excluding physical paths.
- Inject permission failures, a malformed recognized record and an interrupted stream. Verify diagnostics and snapshot retention.

## Exit criteria

Local append, get and scan pass the common store tests. A clean process can recover the complete set of verified frames for the catalog.

**References** [storage model](architecture/storage-model.md) · [database reconstruction](examples/database-reconstruction.md)

Next guide → [07-catalog-and-schema-management](07-catalog-and-schema-management.md)
