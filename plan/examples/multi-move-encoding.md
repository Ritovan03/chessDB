# Multiple moves per value and multiple values per move

[Roadmap](../README.md) · [Inspector contract](../architecture/ui-interactions.md)

A ply is one move by one player. For each board the eligible list is sorted again. The number of usable bits is the integer part of log base two of its size. A byte may begin halfway through one choice and finish several choices later.

## Starting from the initial board

The first sorted white moves are `a2a3`, `a2a4`, `b1a3`, `b1c3`, `b2b3`. There are 20 choices. Index 4 consumes `0100`. After `b3`, Black's index 12 consumes `1100` via `f7f5`. The two plies encode hex `4c`, the L shared by LDB1 and LDB2.

## Trace inside a growing game

The [packed example](table-pages.md) uses this slice of page 1. The first segment includes the page prefix. At ply 88 the bit cursor starts over at zero while Black continues from White's position. Each interval excludes its end and counts only data bits.

| Record | Ply | SAN | Eligible choices | Bits | Local interval | Padding |
|---:|---:|---|---:|---|---|---:|
| 1 | 86 | Ne7 | 33 | `11100` | [353,358) | 0 |
| 1 | 87 | c4 | 21 | `0100` | [358,360) | 2 |
| 2 | 88 | b1=B+ | 31 | `0000` | [0,4) | 0 |
| 2 | 89 | Kc1 | 4 | `00` | [4,6) | 0 |
| 2 | 105 | Nc3 | 22 | `0111` | [68,72) | 0 |
| 2 | 106 | Bc6 | 28 | `0101` | [72,76) | 0 |
| 2 | 107 | Kxb1 | 24 | `0010` | [76,80) | 0 |
| 2 | 110 | Bd7 | 32 | `01110` | [88,93) | 0 |
| 2 | 111 | Nf4 | 21 | `1000` | [93,97) | 0 |
| 2 | 118 | Kd7 | 34 | `01110` | [123,128) | 0 |
| 2 | 119 | Kb2 | 17 | `0000` | [128,132) | 0 |
| 2 | 126 | Kd7 | 23 | `0101` | [156,160) | 0 |
| 2 | 127 | Bg2 | 17 | `1001` | [160,164) | 0 |
| 2 | 134 | Ke7 | 19 | `1010` | [188,192) | 0 |

For the name Ritovan, plies 106 and 107 give `0101` and `0010`, or `52` in hex, the letter R. Ply 111 crosses from t into o. The end of one field and the start of the next may likewise share a choice. At a **record** boundary the final choice is padded instead, so another INSERT never changes an existing move.

## Standalone LDB1 trace

Use the [stored row](insert-end-to-end.md). The following positions show where alignment changes. Intervals in this table include any padded choice bits at the end.

| Ply | SAN | UCI | Eligible | Width | Bit interval | Choice | Index |
|---:|---|---|---:|---:|---|---|---:|
| 1 | b3 | b2b3 | 20 | 4 | [0,4) | `0100` | 4 |
| 2 | f5 | f7f5 | 20 | 4 | [4,8) | `1100` | 12 |
| 18 | Ra6 | a4a6 | 30 | 4 | [69,73) | `0010` | 2 |
| 19 | Ra1 | a3a1 | 25 | 4 | [73,77) | `0000` | 0 |
| 20 | Ra3 | a6a3 | 28 | 4 | [77,81) | `0010` | 2 |
| 28 | c6 | c7c6 | 23 | 4 | [109,113) | `1000` | 8 |
| 29 | Ba3 | b4a3 | 25 | 4 | [113,117) | `0000` | 0 |
| 30 | Nc5 | e6c5 | 27 | 4 | [117,121) | `1110` | 14 |
| 31 | Qxb1 | d1b1 | 24 | 4 | [121,125) | `1010` | 10 |
| 32 | Nb3 | c5b3 | 23 | 4 | [125,129) | `0100` | 4 |
| 33 | Nf3 | g1f3 | 32 | 5 | [129,134) | `11010` | 26 |
| 43 | f3 | f2f3 | 22 | 4 | [172,176) | `1110` | 14 |
| 44 | a2 | a3a2 | 24 | 4 | [176,180) | `0000` | 0 |
| 45 | Qa1 | b1a1 | 21 | 4 | [180,184) | `0000` | 0 |
| 46 | Nxa1 | b3a1 | 23 | 4 | [184,188) | `0000` | 0 |
| 47 | c3 | c2c3 | 14 | 3 | [188,191) | `000` | 0 |
| 48 | Nb3 | a1b3 | 19 | 4 | [191,195) | `0000` | 0 |
| 49 | c4 | c3c4 | 13 | 3 | [195,198) | `000` | 0 |
| 50 | a1=B | a2a1b | 27 | 4 | [198,202) | `0000` | 0 |
| 51 | d4 | d2d4 | 13 | 3 | [202,205) | `010` | 2 |
| 52 | d6 | d7d6 | 25 | 4 | [205,209) | `1011` | 11 |
| 53 | c5 | c4c5 | 12 | 3 | [209,212) | `000` | 0 |
| 60 | h5 | h6h5 | 32 | 5 | [236,241) | `11110` | 30 |

- Key 1 spans [72,80). Take the last bit of ply 18, all of 19 and the first three of 20.
- The first letter R spans [120,128). Join the last bit of ply 30, all of 31 and the first three bits of 32. The result is `0 1010 010`, hex `52`.
- Age spans [176,208). Combine plies 44 through 51 with the high three bits of 52. This recovers the four-byte INT `00000015`. The last bit of 52 starts the checksum.
- Ply 60 carries four checksum bits and one zero padding bit. The inspector excludes padding from stored data spans.

## Scripted cursor test

Force widths 3, 0, 2 and 3 for the byte `00010101`. Consume `000`, an empty group, `10` and `101`. The forced move advances the board without advancing the cursor. This synthetic test isolates bit packing from chess positions.
