# 02 · Binary serialization

Make row bytes stable across platforms and preserve an exact mapping from field values to byte ranges. The schema supplies column order.

[Roadmap](README.md) · Requires [01](01-system-architecture.md) · [PDF](../LichessDB_Research_and_Architecture.pdf) §§ 2, 6, 12, 17

**Work areas** `src/records/serialization/` and `tests/unit/records/`

## Proposed contract

```ts
type Value = number | string | boolean
interface FieldSpan { column: string; startBit: number; endBit: number }
interface RowBytes { rowId: number; payload: Uint8Array; fields: FieldSpan[] }
declare function serialize(schema: TableSchema, row: Record<string, Value>): RowBytes
```

```mermaid
flowchart LR
    Values --> Validate --> Serialize --> Bytes --> Deserialize --> ValuesAgain
```

## Implementation sequence

- [x] Implement checked byte cursors and canonical unsigned LEB128 for lengths and IDs. Reject overflow, truncated reads and overlong forms.
- [x] Require one nonnegative INT primary key. Return it for the frame. Encode remaining fields in schema order using the protocol table.
- [x] Use UTF-8 byte counts, signed big-endian int32 and strict boolean codes. Reject unpaired surrogates and invalid UTF-8. Preserve text exactly, including a leading BOM.
- [x] Capture value spans during both writing and reading. Track length prefixes separately. Use half-open bit offsets relative to the payload.
- [x] Reject missing and extra fields, duplicate schema names and trailing bytes. Return errors with column and offset when available.

## Worked case

With `id=1`, `name='Ritovan'` and `age=21`, payload hex is `075269746f76616e00000015`. The name occupies payload bits [8,64) and age [64,96). The primary key lives in the frame.

## Deterministic checks

- Use fixed vectors for empty text, embedded zeros, emoji, both boolean codes and the signed INT endpoints.
- Assert the same bytes for different object property orders. Test invalid lengths and integers beyond range.
- Run seeded round trips with fast-check and preserve failing seeds.

## Exit criteria

Serialization and decoding yield identical values and spans. The row vector occupies exactly 12 payload bytes. Framing can now attach record-relative offsets. Keep page and record ordinal alongside them so offsets never overlap an adjacent record.

**References** [Typed row payloads](../docs/protocol/row-payload.md) · [LDB2 protocol](architecture/protocol-v2.md) · [insert end to end](examples/insert-end-to-end.md)

Next guide → [03-bitstream-and-move-codec](03-bitstream-and-move-codec.md)
