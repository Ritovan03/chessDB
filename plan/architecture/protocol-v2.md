# LDB2 · Multiple records in one legal game

[Roadmap](../README.md) · [Two replayed games](../examples/table-pages.md) · [Write policy](write-path.md) · [LDB1 reference](protocol-v1.md)

**Proposed storage format for the first release.** A table owns an ordered series of games called pages. Each page is one standard PGN mainline. The page starts at the initial chess position and contains one or more length-delimited records. Within a page, even the boundary between CREATE and INSERT preserves whose turn it is. A ply is one player's legal move.

## Page prefix

Encode once, immediately followed by the first record body in the same bitstream. All numbers below use the [existing byte conventions](protocol-v1.md). Uvars are bounded canonical unsigned LEB128. Fixed-width numbers are big-endian.

| Field | Bytes | Meaning |
|---|---|---|
| Magic | 4 | ASCII `LDB2` for table history, `LDI2` for the optional derived index stream |
| Table ID | uvar | Positive and unique within the database, stable across pages |
| Page number | uvar | Starts at 1 per table and stream, increments by one |
| Previous checksum | u32 | Zero on page 1, otherwise the final verified CRC of the preceding page |

The prefix has no mutable count, latest version or total byte length. Later writes can preserve every move already played. Determine order from these fields and the sequence of moves, independent of filenames, timestamps, PGN tags or Lichess IDs. A different stream always starts a fresh board.

## One record per operation or part

| Field in order | Encoding | Rule |
|---|---|---|
| Kind | u8 | 1 catalog, 2 row, 3 delete, 4 drop, 5 index |
| Flags | u8 | Bit 0 zlib, bit 1 multipart, all other bits zero |
| Schema version | uvar | 1 initially |
| Row ID | uvar | Nonnegative INT key, zero for catalog, drop and index |
| Object version | uvar | Begins at 1 and increments per key, catalog or index |
| Part ordinal, part count | two uvars | Zero-based ordinal less than count. Use 0 and 1 for unsplit data |
| Payload byte length | uvar | Length of this part only |
| Original length, whole CRC | uvar then u32 | Present together when either flag is set. Cover the entire original uncompressed payload |
| Payload | declared bytes | Use [typed payloads and kind constraints](protocol-v1.md), excluding preview kind 0 |
| Running checksum | u32 | CRC32 of page prefix and all record bodies through this one, omitting all stored CRC trailers and move padding |

A **body** runs from kind through payload, including optional fields. Compute `state = crc32(prefix)` once, then `state = crc32(body, state)` for each record using Node's IEEE CRC32 convention. Store `state` after each body. Reset at the next page using its own prefix, which includes the previous final checksum. This detects accidental changes and many ordering errors. Compare exact mainlines when detecting duplicate pages or forks. A CRC cannot authenticate an author.

The catalog starts data page 1. Complete it before any other operation. A later data page can start with a row, deletion, drop or continued part. Only index records belong in LDI2. Drop ends the table's data stream. For a newly created table with the same name allocate another ID. Reject illegal kinds, unknown flags, ID overflow, unsupported schema changes and nonconsecutive versions. A key-only row may have zero payload bytes.

## Exact turn boundaries

1. Use the [v1 legal candidate algorithm](protocol-v1.md) throughout, including for the magic bytes. Retain full move history. The eligible count `n` gives `k = floor(log2(n))`. Play a matching index in ascending order. Decode its low `k` bits. A forced move consumes zero bits.
2. Treat prefix plus first body plus CRC as one segment. Each later body plus CRC is a new segment. Pad only the last choice of each segment on the right with zeroes. The next record starts on a fresh ply. Two fields may share a move. Two records never do.
3. Decode incrementally until the complete variable header gives the exact body length. Retain partial bytes and any payload bits sharing a header ply. Consume exactly the declared bytes and four CRC bytes. Only unused low bits of that same final ply are padding. Require zeroes there and discard them.
4. Compare the running checksum. Store the verified frame range, then reset the bit cursor for the next body. Keep the board, turn, repetition history and checksum state. End of mainline is valid only at a verified boundary after at least one record. A following ply must begin another complete record, including any preceding zero-bit forced moves.
5. Reject truncated fields, illegal moves, extra partial records, orphan forced plies, padding ones and checksum errors. Never salvage an earlier row version by ignoring a damaged suffix. Detect gaps and incomplete objects during [rebuild](storage-model.md).

```text
replay(page):
  board = standard initial position
  prefix = consume prefix from first segment, retaining unused bits
  state = crc32(prefix)
  repeat:
    body = read bounded fields and exactly payloadLength bytes
    stored = read u32
    state = crc32(body, state)
    require stored == state and zero unused bits of final ply
    record the ordinal, actual bit spans and inclusive ply range
    if mainline exhausted: return verified page
    begin next segment at next ply with current board and state
```

Only apply this loop after recognizing the new magic. An LDB1 game follows its original single-frame stopping rule. Use LDB1 for byte previews and historical fixture inspection. Keep its standalone examples out of the writable LDB2 namespace. Report a migration requirement for stored legacy records in a database scan. Ignore unrelated games and preview records. Flag unknown LDB or LDI versions. Reject explicit variant or setup overrides. Emit one matching `*` result after the complete mainline.

## Capacity and continuation

Use the v1 local budgets of 240 plies per page, 4096 attempted child moves per placement, 256 parts per logical object, 1 MiB original payload and 64 KiB per text value. Use checked lengths and cap attempted work across a statement at 65,536 candidate moves. Count the attempted children even on failed branches. Treat these limits as prototype settings. A planner can fail below the theoretical byte limit.

First try the entire next record on the active board. The search can undo only tentative plies for this write. If it fails, try the whole record on the next standard board with the new page prefix. For CREATE try page 1 once. No empty or skipped pages. A valid planned successor seals its predecessor only when published.

When compression is enabled, try both representations at the current position before rolling over. If no complete record fits on a fresh board, split it using [the placement rules](../13-compression-and-chunking.md). Each part is a complete record with independent boundaries. Keep all part ordinals contiguous across pages and reject interleaved events. Verify whole length and CRC after reassembly and optional inflation. Expose only complete logical operations.

### Index snapshot payload

An LDI2 index frame stores a versioned UTF-8 JSON tuple `[1, indexName, columnName, entries]`. Each entry is `[typedKey, rowId, rowVersion]`. Serialize compact JSON with normalized names and order the entries by typed key, then row ID. Each snapshot must match the entries regenerated from every current live row. A snapshot showing fewer rows, an older version, or a changed key gives the planner no usable coverage.

## What the moves can prove

An intact successor links to the preceding page. A whole missing final page or a truncation exactly at a previously valid record boundary can leave a convincing shorter history. A complete independent export or known checkpoint is required to detect that loss. A clean cold scan alone cannot establish freshness.
