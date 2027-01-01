# 04 · Game safety and PGN

Keep encoding and replay synchronized even near terminal positions. Bound search and surface capacity failures before a write.

[Roadmap](README.md) · Requires [03](03-bitstream-and-move-codec.md) · [PDF](../LichessDB_Research_and_Architecture.pdf) §§ 3, 5, 10–11, 15–16

**Work areas** `src/codec/game-safety/`, `src/codec/pgn/` and `tests/integration/pgn/`

## Proposed contract

```ts
interface EncodedGame { pgn: string; moves: string[]; trace: MoveTrace[]; payloadBytes: number; totalPlies: number }
interface DecodedGame { bytes: Uint8Array; trace: MoveTrace[]; consumedBits: number }
```

```mermaid
flowchart LR
    Position --> Simulate --> Eligible --> Choose --> Play --> Position
```

## Implementation sequence

- [x] Start from standard chess and retain the entire game history. Simulate and undo each legal move. Keep it only if chess.js 1.4.0 reports the result as nonterminal.
- [x] Try the lowest matching index first. If a branch fails, restore board history, cursor and trace together. Try remaining congruent indices in ascending order within the protocol budget.
- [x] Write SAN with correct disambiguation, promotions, check suffixes, move numbers and unfinished result *. Use generic matching tags when emitting a full PGN.
- [x] Parse the mainline again in a fresh chess instance. Reconstruct candidates from the initial board and compare bytes. Reject variant or position overrides and illegal movetext.
- [x] Report a capacity error with ply count and consumed bits when search is exhausted. Discard partial games.
- [x] Resume at any verified boundary, including after White gives check. Replay the full earlier history. Treat its endpoint as the undo limit. Count earlier plies against the page ceiling.
- [x] Replace the final result marker when rendering a longer mainline. Reparse the complete candidate, verify prefix identity and emit exactly one terminal `*`.

## Worked case

In the [shared game](examples/table-pages.md) the catalog ends on White's ply 87. Black opens the first row with `44... b1=B+` (`b2b1b`). White must answer check on ply 89. A forced move leaves the cursor in place while changing the next position.

## Deterministic checks

- Use fixtures for castling, en passant, promotion, check, repetition, insufficient material, checkmate, stalemate and the fifty-move rule.
- Inject a dead end with a viable alternate and verify rollback. Bound a sequence of zero-capacity choices. Force failed extension, compare the old UCI prefix and confirm the next attempt starts on a new board.
- Replay after removing headers, comments and annotations. Reject an illegal mainline.

## Exit criteria

Every successfully produced game replays legally with identical data. The bound prevents infinite work on adversarial input. The next phase supplies the stopping length.

**References** [LDB2 protocol](architecture/protocol-v2.md) · [hello world roundtrip](examples/hello-world-roundtrip.md)

Next guide → [05-record-framing-and-integrity](05-record-framing-and-integrity.md)
