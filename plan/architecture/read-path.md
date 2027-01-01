# From a SELECT to the original moves

[Roadmap](../README.md) · [SELECT walkthrough](../examples/select-end-to-end.md)

```mermaid
flowchart TD
    Scan[Stream PGN games] --> Probe[Decode prefix]
    Probe -->|Recognized| Validate[Check frame CRC and parts]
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

Enumerate all games once. For local storage read each PGN. For authenticated imports parse the returned PGNs directly. Stop decoding unrelated prefixes early. Verify all candidate records before allowing their metadata to determine current state. Group by logical identity and version, resolve schemas, assemble multipart records and resolve the newest valid state. Preserve tombstones and history.

Hold current and historical references in memory. Cache verified bytes by immutable identity and locator, scoped to the selected namespace. An exported game without a permanent ID can use a snapshot-local handle to the scanned bytes.

## Warm query

1. Capture the current snapshot and bind the AST. Example binding maps users to 42 and age to column 2 using zero-based ordinals.
2. For a primary-key equality use the current key map. For an eligible indexed equality use the verified equal-key range. Otherwise scan the table's current live references.
3. Resolve each candidate to its current version. Reject partial or blocked data. Retrieve verified bytes or replay from the associated PGN and revalidate identity.
4. Deserialize using the matching schema. Evaluate the entire typed predicate, then project requested values. Preserve origin separately from displayed values.
5. For a selected cell, request its version and reconstruct move and field spans from the corresponding games.

## Cost and failure behavior

Cold discovery costs at least one pass over the exported collection. A warm scan visits the table's live rows. A sorted equality index takes logarithmic search plus matching candidates and payload fetches. Account export, chess replay and cache hits should be measured separately.

Ordinary reads require a complete current snapshot. Expose stale data only through explicitly marked diagnostics. A vanished locator triggers rediscovery. Unknown SQL columns fail at bind time. An empty result is a successful query with column names and zero rows.
