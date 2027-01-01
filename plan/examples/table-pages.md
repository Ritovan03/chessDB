# Six SQL operations in two legal chess games

[Roadmap](../README.md) · [LDB2 format](../architecture/protocol-v2.md) · [Inspector](../architecture/ui-interactions.md)

The example uses table ID 42, schema version 1, uncompressed data and a 240-ply limit. These are actual local chess.js 1.4.0 mainlines generated with the proposed algorithm. Replaying both without headers recovered the expected bytes and checksums. Production implementation and remote import are pending.

```sql
CREATE TABLE users (id INT PRIMARY KEY, name TEXT, age INT);
INSERT INTO users VALUES (1, 'Ritovan', 21);
INSERT INTO users VALUES (2, 'Alice', 24);
INSERT INTO users VALUES (3, 'Bob', 21);
UPDATE users SET age = 22 WHERE id = 1;
DELETE FROM users WHERE id = 2;
```

| Page | Record | Operation | Inclusive plies | First and last SAN | Padding bits | Running CRC |
|---|---|---|---|---|---|---|
| 1 | 1 | CREATE users | 1–87 | b3 … c4 | 2 | `bbff8171` |
| 1 | 2 | INSERT Ritovan | 88–134 | b1=B+ … Ke7 | 0 | `9e1f552a` |
| 1 | 3 | INSERT Alice | 135–182 | Ka4 … Ra4 | 1 | `84714f91` |
| 1 | 4 | INSERT Bob | 183–239 | Kxa4 … Kb1 | 1 | `33859f94` |
| 2 | 1 | UPDATE Ritovan | 1–62 | b3 … Qc8 | 0 | `874df8dc` |
| 2 | 2 | DELETE Alice | 63–83 | Qa2 … Ra6 | 4 | `5f00c358` |

The first 87 plies end with White's `44. c4`. Discard two padding bits and retain the board. Black's `44... b1=B+` starts the first INSERT with a legal promotion giving check. The next move has to answer that check AND carry the next bits. Each INSERT preserves every earlier ply. A SELECT at this point returns Ritovan and Bob for age 21 and consumes no turns.

Only one ply remains after Bob. The UPDATE needs a fresh page. Its prefix contains `2a 02 33859f94`, binding it to table 42, page 2 and the last checksum on page 1. The DELETE continues from that position. The same SELECT now returns Bob.

## Page 1

Each hex line is a segment before zero padding. Line 1 includes the ten-byte page prefix. Its first record starts at byte 10.

```text
4c4442322a01000000000100010001000117057573657273030002696401046e616d65020361676501bbff8171
020001010100010c075269746f76616e000000159e1f552a
020001020100010a05416c6963650000001884714f91
020001030100010803426f620000001533859f94
```

