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

- [ ] Start from standard chess and retain the entire game history. Simulate and undo each legal move. Keep it only if chess.js 1.4.0 reports the result as nonterminal.
- [ ] Try the lowest matching index first. If a branch fails, restore board history, cursor and trace together. Try remaining congruent indices in ascending order within the protocol budget.
- [ ] Write SAN with correct disambiguation, promotions, check suffixes, move numbers and unfinished result *. Use generic matching tags when emitting a full PGN.
- [ ] Parse the mainline again in a fresh chess instance. Reconstruct candidates from the initial board and compare bytes. Reject variant or position overrides and illegal movetext.
- [ ] Report a capacity error with ply count and consumed bits when search is exhausted. Discard partial games.

## Worked case

The example row includes `25... a1=B`. Replay must recover `a2a1b` including the promotion suffix. A forced move leaves the cursor in place while changing the next position.

## Deterministic checks

- Use fixtures for castling, en passant, promotion, check, repetition, insufficient material, checkmate, stalemate and the fifty-move rule.
- Inject a dead end with a viable alternate and verify rollback. Bound a sequence of zero-capacity choices.
- Replay after removing headers, comments and annotations. Reject an illegal mainline.

## Exit criteria

Every successfully produced game replays legally with identical data. The bound prevents infinite work on adversarial input. The next phase supplies the stopping length.

**References** [protocol v1](architecture/protocol-v1.md) · [hello world roundtrip](examples/hello-world-roundtrip.md)

Next guide → [05-record-framing-and-integrity](05-record-framing-and-integrity.md)
