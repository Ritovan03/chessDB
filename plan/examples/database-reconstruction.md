# Database reconstruction · schema fixture

[Roadmap](../README.md) · [Storage model](../architecture/storage-model.md)

For new writes the [LDB2 games](table-pages.md) store the catalog and three INSERTs together on page 1. The catalog payload below stays identical across formats.

Use a namespace with the following table assigned ID 42. The assigned ID is a fixture input. The SQL grammar does not expose it.

```sql
CREATE TABLE users (id INT PRIMARY KEY, name TEXT, age INT);
```

The catalog body begins with `05 7573657273` for users, then `03 00` for three columns and primary-key ordinal zero. The columns are `02 6964 01` for id, `04 6e616d65 02` for name and `03 616765 01` for age.

## Standalone LDB1 reference for compatibility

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

1. Start with the [LDB2 pages](table-pages.md) under arbitrary filenames and an unrelated game. Discard caches. Receive page 2 first, verify both records and hold them until page 1 arrives.
2. Decode page 1 through ply 87. Read the table name, key ordinal and column codes. Continue on the same board through three checked row records ending at plies 134, 182 and 239.
3. Verify the link from page 2 to the CRC at ply 239. Apply the UPDATE and DELETE. Resolve id 1 at version 2, id 2 as deleted, and id 3 at version 1.
4. Repeat with duplicate exports and shorter, valid prefix snapshots. Count two canonical pages and six records. Remove page 1 in a separate test copy and expect a missing predecessor.
5. Decode the standalone LDB1 schema above in isolation. Compare its typed schema to the first LDB2 event. Keep the two formats separate during writable discovery.
