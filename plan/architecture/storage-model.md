# Persistence, discovery and recovery

[Roadmap](../README.md) · [Rebuild example](../examples/database-reconstruction.md)

## Durable boundary

One namespace is one selected local games directory or one authenticated imported-game collection. Keep adapter instances and caches isolated. One PGN is a page containing one or more [LDB2 records](protocol-v2.md). Table data and optional index pages form independent streams. Schemas, row contents, versions, drops, tombstones and index snapshots can be recovered from mainline moves.

| State | Source | Rebuild rule |
|---|---|---|
| Game | `data/demo/games/<opaque-id>.pgn` or imported game | Read only final local names or complete exported PGNs |
| Physical reference | Adapter result | Refresh on discovery, preserve snapshot-local bytes for missing IDs |
| Catalog | Catalog and drop frames | Bind names after resolving all table events |
| Record map | Validated mainline boundaries | Keep a list of page and ply spans per logical version |
| History | Complete row and tombstone versions | Group by table, key and version |
| Current map | History | Highest unambiguous version per key, including delete markers |
| Index | Verified index snapshot or regenerated from rows | Ignore incomplete coverage |
| Trace | Frame bytes and replay history | Recompute when requested |

## Active and sealed pages

The largest verified page number in each active table chain is the writable tail. A successor seals the preceding game. A table drop closes its tail. Recompute these states after each complete scan. Independent tables have independent boards and numbering. The storage layer holds one writer lock per local namespace, plus a queue for changes and rebuilds.

For a single-page operation, compare the expected prior full UCI history under the lock. Reject mismatches and rescan. Use an exclusive temporary file beside the destination, write the full self-verified PGN, flush and close it, then atomically replace the active file or create a new file for rollover. Sync directory metadata where supported. Never truncate a live file in place. If replacement cannot complete safely, preserve the old file and return a storage error. Readers of older snapshots retain immutable verified bytes.

For an oversized record use fresh consecutive pages for the parts. Stage all candidate PGNs outside the live scan. Flush and publish the entire batch as one new uniquely named directory by a same-filesystem rename. The scanner accepts complete batch directories and final standalone PGNs, ignoring staging names. Subsequent writes may extend the final batch page using normal atomic file replacement. Recovery uses the encoded chain, independent of directory layout. Imported or copied incomplete batches must fail validation.

## Discovery and page conflicts

1. Verify move legality and every record boundary before admitting a page. Group by namespace, stream, table and page number. Never mix multiple accounts or local directories in one automatic scan.
2. Collapse identical UCI mainlines. If all validated variants are exact prefixes ending at record boundaries on one unbranched line, select the longest. This handles repeated and out-of-order snapshot imports. Two divergent histories are a conflict even when one is longer. Never choose by upload time or game ID.
3. Require page 1 with zero predecessor, then continuous page numbers and matching predecessor CRCs. Reject cycles, gaps, mismatched links and an extension to a sealed page that breaks its successor. Never select a shorter candidate to hide corruption.
4. Walk each canonical chain in move order. Require the catalog first, no events after DROP, consecutive versions and contiguous part ordinals. Collapse duplicate physical pages before applying records. Reject a second logical operation at an already used version inside the chain.
5. Compute the active tail and row map only after validation. Keep unrelated games out of the database. If the newest page was externally truncated exactly at an older valid boundary, only a successor or independent checkpoint can reveal the loss.

## State transitions

```mermaid
flowchart LR
    Open --> Rebuilding
    Rebuilding -->|Complete| Ready
    Rebuilding -->|No prior snapshot and failure| Blocked
    Rebuilding -->|Failure with prior snapshot| Stale
    Ready -->|Refresh| Rebuilding
    Ready -->|Uncertain append| Blocked
    Stale --> Rebuilding
    Blocked --> Rebuilding
```

Ordinary SQL requires Ready. A remote-only view accepts reads. Restore the verified collection into a fresh local namespace before editing. Status and recovery diagnostics remain available in other states. Preserve the previous snapshot during a rebuild. Publish all recovered maps together. Serialize rebuilds with writes.

## Resolution rules

- An unrelated prefix or preview contributes no database object. Unsupported recognized records require migration or operator review. A corrupt frame cannot establish a trusted identity. Block publication if authoritative state may be affected.
- Assemble by namespace, kind, table, schema, row and version. Identical copies of the same page count once. Conflicting parts, two different values at one version or a row and delete at the same version require reconciliation.
- Resolve catalog events before applying row values. A drop ends that table ID's visible lifetime. Reusing its name requires a new ID. Unknown schemas and missing required parts are recovery issues.
- Resolve row and delete together. A newer tombstone hides every prior value. An incomplete newer version cannot expose an older row as current. Retain historical rows for inspection.
- Apply chain checks separately to the data and index streams. A gap or fork among verified LDI2 pages disables that index and forces a data scan. Only a known, validated derived index may be discarded as stale without compromising row state. Rebuild it using live rows. An unreadable frame's claimed kind alone is insufficient to classify it as disposable.

## Lichess adapter

| Operation | Request | Use |
|---|---|---|
| Publish page snapshot | `POST /api/import` with one form field `pgn` | Validate returned ID and URL |
| Targeted read | `GET /game/export/{gameId}` | Verify an import or fetch a known game |
| Discover | `GET /api/games/export/imports` | Stream authenticated PGNs into the shared scanner |

Local commits and explicit remote publication are separate operations. Export one verified snapshot per changed page in chain order. Earlier imported revisions may remain visible. Verify the full ordered UCI list and all records after each import. Record the last verified remote revision separately. Show local-only or pending changes until remote verification. Reconcile uncertain imports by comparing the expected prefix with discovered complete snapshots. No in-place remote edit is assumed.

Confirm the current contract before live tests. Imported games are publicly accessible. Keep requests sequential, wait at least one minute after a 429 and retain synthetic inputs only. See the [import schema](https://raw.githubusercontent.com/lichess-org/api/master/doc/specs/tags/games/api-import.yaml), [export schema](https://raw.githubusercontent.com/lichess-org/api/master/doc/specs/tags/games/api-games-export-imports.yaml), [API guidance](https://lichess.org/page/api-tips) and [visibility notice](https://lichess.org/paste).

Recovery assumes a complete collection. If the last game for a key disappears without a trace, a cold scan alone cannot prove it ever existed. Keep a complete PGN export for demonstrations. An index or cache cannot guarantee recovery of lost authoritative bytes.
