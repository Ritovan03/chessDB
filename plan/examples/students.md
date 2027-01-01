# Students · how an INSERT continues the current game

[Roadmap](../README.md) · [SQL support](../architecture/sql-support.md) · [Format](../architecture/protocol-v2.md)

Imagine adding students to a class register. Each table has its own board. Every write plays a sequence of legal turns. LichessDB remembers which turns encode each student's details by replaying the game.

The original example uses VARCHAR and DECIMAL. The planned SQL subset uses TEXT and INT. For this demonstration store marks in hundredths, so 95.50 becomes 9550. A client performs that conversion explicitly. VARCHAR limits and DECIMAL validation would require additional type support.

```sql
CREATE TABLE Students (name TEXT, roll_no INT PRIMARY KEY, class TEXT, marks_x100 INT);
INSERT INTO Students VALUES ('Ritovan', 17, '12A', 9550);
INSERT INTO Students VALUES ('Priya', 18, '12A', 9200);
INSERT INTO Students VALUES ('Arjun', 19, '12A', 8950);
SELECT name, marks_x100 FROM Students WHERE roll_no = 18;
```

## Where each operation landed

These numbers come from a local chess.js 1.4.0 replay with table 1, raw records, a 240-ply ceiling and the LDB2 candidate rule. Each ply is one turn by White or Black.

| Operation | Page | Plies | Explanation |
|---|---:|---|---|
| CREATE | 1 | 1–128 | Encode the schema including the second column as the primary key |
| Ritovan | 1 | 129–190 | Continue after Black's Bc1 with White's c4 |
| Priya | 2 | 1–71 | The next complete record needs a new board. Link to page 1 checksum `a95e18f1` |
| Arjun | 2 | 72–125 | Continue after White's Qa4 with Black's Ra3 |
| SELECT | — | none | Resolve table 1, key 18, version 1 and read page 2 record 1 |

A new page begins at standard chess. Adding a row on an existing page preserves castling rights, the side to move, repetition history and any check. Each turn represents a few bits according to the available moves. No specific move always means a particular name or mark.

The SELECT returns Priya and 9200. To inspect the name, the UI replays page 2 and selects the bits for the five UTF-8 bytes of Priya. Selecting Arjun starts the board at the position after ply 71. His row cannot be decoded as a standalone PGN from the initial board.

## Page 1

```pgn
1. b3 f5 2. b4 Na6 3. b5 Nc5 4. Nc3 Rb8 5. Rb1 a6
6. a3 axb5 7. a4 bxa4 8. Ra1 a3 9. Ra2 b5 10. Ra1 a2
11. Rxa2 Ra8 12. Ra1 Rxa1 13. Ba3 Rxa3 14. Na2 Rxa2 15. c3 Ra6
16. c4 Ra1 17. cxb5 Ba6 18. g3 Ra3 19. bxa6 g5 20. f3 f4
21. Qb1 Qb8 22. Qb5 Re3 23. Qc6 Rc3 24. Qe4 Na4 25. Qe6 Ra3
26. Qd5 Rb3 27. a7 Nc3 28. a8=N Rb4 29. Qd4 Qb6 30. dxc3 Kd8
31. Qd5 Rc4 32. Nxb6 Rc6 33. Na8 e5 34. e4 Rc4 35. Qe6 Rxe4+
36. Be2 c6 37. Qd5 cxd5 38. Kd1 Bc5 39. Nh3 d6 40. gxf4 Rb4
41. Nb6 Rb2 42. Na4 Kc8 43. Bc4 dxc4 44. Kc1 Rb4 45. Nb2 Bf2
46. fxe5 Kd8 47. exd6 Kd7 48. Nxc4 Ra4 49. Na3 Rc4 50. Rg1 Kc6
51. Nc2 Kxd6 52. Na1 Bxg1 53. Kd2 Ne7 54. Ke1 Ng6 55. f4 Nh4
56. Nb3 Kd5 57. Nc1 Kd6 58. Na2 Kc7 59. Nb4 Rxb4 60. Kd1 Rd4+
61. Kc1 Rd2 62. Kxd2 Kb6 63. Ke2 Be3 64. Kf1 Bc1 65. c4 Ka6
66. c5 Ka5 67. c6 Ka4 68. Ke1 Ka5 69. c7 Be3 70. c8=B Ba7
71. Ba6 Ka4 72. Bb5+ Ka3 73. Bf1 Bd4 74. Kd1 Kb3 75. Bb5 Bc3
76. Bc6 Kc4 77. Kc1 Kb3 78. Ba8 Bb2+ 79. Kd1 Bg7 80. Bh1 Kc4
81. Kc2 Ba1 82. Ng1 Bb2 83. Kd2 Bc3+ 84. Kc1 Bd2+ 85. Kd1 Kb5
86. fxg5 Ka5 87. Kc2 Ka4 88. Kb1 Ka3 89. Ka1 Bf4 90. Nf3 Be5+
91. Nd4 Bxh2 92. Ba8 Be5 93. Bd5 Nf5 94. Ba2 Bg3 95. Nxf5 Kb4 *
```

Decoded segments in hex, with the page prefix included on the first line.

```text
4c444232010100000000010001000100012d0873747564656e74730401046e616d650207726f6c6c5f6e6f0105636c617373020a6d61726b735f783130300125610d56
0200011101000110075269746f76616e033132410000254ea95e18f1
```

## Page 2

```pgn
1. b3 f5 2. b4 Na6 3. b5 Nc5 4. Nc3 Rb8 5. Rb1 a6
6. a3 b6 7. Ne4 Ne6 8. bxa6 fxe4 9. a7 d6 10. Bb2 Ra8
11. a4 b5 12. a5 Rxa7 13. a6 Ra8 14. Ra1 Rb8 15. Ra2 Ra8
16. Ra1 Rxa6 17. Ra2 Ra3 18. Ra1 Kf7 19. Ra2 Qe8 20. Bc1 Ra6
21. c4 Rb6 22. Ba3 c6 23. c5 Bd7 24. Rb2 b4 25. Rb3 Rb7
26. Bxb4 Rb6 27. Rb2 Rb8 28. Rb1 Ra8 29. Ra1 Rxa1 30. Ba3 Rb1
31. cxd6 h5 32. Bb2 Rc1 33. Ba1 e3 34. fxe3 Nd8 35. e4 Rc3
36. Qa4 Ra3 37. Qa6 Rxa1+ 38. Qxa1 c5 39. Qa3 Ba4 40. Qb2 Bb3
41. Qa2 Bxa2 42. d3 Bb1 43. d4 c4 44. d7 Kf6 45. d5 e6
46. Kf2 Bd3 47. Nh3 Bxe4 48. Rg1 Bf5 49. g3 Bc2 50. e4 Ba4
51. dxe8=N+ Bxe8 52. Rg2 exd5 53. Ke2 Nc6 54. Kf2 Na5 55. exd5 Nb3
56. d6 Na1 57. d7 Bf7 58. Bd3 Bd6 59. Ke1 Bc5 60. Kd1 Bd4
61. Bg6 Ke6 62. d8=R Kf6 63. Rg1 *
```

Decoded segments in hex, with the page prefix included on the first line.

```text
4c4442320102a95e18f1020001120100010e05507269796103313241000023f0104de599
020001130100010e0541726a756e03313241000022f6bec5ebfd
```

For a second example with an UPDATE and a DELETE, follow [six operations across two games](table-pages.md).
