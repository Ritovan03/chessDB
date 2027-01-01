# 11 · Frontend and move visualization

Deliver the first complete local demonstration. Make the relationship between a SQL value and the actual moves inspectable in both directions.

[Roadmap](README.md) · Requires [10](10-backend-api.md) · [PDF](../LichessDB_Research_and_Architecture.pdf) §§ 2, 5–6, 10, 16–18 plus the visual inspector requirement

**Work areas** `tests/e2e/`, `examples/sql/`, `examples/pgn/`, `src/codec/moves/`, `src/records/serialization/`

## Proposed contract

```ts
interface Selection { source: RowRef, column?: string, chunk: number, page: number, ordinal: number, ply?: number }
type FieldHit = { column: string, startBit: number, endBit: number }
declare function intersect(move: MoveTrace, fields: FieldSpan[]): FieldHit[]
```

```mermaid
flowchart LR
    ResultCell --> Version --> Trace --> BitRanges --> MoveList --> Board
```

## Implementation sequence

- [ ] Add a single `web/` npm workspace using React, Vite, TypeScript and react-chessboard. Use the repo's Impeccable skill for the design pass. Keep database logic in the root engine.
- [ ] Provide a table tree, SQL editor, results grid and storage status. Offer a read-only inspector with board, moves, frame, PGN and bytes. Put errors beside the initiating action.
- [ ] Key selection by namespace, table, row and version. Cancel obsolete requests or discard late results on selection changes. Support history selection, page navigation and a timeline grouping each write's actual moves on one board.
- [ ] Match page revision and record ordinal before intersecting bit ranges from the server. Highlight contributing subranges, including partial moves and primary-key header bytes. Render forced choices, checksum and padding separately.
- [ ] Provide step, back, play and pause. Synchronize board position with trace FEN and replay direction. Support keyboard navigation, reduced motion and text alternatives.
- [ ] Stack panels for narrow screens. Reserve clear states for empty results, scan in progress, stale snapshots, missing records and failed decode.

## Worked case

Select age in [table 42](examples/table-pages.md), key 1 version 1. Page 1 record 2 stores it at [128,160), spanning plies 119–126. Choose version 2 and follow the reference to page 2. Step across plies 87–88 of page 1 to see the first INSERT continue the schema game.

## Deterministic checks

- Use Playwright on the frozen example. Select a projected value, confirm the version and board position, then click a shared move and verify the reverse highlight.
- Test a forced move, an empty string, a primary key, two rapid selections, keyboard-only replay and a narrow viewport.
- Verify a new row can start with Black, a forced move advances the board, and a page transition resets it. Confirm selecting a later row never highlights a prior record with equal local bit offsets.
- Clear derived state, rebuild and repeat the inspection. Check that exact bit provenance survives the restart.

## Exit criteria

The local SQL demo works through a browser with no account. Users can explain a stored value using only the original game and schema. Remote storage and large-record work can proceed independently.

**References** [ui interactions](architecture/ui-interactions.md) · [multi move encoding](examples/multi-move-encoding.md) · [acceptance checklist](tracking/acceptance-checklist.md)

Next guide → [12-lichess-integration](12-lichess-integration.md)
