# From SQL to stored games

[Roadmap](../README.md) · [INSERT example](../examples/insert-end-to-end.md)

```mermaid
sequenceDiagram
    participant U as CLI or UI
    participant E as SQL engine
    participant C as Catalog
    participant R as Record codec
    participant S as Game store
    U->>E: INSERT statement
    E->>C: Bind schema and check current key
    C-->>E: Table ID, schema, version
    E->>R: Serialize typed row and frame
    R->>R: Encode, parse and compare bytes
    R-->>E: Verified PGN parts
    E->>S: Append in ordinal order
    S-->>E: Physical locators
    E->>S: Confirm stored representation
    E->>C: Publish complete version
    E-->>U: Affected rows and logical source
```

## Mutation algorithm

1. Parse one supported statement. Resolve schema and validate literal types before touching storage.
2. Enter the single-writer queue. Rebind to the latest snapshot and recheck key constraints. Allocate table IDs or successor versions here.
3. Generate the relevant catalog, full row or tombstone payload. Record field offsets before framing. Choose raw storage by default.
4. Plan all parts, checksum, encode as legal moves and emit PGN. Replay each game with a fresh parser. Reassemble and compare original bytes before the first append.
5. Append and confirm storage. Verify an exported remote game against its expected record. Classify a timeout after submission as an unknown outcome.
6. Publish the new immutable snapshot once all parts verify. Invalidate dependent indexes before the new snapshot can serve queries. Rebuild derived entries separately.
7. Return affected count and logical source. Fetch large traces on demand.

## Failure boundaries

| Failure point | Observable result | Recovery |
|---|---|---|
| Binding, capacity or self-check | No games appended | Correct the input or adjust the encoding plan |
| Before local rename | Temporary file only | Ignore during discovery |
| Partway through multipart write | Uncommitted parts | Block affected state and reconcile missing ordinals |
| Unknown import result | Pending outcome | Search the authenticated scan for the exact intended frame |
| After durable append, before response | Possibly committed mutation | Rebuild and compare identity, version and bytes |
| Index append fails | Valid row, stale index | Serve a scan and flag index repair |

A retry must account for already published parts. Never allocate the next version merely because an HTTP response was lost. A crash can remove the in-memory intent. When a caller cannot determine whether a statement succeeded, show current history and require reconciliation before repeating it.
