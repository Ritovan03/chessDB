# Typed row payloads

The LDB2 row body stores the nonnegative INT32 primary key as the frame's row ID. The payload holds each remaining value in schema order. A key-only row has an empty payload.

| Value | Encoding |
| --- | --- |
| INT | Signed 32-bit integer in big-endian byte order |
| TEXT | Canonical unsigned LEB128 byte count followed by UTF-8 |
| BOOLEAN | One byte, `00` for false or `01` for true |

Unsigned LEB128 uses up to five bytes and accepts values from 0 to 4,294,967,295. A valid encoding uses the fewest possible bytes. For example, `ac 02` encodes 300. TEXT is limited to 64 KiB per value and the payload to 1 MiB. The codec rejects invalid UTF-8 and unpaired UTF-16 surrogates. It preserves embedded zeros, leading U+FEFF and combining characters. Signed zero encodes as integer zero.

`serialize(schema, row)` returns the row ID, payload, value spans and TEXT length-prefix spans. `deserialize(schema, rowId, payload)` returns the reconstructed row and the same spans. Each span uses half-open bit offsets from the start of the payload. Empty text has a zero-width value span. The primary key has no payload span.

The `users` row `{id: 1, name: 'Ritovan', age: 21}` has this 12-byte payload.

```text
07 52 69 74 6f 76 61 6e 00 00 00 15
```

| Item | Payload bit range |
| --- | --- |
| `name` byte count | [0, 8) |
| `name` value | [8, 64) |
| `age` value | [64, 96) |

The serializer requires one own property per schema column and rejects unexpected properties and duplicate schema names. Callers that bind named assignments must reject repeated names before constructing the row object, since a JavaScript object holds one property per name. The decoder must consume the full payload. A `SerializationError` reports the column and zero-based byte offset when applicable. Schema, extra-field and row-ID errors use a `null` byte offset because they have no payload location. Invalid UTF-8 reports the start of the TEXT value.

The [record protocol](../../plan/architecture/protocol-v2.md) defines where the row ID and payload sit in a frame.
