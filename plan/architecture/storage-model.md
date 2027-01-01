# Persistence, discovery and recovery

[Roadmap](../README.md) · [Rebuild example](../examples/database-reconstruction.md)

## Durable boundary

One namespace is one selected local games directory or one authenticated imported-game collection. Keep adapter instances and caches isolated. Each game is a single self-describing frame. Schemas, row contents, versions, drops, tombstones and index snapshots can be recovered from mainline moves.

| State | Source | Rebuild rule |
|---|---|---|
| Game | `data/demo/games/<opaque-id>.pgn` or imported game | Read only final local names or complete exported PGNs |
| Physical reference | Adapter result | Refresh on discovery, preserve snapshot-local bytes for missing IDs |
| Catalog | Catalog and drop frames | Bind names after resolving all table events |
| History | Complete row and tombstone versions | Group by table, key and version |
| Current map | History | Highest unambiguous version per key, including delete markers |
| Index | Verified index snapshot or regenerated from rows | Ignore incomplete coverage |
| Trace | Frame bytes and replay history | Recompute when requested |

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

Ordinary SQL requires Ready. Status and recovery diagnostics remain available in other states. Preserve the previous snapshot during a rebuild. Publish all recovered maps together. Serialize rebuilds with writes.

## Resolution rules

- An unrelated prefix or preview contributes no database object. Unsupported recognized records require migration or operator review. A corrupt frame cannot establish a trusted identity. Block publication if authoritative state may be affected.
- Assemble by namespace, kind, table, schema, row and version. Repeated identical frames count once. Conflicting parts, two different values at one version or a row and delete at the same version require reconciliation.
- Resolve catalog events before applying row values. A drop ends that table ID's visible lifetime. Reusing its name requires a new ID. Unknown schemas and missing required parts are recovery issues.
- Resolve row and delete together. A newer tombstone hides every prior value. An incomplete newer version cannot expose an older row as current. Retain historical rows for inspection.
- Only a known, validated derived index may be discarded as stale without compromising row state. Rebuild it using live rows. An unreadable frame's claimed kind alone is insufficient to classify it as disposable.

## Lichess adapter

| Operation | Request | Use |
|---|---|---|
| Append | `POST /api/import` with one form field `pgn` | Validate returned ID and URL |
| Targeted read | `GET /game/export/{gameId}` | Verify an import or fetch a known game |
| Discover | `GET /api/games/export/imports` | Stream authenticated PGNs into the shared scanner |

Confirm the current contract before live tests. Imported games are publicly accessible. Keep requests sequential, wait at least one minute after a 429 and retain synthetic inputs only. See the [import schema](https://raw.githubusercontent.com/lichess-org/api/master/doc/specs/tags/games/api-import.yaml), [export schema](https://raw.githubusercontent.com/lichess-org/api/master/doc/specs/tags/games/api-games-export-imports.yaml), [API guidance](https://lichess.org/page/api-tips) and [visibility notice](https://lichess.org/paste).

Recovery assumes a complete collection. If the last game for a key disappears without a trace, a cold scan alone cannot prove it ever existed. Keep a complete PGN export for demonstrations. An index or cache cannot guarantee recovery of lost authoritative bytes.
