# 05 · Record framing and integrity

Give the decoder a stopping rule and a way to distinguish database games from ordinary chess. A valid prefix permits routing. Only a fully verified frame can change state.

[Roadmap](README.md) · Requires [02](02-binary-serialization.md), [04](04-game-safety-and-pgn.md) · [PDF](../LichessDB_Research_and_Architecture.pdf) §§ 2, 6–7, 10, 16–17

**Work areas** `src/records/framing/`, `src/codec/pgn/`, `tests/unit/records/`, `tests/fixtures/records/`

## Proposed contract

```ts
type FrameKind = 'preview' | 'catalog' | 'row' | 'delete' | 'drop' | 'index'
interface FrameHeader {
  kind: FrameKind
  flags: number
  tableId: number
  schemaVersion: number
  rowId: number
  version: number
  chunk: number
  count: number
  payloadLength: number
}
type Probe = 'unrelated' | 'need-more' | 'unsupported' | 'candidate'
declare function parseFrame(bytes: Uint8Array): { header: FrameHeader, payload: Uint8Array }
```

```mermaid
flowchart LR
    Prefix --> Header --> Bounds --> Payload --> CRC --> Classify
```

## Implementation sequence

- [ ] Implement the byte layout and type constraints in the protocol reference. Share one header parser between incremental probes and full decoding.
- [ ] Buffer just the complete bytes produced by replay, retaining partial bits between moves. Once the header is available, calculate the exact end including the four checksum bytes.
- [ ] On a magic mismatch skip the game. Separate unsupported versions from malformed recognized games. Reject illegal choices, unexpected extra plies, truncated bodies and nonzero padding.
- [ ] Validate CRC before interpreting payload bytes. Preserve the header's bit ranges for the inspector, including the primary key and metadata.
- [ ] Use type 0 for arbitrary byte previews. Prevent preview games from entering the catalog. Reserve compressed and multipart flags until phase 13.
- [ ] Freeze the three example frames and PGNs as independent fixture inputs. Require an explicit compatibility decision before updating them.

## Worked case

The sample row begins with a 14-byte header. Its 12-byte payload ends at bit 208 and its CRC ends at bit 240. Ply 60 uses one extra zero bit. An extra move must fail even when it carries zero bits.

## Deterministic checks

- Verify the CRC32 check value for ASCII `123456789` is `cbf43926`. Flip one bit in a valid payload and expect an integrity error.
- Try every truncation of the sample frame, invalid varints, a reserved flag and a future version. Do not allocate using unchecked lengths.
- Decode the frozen PGNs without tags and compare complete frame bytes. Also verify encode then decode against independent known bytes.

## Exit criteria

Recognized records have an exact length and validated identity. Storage can safely classify mixed game collections.

**References** [protocol v1](architecture/protocol-v1.md) · [hello world roundtrip](examples/hello-world-roundtrip.md) · [insert end to end](examples/insert-end-to-end.md)

Next guide → [06-local-storage-and-discovery](06-local-storage-and-discovery.md)
