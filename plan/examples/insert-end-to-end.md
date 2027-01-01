# INSERT · from a typed row to a game

[Roadmap](../README.md) · [Write path](../architecture/write-path.md)

Use the [fixture catalog](database-reconstruction.md) with table ID 42. A fresh database normally allocates ID 1 first, producing different moves. Use raw row version 1 and the [growing table game](table-pages.md).

```sql
INSERT INTO users (id, name, age) VALUES (1, 'Ritovan', 21);
```

1. Bind the three identifiers and check the primary key is available inside the writer queue.
2. Copy id to the row header. Serialize name and age in schema order. Build body `020001010100010c 075269746f76616e00000015`.
3. Resume the board after ply 87 and the running CRC after the catalog. The row's checksum is `9e1f552a`. Append plies 88–134 without changing any earlier UCI choice.
4. Verify the complete page in a fresh instance, then atomically replace the local file. Store the derived mapping `(42, 1, 1) → page 1, record 2, plies 88–134`.
5. Continue with Alice from ply 135. The first row remains addressable by its original range. The page acquires a new revision.

| Record-local bits | Contents | Inclusive plies |
|---|---|---|
| [0,64) | Header, including id at [24,32) | 88–103 |
| [64,72) | Name length | 104–105 |
| [72,128) | Ritovan | 106–118 |
| [128,160) | Age 21 | 119–126 |
| [160,192) | Running CRC | 127–134 |

## Standalone LDB1 compatibility example

This earlier format starts the row on a fresh board. Use it only to exercise the original decoder. Its offsets differ from the page above.

| Frame bits | Hex | Meaning |
|---|---|---|
| [0,56) | `4c444231 01 02 00` | Magic, version, row kind, raw flags |
| [56,72) | `2a 01` | Table 42 and schema 1 |
| [72,80) | `01` | Key 1 |
| [80,112) | `01 00 01 0c` | Row version, part, count, body length |
| [112,120) | `07` | Name byte count |
| [120,176) | `5269746f76616e` | Ritovan |
| [176,208) | `00000015` | Age 21 |
| [208,240) | `80bfcf9f` | CRC32 |

### Reference frame and movetext

30 bytes · 60 plies · 1 padding bit

```text
4c4442310102002a01010100010c075269746f76616e0000001580bfcf9f
```

```pgn
1. b3 f5 2. b4 Na6 3. b5 Nc5 4. Nc3 a6 5. Rb1 axb5 6. a3 Ra5
7. a4 Rxa4 8. Rb3 Ne6 9. Ra3 Ra6 10. Ra1 Ra3 11. Ra2 Ra5 12. Ra1 Rxa1
13. Ba3 Rb1 14. Bb4 c6 15. Ba3 Nc5 16. Qxb1 Nb3 17. Nf3 Nd4 18. Ng1 Nb3
19. Nxb5 cxb5 20. Qa1 b4 21. Qb1 bxa3 22. f3 a2 23. Qa1 Nxa1 24. c3 Nb3
25. c4 a1=B 26. d4 d6 27. c5 Bb2 28. e3 h6 29. f4 dxc5 30. Bd3 h5 *
```

This header-free mainline was generated and replayed locally with chess.js 1.4.0 using the [proposed v1 algorithm](../architecture/protocol-v1.md). The recovered frame matched the hex above. Treat it as a candidate fixture for phase 05.

Compare [the move-by-move example](multi-move-encoding.md). The same name entered with another key can map to completely different moves because earlier bits change the board.
