# SQL playground and move inspector

[Roadmap](../README.md) · [UI phase](../11-frontend-and-move-visualization.md) · [Sample trace](../examples/multi-move-encoding.md)

## Screen layout

```text
Database and storage status                         Rebuild
Tables       SQL editor                              Run
  users      Query results · rows · elapsed time
    id       id            name              age
    name     1             Ritovan           21
    age
             Board and playback      Value / frame / bits / PGN
             Previous  Play  Next    Candidate moves and selected index
```

On narrow screens put results and inspector below the editor. Provide an accessible move list, visible focus, keyboard equivalents for playback, text descriptions of selected squares and a reduced-motion mode. Keep execution errors in the editor and recovery issues beside storage status.

## Trace model

```ts
interface MoveTrace {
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

Ply numbering starts at 1. All frame ranges are zero-based and half-open. `encodedBits` contains the full choice including final padding. `endBit - startBit` counts real bits only. Forced moves have zero width. Supply the actual candidate list on demand by replaying the prefix with its history. FEN alone cannot reconstruct repetition counts.

## Interaction contract

1. A cell resolves through the row's logical reference and the projected column name. Pin the version. Request its game, schema-derived spans and move trace. Keep selection stable while loading. Ignore obsolete responses.
2. Translate raw payload spans by the frame's payload offset. The primary key maps to its variable-width header field. Track text lengths as adjacent metadata. For empty TEXT select its zero length marker.
3. For move `m` and field `f`, set `lo = max(m.startBit, f.startBit)` and `hi = min(m.endBit, f.endBit)`. Highlight only when `lo < hi`. Slice the displayed bits from `lo - m.startBit` up to `hi - m.startBit`.
4. On field selection jump to the position before the first matching ply. Mark every contributing move. Clicking a move shows the resulting position, its SAN, UCI, index, candidate count and all overlapping fields or metadata. Display each bit contribution separately.
5. For raw multipart records intersect the logical range with each part, subtract its starting payload offset and add that frame's header length. Offer part navigation and restart the board per game.
6. For compressed data show original typed values beside the compressed block, byte sizes and contributing games. Label resolution as block-level. Header fields still have exact spans.

## Reference checks

For the sample row, selecting name highlights bits [120,176) and plies 30–43. Selecting age highlights bits [176,208) and plies 44–52. On ply 52 three bits belong to age and one belongs to the CRC. Selecting a historical version must continue to show its original game after UPDATE.
