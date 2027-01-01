# SQL playground and move inspector

[Roadmap](../README.md) · [UI phase](../11-frontend-and-move-visualization.md) · [Sample trace](../examples/table-pages.md)

## Screen layout

```text
Database and storage status                         Rebuild
Tables       SQL editor                              Run
  users      Query results · rows · elapsed time
    id       id            name              age
    name     1             Ritovan           21
    age
             Page 1 · plies 88–134    Value / frame / bits / PGN
             Previous  Play  Next    Candidate moves and selected index
```

On narrow screens put results and inspector below the editor. Provide an accessible move list, visible focus, keyboard equivalents for playback, text descriptions of selected squares and a reduced-motion mode. Keep execution errors in the editor and recovery issues beside storage status.

## Trace model

```ts
interface MoveTrace {
  page: number
  ordinal: number
  ply: number
  uci: string
  san: string
  fenBefore: string
  fenAfter: string
  eligibleMoveCount: number
  selectedIndex: number
  capacityBits: number
  startBit: number
  endBit: number
  encodedBits: string
  paddingBits: number
}
```

Page, record ordinal and ply start at 1. Ply count restarts on each new game. Bit offsets are zero-based, half-open and scoped to the record. The first record's segment includes page prefix bits. Each later segment starts at bit 0. `encodedBits` contains the full choice including final padding. `endBit - startBit` counts real bits only. Forced moves have zero width. Supply the actual candidate list on demand by replaying the prefix with its history. FEN alone cannot reconstruct repetition counts.

## Page timeline

Show one board and one ordered move list per selected page. Group contiguous plies by schema, INSERT, UPDATE, DELETE and part. Derive INSERT versus UPDATE from reconstructed key history, including reinsertion after delete. Label a ply with both SAN and whose turn it is. Selecting the next record can begin on Black's turn. Preserve board state when stepping across records. Show a page break and reset to the initial position only on switching games.

When a write succeeds, highlight the added suffix or navigate to the linked successor. Earlier turns retain their original numbers. Display the measured ply count and policy ceiling. Remaining safe bytes depend on the future board. Show publication state separately from local save status.

## Interaction contract

1. A cell resolves through the row's logical reference and the projected column name. Pin the version. Request its game, schema-derived spans and move trace. Keep selection stable while loading. Ignore obsolete responses.
2. Translate raw payload spans by the frame's payload offset. The primary key maps to its variable-width header field. Track text lengths as adjacent metadata. For empty TEXT select its zero length marker.
3. Only intersect ranges on the same page revision and record ordinal. For move `m` and field `f`, set `lo = max(m.startBit, f.startBit)` and `hi = min(m.endBit, f.endBit)`. Highlight only when `lo < hi`. Slice the displayed bits from `lo - m.startBit` up to `hi - m.startBit`.
4. On field selection jump to the position before the first matching ply. Mark every contributing move. Clicking a move shows the resulting position, its SAN, UCI, index, candidate count and all overlapping fields or metadata. Display each bit contribution separately.
5. For raw multipart records intersect the logical range with each part, subtract its starting payload offset and add that segment's header length including any page prefix. Offer part navigation and restart the board per game.
6. For compressed data show original typed values beside the compressed block, byte sizes and contributing games. Label resolution as block-level. Header fields still have exact spans.

## Reference checks

For [page 1 record 2](../examples/table-pages.md), name occupies [72,128) on plies 106–118 and age [128,160) on plies 119–126. Ply 111 contributes the final three bits of the letter t and the first bit of o. Ply 87 ends the catalog with two padding bits and ply 88 begins the new record at bit zero. In the [standalone LDB1 trace](../examples/multi-move-encoding.md), ply 52 instead crosses age and CRC. Never transfer coordinates between games.
