# 03 · Bitstream and move codec

Prove a continuous stream can cross arbitrary move, field and byte boundaries. Start with the baseline ordering and explicit bit length in the test harness.

[Roadmap](README.md) · Requires [02](02-binary-serialization.md) · [PDF](../LichessDB_Research_and_Architecture.pdf) §§ 5, 10, 16

**Work areas** `src/codec/bits/`, `src/codec/moves/` and `tests/unit/codec/`

## Proposed contract

```ts
interface BitReader { remaining(): number; readBits(count: number): number }
interface BitWriter { writeBits(value: number, count: number): void; toBytes(): Uint8Array }
type Choice = { uci: string; index: number; width: number; value: number }
```

```mermaid
flowchart LR
    Bytes --> Cursor --> Choices --> Move --> Replay --> Bits
```

## Implementation sequence

- [x] Read bits most significant first. Use integer shifts for small choice widths. Track stream position separately from the buffered byte.
- [x] Generate normal chess moves, append lower-case promotion suffixes, and sort UCI strings by ASCII code units. Use the same candidate function for both directions.
- [x] For n eligible moves take k = floor(log2(n)). Select index equal to the next k bits in the baseline. Apply that move and recompute from the new board.
- [x] When n is one, play the forced move with no bit consumption. Fail when n is zero and data remains. Count every ply against the budget.
- [x] Zero-fill the last partial choice of each record on the right. Start another record on the very next ply without resetting the position. Record actual consumed bits and padding separately. Decode to the known length until phase 05 provides a sequence of length-delimited frames.

## Worked case

`L` is `01001100`. In the opening, four bits choose index 4 for `b2b3`. Black's next four bits select index 12 for `f7f5`. The two plies yield `1. b3 f5`.

## Deterministic checks

- Exhaust byte values 0–255 against scripted widths including 0, 1, 3, 5 and 6. Test exact boundaries, underflow and padding.
- Check identical UCI order for shuffled candidate inputs. Compare a fixed opening with the independent vector.
- Prove HELLO WORLD returns byte-for-byte using the baseline harness. Report any capacity failure with its exact prefix.

## Exit criteria

The bit cursor passes exhaustive byte cases and can account for every consumed bit. Safety and replay now build on a known mapping.

**References** [multi move encoding](examples/multi-move-encoding.md) · [LDB2 protocol](architecture/protocol-v2.md)

Next guide → [04-game-safety-and-pgn](04-game-safety-and-pgn.md)
