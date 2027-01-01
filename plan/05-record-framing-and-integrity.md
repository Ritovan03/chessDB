# 05 · Record framing and integrity

Give the decoder a boundary rule for each record and a way to distinguish database games from ordinary chess. A valid prefix permits routing. Only a fully verified frame can change state.

[Roadmap](README.md) · Requires [02](02-binary-serialization.md), [04](04-game-safety-and-pgn.md) · [PDF](../LichessDB_Research_and_Architecture.pdf) §§ 2, 6–7, 10, 16–17

**Work areas** `src/records/framing/`, `src/codec/pgn/`, `tests/unit/records/`, `tests/fixtures/records/`

## Proposed contract

```ts
type PageHeader = { tableId: number, page: number, previousCrc: number, stream: 'data' | 'index' }
type FrameKind = 'catalog' | 'row' | 'delete' | 'drop' | 'index'
interface FrameHeader {
  kind: FrameKind
  flags: number
  schemaVersion: number
  rowId: number
  version: number
  chunk: number
  count: number
  payloadLength: number
  originalLength?: number
  wholeCrc?: number
}
type Probe = 'unrelated' | 'need-more' | 'unsupported' | 'candidate'
type PageRecord = { header: FrameHeader, payload: Uint8Array, ordinal: number, firstPly: number, lastPly: number }
declare function decodePage(pgn: string): { page: PageHeader, records: PageRecord[], finalCrc: number }
```

```mermaid
flowchart LR
    Prefix --> Header --> Bounds --> Payload --> CRC --> Boundary
    Boundary -->|Next ply| Header
    Boundary -->|End of game| VerifiedPage
```

## Implementation sequence

- [ ] Implement [LDB2](architecture/protocol-v2.md) with a fixed page identity, then one or more frames. The first frame shares its bit cursor with the page prefix. Share one header parser between incremental probes and full decoding.
- [ ] Buffer just the complete bytes produced by replay, retaining partial bits between moves. Once the header is available, calculate that frame's exact end including its four checksum bytes. Discard only checked padding, reset the bit cursor and resume on the next ply.
- [ ] Dispatch recognized LDB1, LDB2 and LDI2 prefixes. Skip unrelated games. Separate unsupported versions from malformed recognized games. Reject illegal choices, partial trailing records, an empty page and nonzero padding.
- [ ] Validate the running CRC over the page prefix and successive bodies before interpreting payloads. Preserve the header's bit ranges for the inspector, including the primary key and metadata.
- [ ] Keep LDB1 type 0 for arbitrary byte previews. Prevent preview games from entering the catalog. Reserve compressed and multipart flags until phase 13.
- [ ] Freeze the packed and standalone PGNs as independent fixture inputs. Require an explicit compatibility decision before updating them.

## Worked case

The [sample page](examples/table-pages.md) has four valid endings at plies 87, 134, 182 and 239. After ply 87, two zero padding bits close the catalog. Ply 88 begins a new frame on the same board. A game ending immediately after that ply has a truncated row.

## Deterministic checks

- Verify the CRC32 check value for ASCII `123456789` is `cbf43926`. Flip one bit in a valid payload and expect an integrity error.
- Try every truncation of the sample frame, invalid varints, a reserved flag and a future version. Do not allocate using unchecked lengths.
- Exercise boundaries at every padding width, forced moves between records, a corrupt middle record, mismatched predecessor and a completed record followed by garbage.
- Decode the frozen PGNs without tags and compare complete frame bytes. Also verify encode then decode against independent known bytes.

## Exit criteria

Recognized records have an exact length and validated identity. Storage can safely classify mixed game collections.

**References** [LDB2 protocol](architecture/protocol-v2.md) · [hello world roundtrip](examples/hello-world-roundtrip.md) · [insert end to end](examples/insert-end-to-end.md)

Next guide → [06-local-storage-and-discovery](06-local-storage-and-discovery.md)
