# LDB1 · Standalone fixtures and byte previews

[Roadmap](../README.md) · [Serialization](../02-binary-serialization.md) · [Framing](../05-record-framing-and-integrity.md)

For new table writes use [LDB2](protocol-v2.md). LDB1 preserves the original one-record examples and preview decoder. LDB2 reuses the byte, payload and chess conventions below while defining its own header, checksums and stopping rule. The [three worked games](../examples/hello-world-roundtrip.md) exercise the single-frame format. Multipart and compression extensions still require implementation tests. Preserve deployed readers if later formats change.

## Byte conventions

Offsets are zero-based and intervals exclude their end. Write bits from the most significant bit of each octet. Fixed-width integers are big-endian. A `uvar` is canonical unsigned LEB128 in the range 0 through 2³²−1. Read at most five bytes. Reject overflow and non-minimal encodings such as `80 00`. For example 300 becomes `ac 02`. UTF-8 strings use a uvar byte count and exact bytes, without normalization. Reject invalid sequences.

## Frame in transmission order

| Field | Encoding | Rule |
|---|---|---|
| Magic | 4 bytes | ASCII LDB1, hex `4c 44 42 31` |
| Version | u8 | 1 |
| Kind | u8 | Table below |
| Flags | u8 | Bit 0 zlib, bit 1 multipart, reject other bits |
| Table ID | uvar | Positive for stored records |
| Schema version | uvar | 1 for current tables |
| Row ID | uvar | Nonnegative INT primary key for row and delete |
| Version | uvar | Monotonic per logical object, starting at 1 |
| Chunk ordinal | uvar | Zero-based, strictly below count |
| Chunk count | uvar | 1 for an unsplit record |
| Payload length | uvar | Number of bytes in this part, excluding checksums |
| Original length | uvar | Present if either flag is set, uncompressed whole payload length |
| Whole CRC | u32 | Present if either flag is set, CRC32 over original whole payload |
| Payload | bytes | Exact declared length |
| Frame CRC | u32 | CRC32 over every preceding byte of this frame, including optional fields |

CRC32 uses the IEEE convention of Node's `zlib.crc32`, initial argument zero. ASCII `123456789` yields `cbf43926`. CRC covers accidental corruption. A party able to replace a game can also replace its CRC.

## Kinds and identity

| Code | Kind | Header and payload rules |
|---|---|---|
| 0 | Preview | Table, schema, row and version zero. Arbitrary bytes. Exclude from database state. |
| 1 | Catalog | Row 0, version 1. Table name, column count, zero-based primary-key ordinal, then each column name and type code. Counts and ordinal are uvars. |
| 2 | Row | Row ID is the key. Store all other values in declared order. |
| 3 | Delete | Row ID is the deleted key. Empty payload, flags zero. Shares version sequence with row. |
| 4 | Drop | Row 0, version 2 in the catalog sequence. Empty payload, flags zero. |
| 5 | Index | Row 0. A separate snapshot version sequence per table. Name string, indexed column ordinal, entry count, then typed key, row ID and row version per entry. Ordinal, counts and IDs use uvars. |

Catalog and row scopes differ even for key 0. Column codes are 1 for signed INT32, 2 for TEXT and 3 for BOOLEAN (one byte, 00 or 01). The primary key is INT in [0, 2147483647]. Its only stored copy in row games is the row ID. Empty row payloads are valid for key-only schemas. All typed decoders must exhaust their input exactly. Never wrap IDs or versions on overflow.

## Mapping bits to legal moves

Use standard chess from the initial board. Pin chess.js 1.4.0 for v1. Include full history in board simulation and undo. Exclude any move for which the resulting board satisfies `isGameOver()`, including draws. Use uniform filtering even for the final move. Sort the remaining moves by ASCII UCI text with a lowercase promotion suffix. SAN is for PGN and display.

```text
encode(cursor, board):
  if cursor is exhausted: succeed
  if ply or search budget exceeded: fail branch
  choices = eligible(board)
  if choices is empty: fail branch
  k = floor(log2(size(choices)))
  value = peek up to k bits, right-pad with zeroes
  for index = value, value + 2^k, ... below size(choices):
    save cursor and trace, play choice, consume min(k, remaining)
    if encode(cursor, board) succeeds: keep branch and return success
    undo move and restore cursor and trace
  fail branch

decode(mainline):
  for each played move:
    reject if frame already complete
    find its index in eligible(board), reject if absent
    append the low k bits of index, retaining leading zeroes
    play the move and advance the header parser
    once complete, require exact length and zero final padding
  require a complete header and valid checksums
```

Use a stack in the implementation. A position with one choice consumes zero bits and still counts as a ply. Count search attempts globally across backtracking. Phase 03 tests the lowest-index baseline. Phase 04 introduces alternatives under the same decoder rule **from the opening move**. The decoder never needs a later frame flag to interpret earlier moves.

Parsing uses the mainline only. Ignore comments, annotations and side variations. Reject nonstandard starts, variants, illegal mainlines, truncation, trailing plies and padding containing ones. Emit a matching unfinished result `*`. Ignore cosmetic header differences on export. Recognize unrelated games by early magic mismatch. Treat recognized but unsupported data as a recovery issue.

## Size bounds and extensions

Initial local limits are 240 plies per game, 4096 attempted child moves per game, 256 parts per record, 1 MiB uncompressed data and 64 KiB per TEXT value. These are application budgets, independent of Lichess. Most actual games will carry far fewer bytes. Require bounded lengths and safe arithmetic before allocating. Decode no more than the ply budget. Return `CAPACITY_EXCEEDED` on failed planning.

For each candidate representation, start with the whole encoded payload. On capacity failure halve the segment size, rounding down to at least one byte, and split the encoded bytes in order. Rebuild every frame for the new count. Stop after a one-byte attempt or if count would exceed the cap. Preflight all parts before publishing. Prefer raw on equal total framed size. Empty payloads use one raw game.

Multipart requires count greater than one. All parts agree on identity, version, flags, count, original length and whole CRC. Validate each frame, concatenate distinct ordinals, inflate a zlib-wrapped stream once if flagged, and check original length and whole CRC. Reject conflicting parts, missing ordinals, additional compressed streams and trailing data. Show only a validated complete object. See [multipart example](../examples/multi-game-record.md).

## Compatibility gate

Freeze [preview](../examples/hello-world-roundtrip.md), [catalog](../examples/database-reconstruction.md) and [row](../examples/insert-end-to-end.md) examples independently of the eventual encoder. Require cross-version decoding tests before replacing chess rules. A change to the initial candidate ordering needs an independently recognizable bootstrap or a separate legacy decoder trial with full validation.
