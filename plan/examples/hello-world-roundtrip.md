# HELLO WORLD · local proof

[Roadmap](../README.md) · [Move codec](../03-bitstream-and-move-codec.md)

First run the phase 03 raw codec with the known length of 88 bits. After framing lands, use the self-describing preview below. The two tests encode different byte sequences. For stored tables, test [LDB2 page replay](table-pages.md) separately. A legal next record is allowed there.

| Region | Bytes | Interpretation |
|---|---|---|
| Prefix | `4c444231 01 00 00` | LDB1, v1, preview, raw |
| Routing | `00 00 00 00 00 01 0b` | Zero IDs and version, sole part, 11 bytes |
| Body | `48454c4c4f20574f524c44` | Exact ASCII text with one space |
| CRC | `cb2e97e9` | Header and body |

### Reference frame and movetext

29 bytes · 56 plies · 1 padding bit

```text
4c4442310100000000000000010b48454c4c4f20574f524c44cb2e97e9
```

```pgn
1. b3 f5 2. b4 Na6 3. b5 Nc5 4. Nc3 a6 5. Rb1 axb5 6. a3 Rxa3
7. Ra1 Rxa1 8. Ba3 Ra2 9. Bb2 Ra1 10. Bxa1 b4 11. Bb2 b3 12. Ba1 b2
13. Bxb2 b6 14. Ba1 d5 15. Nb5 c6 16. Bf6 Nd7 17. Qb1 Ndxf6 18. Nc3 Qd6
19. Na2 Nh5 20. Qxb6 Bb7 21. e3 Qc7 22. f4 Qxb6 23. Kf2 Qb1 24. Nc1 Qa2
25. Nce2 Qa4 26. Nh3 Kd8 27. Nc1 Ke8 28. Ke1 c5 *
```

This header-free mainline was generated and replayed locally with chess.js 1.4.0 using the [proposed v1 algorithm](../architecture/protocol-v1.md). The recovered frame matched the hex above. Treat it as a candidate fixture for phase 05.

## Replay expectations

1. The first two plies decode to `0100 1100`. Continue replay until the header specifies 29 total bytes.
2. Recover 232 real bits and verify the last padding bit is zero. Verify the CRC before displaying text.
3. Decode the body as UTF-8 and compare byte-for-byte with `HELLO WORLD`. The preview kind produces no database row.
4. Remove the final move and expect a truncated frame. Add a legal move after the declared end and expect a trailing-moves error.

Next, compare the [catalog](database-reconstruction.md) and [row](insert-end-to-end.md) examples.
