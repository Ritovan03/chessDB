# Database reconstruction · schema fixture

[Roadmap](../README.md) · [Storage model](../architecture/storage-model.md)

Use a namespace with the following table assigned ID 42. The assigned ID is a fixture input. The SQL grammar does not expose it.

```sql
CREATE TABLE users (id INT PRIMARY KEY, name TEXT, age INT);
```

The catalog body begins with `05 7573657273` for users, then `03 00` for three columns and primary-key ordinal zero. The columns are `02 6964 01` for id, `04 6e616d65 02` for name and `03 616765 01` for age.

### Reference frame and movetext

41 bytes · 77 plies · 3 padding bits

```text
4c4442310101002a010001000117057573657273030002696401046e616d6502036167650166f36d45
```

```pgn
1. b3 f5 2. b4 Na6 3. b5 Nc5 4. Nc3 a6 5. Rb1 axb5 6. a3 Ra4
7. Ra1 Rxa3 8. Na2 Rd3 9. Rb1 Nb3 10. Nb4 Na1 11. Rxa1 Rb3 12. Ra2 Ra3
13. Ra1 Ra6 14. Rb1 Rg6 15. Rb2 e5 16. e4 fxe4 17. c4 Rf6 18. cxb5 Rxf2
19. Na2 Ne7 20. Qg4 b6 21. Qf5 c5 22. Nb4 Ba6 23. Kd1 Bc8 24. Qf7+ Kxf7
25. Ra2 c4 26. Ra1 d6 27. Ra8 Kf6 28. Nc6 Bf5 29. d3 Rf3 30. Ba3 c3
31. Nd4 Qb8 32. Ra5 Qa8 33. Ke2 Bd7 34. dxe4 Qd8 35. Bb2 Ng6 36. Ra8 Ne7
37. Ra7 Rf4 38. Ra6 d5 39. Ba1 *
```

This header-free mainline was generated and replayed locally with chess.js 1.4.0 using the [proposed v1 algorithm](../architecture/protocol-v1.md). The recovered frame matched the hex above. Treat it as a candidate fixture for phase 05.

## Rebuild exercise

1. Place this game and the [row game](insert-end-to-end.md) in a new test store under arbitrary filenames. Include a normal unrelated chess game.
2. Discard every cache and scan the row before the catalog. Identify candidates from the initial moves. Validate CRCs and keep the row pending.
3. Resolve table 42, apply schema 1 and deserialize row 1. The expected live row is `(1, 'Ritovan', 21)`. Repeat the scan in reverse order.
4. Duplicate the row game under another name. Count one logical row. Remove the catalog in a separate test copy and expect an orphan error.
5. Add the later [version events](update-and-delete.md) and verify the older age is absent from current results.

These two games reconstruct one row. The three-row query demo also needs the two additional INSERTs.