```pgn
1. b3 f5 2. b4 Na6 3. b5 Nc5 4. Nc3 Rb8 5. a4 c6
6. Ra2 a6 7. Ra1 a5 8. Ra2 b6 9. Ra1 Ra8 10. Ra2 Ra6
11. Ra1 Ra8 12. Ra2 Ra6 13. Ra1 Nxa4 14. Ra2 Nb2 15. Ra1 Ra7
16. Ra2 a4 17. Ra1 Ra5 18. Ra3 cxb5 19. Ra1 Nxd1 20. Nxa4 b4
21. Ba3 Ra8 22. Bc1 b3 23. Ba3 Ra6 24. Bc5 Ra8 25. Ra2 Ra7
26. Ra1 Rxa4 27. Ra2 Ra7 28. Bd4 Ra4 29. Bc5 b5 30. Ra1 Rc4
31. Ra6 Bxa6 32. Kxd1 e6 33. Bb6 Qb8 34. d3 Qa7 35. Ba5 Qb7
36. Bb4 Rxb4 37. e4 Qc7 38. Kc1 Qg3 39. c3 Bb7 40. Kd2 Kd8
41. Nh3 Qf4+ 42. Nxf4 b2 43. Kc2 Ne7 44. c4 b1=B+ 45. Kc1 Ba6
46. Kd1 Bb7 47. cxb5 Rd4 48. b6 d5 49. Kd2 Ba2 50. Kc1 Bb1
51. Kb2 Ba2 52. Ne2 Bb1 53. Nc3 Bc6 54. Kxb1 Ra4 55. Ne2 Bd7
56. Nf4 Bb5 57. Nh3 g5 58. f3 Be8 59. g4 Kd7 60. Kb2 Ra1
61. Kxa1 d4 62. Ka2 Kc6 63. Ka3 Kd7 64. Bg2 f4 65. Ka4 Bh6
66. b7 Nc6 67. Kb5 Ke7 68. Ka4 Nb4+ 69. Ka3 Na2 70. Kxa2 e5
71. Kb3 Kd6 72. b8=Q+ Kc5 73. Ka3 Kc6 74. Ka2 Kc5 75. Ka1 Bd7
76. Kb2 Bxg4 77. Ka3 Rxb8 78. Ka2 Rb5 79. Rb1 Kb6 80. fxg4 Rb2+
81. Ka3 Ka5 82. Rf1 Rd2 83. Rh1 Ka6 84. Ka4 Ka7 85. Ka3 Ka6
86. Ka4 Ka7 87. Bf3 Kb6 88. Kb3 Ka6 89. Rf1 Ra2 90. Ra1 Kb6
91. Rc1 Ra4 92. Kxa4 Ka6 93. Rc5 Ka7 94. Ka3 Ka6 95. Ka2 Kb6
96. Ka1 Ka6 97. Rd5 Ka7 98. Kb1 Ka6 99. Ka1 Ka7 100. Ka2 Ka6
101. Ra5+ Kxa5 102. Kb1 Ka4 103. Ka1 Ka3 104. Bg2 Kb3 105. Kb1 Ka4
106. Ka2 Kb5 107. Bh1 Kc5 108. Kb3 Kb6 109. Ka2 Ka5 110. Ka1 Ka4
111. Ka2 Ka5 112. Ka1 Ka4 113. Ka2 Kb4 114. Nf2 Kb5 115. Kb2 Ka5
116. Kc2 Ka4 117. Nd1 Kb4 118. Kd2 Bf8 119. Kc1 Kc5 120. Kb1 *
```

## Page 2

Each hex line is a segment before zero padding. Line 1 includes the ten-byte page prefix. Its first record starts at byte 10.

```text
4c4442322a0233859f94020001010200010c075269746f76616e00000016874df8dc
03000102020001005f00c358
```

```pgn
1. b3 f5 2. b4 Na6 3. b5 Nc5 4. Nc3 Rb8 5. a4 c6
6. Ra2 b6 7. a5 Rb7 8. Bb2 Na6 9. Na4 f4 10. Qa1 c5
11. Qb1 Rb8 12. Ra1 Nb4 13. Ra2 Nc6 14. Ra1 Ne5 15. Ra3 a6
16. Ra1 axb5 17. Ra3 bxa4 18. d4 bxa5 19. g3 Ba6 20. Re3 d6
21. Kd2 d5 22. Rf3 Nc6 23. Ba3 Rb6 24. Qa2 Qc8 25. Qa1 Bb5
26. Qa2 Ba6 27. Qa1 Bb5 28. Rb3 Qa6 29. Bh3 Qb7 30. Rxb5 Nb4
31. Rxb6 Qc8 32. Qa2 cxd4 33. Qa1 Na2 34. Qb1 Nb4 35. Qc1 Na6
36. Bb2 a3 37. Ba1 Qb8 38. Bb2 Nc7 39. gxf4 a2 40. Bxd4 a1=B
41. Ke3 Nb5 42. Ra6 *
```

## Checks for future implementations

- Replay the first page cut at 87, 134, 182 and 239 plies, each with a single final `*`. Expect one, two, three and four records. The shorter games are prior snapshots of that page.
- Rebuild from page 2 followed by page 1, then add the 134-ply snapshot. Expect six operations once, two live rows and one deleted key.
- Remove the final ply of Alice's insert from its 182-ply snapshot. Detect an incomplete record. Substitute a valid earlier page 1 under page 2 and detect the broken link.
- Trace version 1 of id 1 on page 1 and version 2 on page 2. Preserve their original coordinates even after appending the DELETE.
