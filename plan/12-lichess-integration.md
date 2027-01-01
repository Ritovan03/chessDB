# 12 · Lichess integration

Evaluate opt-in immutable page publication and read-only remote recovery using an explicitly selected account and synthetic data. Treat remote feasibility as a research result.

[Roadmap](README.md) · Requires [11](11-frontend-and-move-visualization.md) · [PDF](../LichessDB_Research_and_Architecture.pdf) §§ 3, 7, 14–16, 19

**Work areas** `src/storage/lichess/`, `src/storage/discovery/`, `tests/integration/lichess/`, `docs/lichess/`

## Proposed contract

```ts
type RemoteOutcome =
  | { state: 'verified', game: GameReference }
  | { state: 'uncertain', reason: string }
  | { state: 'rejected', status: number }
```

```mermaid
flowchart LR
    LocalPages --> Snapshot --> Import --> Export --> Compare --> Discovery
```

## Implementation sequence

- [ ] Check current API schemas, authentication, visibility and acceptable use against the linked specifications. Document the experiment and its stop conditions in `docs/lichess/`.
- [ ] Implement an explicit CLI publish action over a consistent local snapshot. Show all affected pages and previous records included in their public PGNs. Publish in page order. Local SQL stays durable when offline. A remote-only session supports reads and restore to a fresh local directory.
- [ ] Compare the authenticated remote scan against the intended pages first. Skip identical copies. Publish an extension as a complete new PGN only when the remote history is its exact prefix. Block divergent branches, stale local copies and attempts to extend sealed pages.
- [ ] Use server-side fetch, one authenticated request at a time. Send one URL-encoded PGN to the import endpoint, validate the ID, then export and compare UCI history and decoded bytes.
- [ ] Parse authenticated imported-game export as a PGN stream. Handle partial network chunks and games containing comments. Pass complete games directly to discovery. Fetch individual games only for targeted reads.
- [ ] On HTTP 429 pause the whole queue for at least 60 seconds, honoring longer server delays. Bound retries for reads. Reconcile an ambiguous POST by discovery before any deliberate retry.
- [ ] Test the full adapter against mocks first. Make a live run an explicit opt-in with one synthetic page carrying several records. Check whether the game appears in a fresh account scan. Record any normalization, truncation or visibility issue.
- [ ] Keep the local demo operational when the remote experiment fails. Mark remote writes unavailable if reliable recovery or permitted use cannot be established.

## Worked case

A successful import returns an ID and URL. A lost response can still correspond to a completed import. Match the expected page, ordered UCI prefix through a verified record boundary and all frame bytes against a refreshed authenticated export and report the unresolved outcome if no match can be established.

## Deterministic checks

- Mock 401, 429, service failures, a lost response, duplicates, normalized tags and a truncated stream. Use a fake clock for the queue.
- Pass the same multi-game export with arbitrary byte splits. Verify no unnecessary per-game requests during a complete scan.
- Test out-of-order revisions, a valid shorter prefix, equal-length forks, a longer divergent branch, a stale successor link and normalization that drops only the last record. Require complete remote coverage before marking a snapshot synced.
- Verify credentials stay out of the browser, logs, PGN and fixtures. Record live evidence separately from offline CI.

## Exit criteria

Document a verified round trip including rediscovery, or a reproducible limitation with remote mode disabled. Neither outcome prevents local release.

**References** [storage model](architecture/storage-model.md) · [research questions](tracking/research-questions.md) · [risk register](tracking/risk-register.md)

Next guide → [13-compression-and-chunking](13-compression-and-chunking.md)
