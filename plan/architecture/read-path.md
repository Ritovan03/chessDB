# From a SELECT to the original moves

[Roadmap](../README.md) · [SELECT walkthrough](../examples/select-end-to-end.md)

```mermaid
flowchart TD
    Scan[Stream PGN games] --> Probe[Decode prefix]
    Probe -->|Recognized| Validate[Replay all records and verify page links]
    Probe -->|Other| Skip[Skip]
    Validate --> Catalog[Resolve catalog events]
    Catalog --> Rows[Resolve current versions]
    Rows --> Snapshot[Publish complete snapshot]
    SQL[SELECT] --> Bind[Bind columns and predicate]
    Snapshot --> Bind
    Bind --> Candidates[Choose scan or verified lookup]
    Candidates --> Decode[Read current typed rows]
    Decode --> Filter[Evaluate predicate]
    Filter --> Project[Project values and source]
    Project --> Trace[Replay selected version on demand]
```

## Cold start

Enumerate all games once. For local storage read each PGN. For authenticated imports parse the returned PGNs directly. Stop decoding unrelated prefixes early. Replay each recognized game once, consuming every record in order. Verify checksums, resolve compatible snapshots and sort pages by stream, table and page number. Validate predecessor links before applying events. Assemble ordered parts, bind the schema and resolve current versions. Preserve tombstones and history.

Hold current and historical references in memory. Build a map from `(tableId, rowId, version)` to ordered [page spans](api-contracts.md). Each span includes page number, record ordinal, start and end ply, part and page revision. Cache verified bytes by namespace, page and revision. A path can point to a longer PGN after a write. An exported game without a permanent ID can use a snapshot-local handle to the scanned bytes.

## Locating a row in a shared game

For the [table 42 fixture](../examples/table-pages.md), key 2 version 1 occupies page 1, record 3, plies 135–182. Key 1 version 1 occupies the same page at plies 88–134. Decode one page for all matching rows and discard metadata and other records from the projection. For a cold trace, replay from ply 1 through the requested span. A cached checkpoint must include full chess history, bit boundary and running CRC. A standalone FEN cannot prove the repetition rule.

A new valid suffix keeps historical coordinates stable. Invalidate whole-page caches by revision. When a requested version has moved to a newer copy, resolve it by logical identity and verify the preserved prefix. Reject stale or divergent references.

## Warm query

1. Capture the current snapshot and bind the AST. Example binding maps users to 42 and age to column 2 using zero-based ordinals.
2. For a primary-key equality use the current key map. For an eligible indexed equality use the verified equal-key range. Otherwise scan the table's current live references.
3. Resolve each candidate to its current version. Reject partial or blocked data. Retrieve verified bytes or replay from the associated PGN and revalidate identity.
4. Deserialize using the matching schema. Evaluate the entire typed predicate, then project requested values. Preserve origin separately from displayed values.
5. For a selected cell, request its version and reconstruct move and field spans from the corresponding games.

## Cost and failure behavior

Cold discovery costs at least one pass over the exported collection. A warm scan visits the table's live rows. A sorted equality index takes logarithmic search plus matching candidates and payload fetches. Account export, chess replay and cache hits should be measured separately.

Ordinary reads require a complete current snapshot. Expose stale data only through explicitly marked diagnostics. A vanished locator triggers rediscovery. Unknown SQL columns fail at bind time. An empty result is a successful query with column names and zero rows.
