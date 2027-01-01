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
    E->>S: Read active table page and revision
    E->>R: Resume history and encode new record
    R->>R: Encode, parse and compare bytes
    R-->>E: Verified extension or linked new pages
    E->>S: Commit against expected prior revision
    S-->>E: Physical locators
    E->>S: Confirm stored representation
    E->>C: Publish complete version
    E-->>U: Affected rows and logical source
```

## Mutation algorithm

1. Parse one supported statement. Resolve schema and validate literal types before touching storage.
2. Enter the single-writer queue. Rebind to the latest snapshot and recheck key constraints. Allocate table IDs or successor versions here.
3. Generate the relevant catalog, full row or tombstone payload. Record field offsets before framing. Choose raw storage by default.
4. Load the current page for that table under the queue. Replay the complete mainline, including forced plies. Keep the exact moves, side to move, castling rights, en passant and repetition counts. An empty table starts with the catalog on page 1.
5. Try the new record as a suffix. Keep all committed choices and padding. Backtrack only within the proposed suffix. Emit the resulting complete PGN with one final `*` and matching tags. A PGN result token is outside the encoded moves.
6. If the suffix cannot fit, discard the trial and try the complete record on page N+1 with a fresh board and predecessor CRC. If that fails, use [multipart planning](../13-compression-and-chunking.md) when available. Never split merely because the tail is nearly full.
7. Parse each candidate from the standard start, compare every earlier UCI move and record boundary, verify checksums, reassemble new parts and compare the intended bytes. Recheck the expected active revision. Commit according to [local persistence](storage-model.md).
8. Publish the new read snapshot and invalidate stale index coverage as one step. Return the logical version and its exact page spans. Request remote publication separately.

```text
planWrite(table, event):
  current = latestVerifiedPage(table)
  if current exists and extend(current, event) succeeds: return replacement
  if encodeFresh(successorOf(current), event) succeeds: return newPage
  if splitting enabled: return preflightPartsOrFail(event)
  return CAPACITY_EXCEEDED
```

A new page records its predecessor's final checksum. Creating a successor seals the older page. Never fill gaps in an earlier page. Switching from Students to Courses and back resumes the correct independent history.

## Failure boundaries

| Failure point | Observable result | Recovery |
|---|---|---|
| Binding, capacity or self-check | Original page bytes intact | Correct the input or adjust the encoding plan |
| Before local rename | Temporary file only | Ignore during discovery |
| Local crash during batch staging | Unpublished staging directory | Ignore staging names and recover the prior chain |
| Partway through remote batch | Incomplete parts | Block remote recovery and reconcile missing pages |
| Unknown import result | Pending outcome | Search the authenticated scan for the exact intended page prefix |
| After durable append, before response | Possibly committed mutation | Rebuild and compare identity, version and bytes |
| Index append fails | Valid row, stale index | Serve a scan and flag index repair |

A retry must compare existing pages and ordinals with the intended write. Never allocate the next version merely because an HTTP response was lost. A crash can remove the in-memory intent. When a caller cannot determine whether a statement succeeded, show current history and require reconciliation before repeating it.
