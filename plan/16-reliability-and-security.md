# 16 · Reliability and security

Exercise trust boundaries across the entire prototype and verify that failures produce recoverable, understandable states.

[Roadmap](README.md) · Requires [12](12-lichess-integration.md), [15](15-testing-and-benchmarks.md) · [PDF](../LichessDB_Research_and_Architecture.pdf) §§ 6–7, 9, 14–15

**Work areas** `src/storage/`, `src/records/`, `src/catalog/rebuild/`, `tests/integration/`, `tests/e2e/`

## Proposed contract

```ts
type Health = 'ready' | 'rebuilding' | 'stale' | 'blocked'
interface RecoveryStatus { health: Health, issues: ScanIssue[], writable: boolean }
```

```mermaid
flowchart LR
    InjectFault --> Detect --> Isolate --> Rebuild --> Compare
```

## Implementation sequence

- [ ] Inventory browser inputs, SQL text, imported PGNs, file references, credentials and compressed payloads. Apply bounds at the first parser and validate typed data again before use.
- [ ] Reject path traversal, nonlocal origins and untrusted setup positions. Render imported text as text. Exclude credentials and row data from diagnostic logs.
- [ ] Exercise disk failures, partial appends, unavailable remote storage, lost responses and incompatible versions. Reconcile against stored games before re-enabling writes.
- [ ] Check that caches are disposable. Restore a local copy from PGN alone. Explain that CRC detects damage but cannot establish authorship. Treat import collections as trusted for provenance.
- [ ] Document the limits of public storage, logical deletes and complete game loss. Ensure a failed rebuild is visible and blocks unsafe mutations.

## Worked case

A later record on the same page has a broken checksum while an older version is intact. Rebuilding must report the damaged candidate. Retain any last verified snapshot as visibly stale, block new writes and require recovery before claiming current results.

## Deterministic checks

- Inject each high-priority fault in the risk register and verify the advertised error and state transition.
- Inject a shortened page, missing predecessor, valid divergent fork, uncertain atomic replacement and missing last page. Document which losses require an independent checkpoint to detect.
- Check the original snapshot after a failed rebuild and compare recovered records after restoring complete PGNs.
- Run request-size, decompression, search-budget and frontend escaping cases offline.

## Exit criteria

Every critical risk has a tested response or a documented limitation that restricts release scope. The demo can be reproduced without private data.

**References** [risk register](tracking/risk-register.md) · [storage model](architecture/storage-model.md)

Next guide → [17-release-and-demo](17-release-and-demo.md)
