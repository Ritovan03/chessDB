# 13 · Compression and chunking

Handle records exceeding one safe game, while keeping exact provenance available for uncompressed data.

[Roadmap](README.md) · Requires [11](11-frontend-and-move-visualization.md) · [PDF](../LichessDB_Research_and_Architecture.pdf) §§ 6, 10–11, 18

**Work areas** `src/records/compression/`, `src/records/chunks/`, `tests/unit/records/`, `benchmarks/capacity/`

## Proposed contract

```ts
type Part = { chunk: number, count: number, bytes: Uint8Array }
interface Assembly { source: RowRef, parts: Part[], complete: boolean }
type Provenance = 'field' | 'compressed-block'
```

```mermaid
flowchart LR
    Serialize --> CompressOptionally --> Split --> Preflight --> Append --> Reassemble
```

## Implementation sequence

- [ ] Default to raw bytes. When enabled, try zlib once on the entire payload and compare the sum of framed byte lengths for feasible plans, including overhead. Prefer raw on ties.
- [ ] Try one game first. On capacity failure recompute all frames using successively smaller deterministic segments. Count and ordinal affect the encoded move path, so preflight every final part.
- [ ] Include the whole-record checksum and size from the protocol in every multipart frame. Require a common identity, flags, count and integrity values. Bound work before allocating.
- [ ] Verify the entire reassembled payload before the first append. Serialize publication. Keep partial writes out of ordinary reads and reconcile already stored parts on retry.
- [ ] Join parts in ordinal order, enforce output limits, decompress when flagged and verify the whole-record checksum. For raw data translate logical spans across chunk boundaries. For compressed data display one block.

## Worked case

A row split across three games arrives as parts 2, 0, 1. Before part 1 arrives it is incomplete. After validation it produces the same typed fields as the original row. A duplicate identical part 0 is harmless.

## Deterministic checks

- Test missing, conflicting, reordered, duplicated and corrupted parts. Exercise a crash after each append.
- Use incompressible and repetitive inputs. Verify output caps, truncated zlib input and strict validation of original size.
- Compare the uncompressed field highlight across games with the original byte range. Confirm the compressed trace advertises only block-level precision.

## Exit criteria

Either the complete large record decodes exactly or an explicit capacity or integrity failure is reported. Index work can reuse multipart storage.

**References** [protocol v1](architecture/protocol-v1.md) · [multi game record](examples/multi-game-record.md) · [ui interactions](architecture/ui-interactions.md)

Next guide → [14-indexing-and-query-optimization](14-indexing-and-query-optimization.md)
