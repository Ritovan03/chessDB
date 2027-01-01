# One row across several games

[Roadmap](../README.md) · [Multipart protocol](../architecture/protocol-v1.md)

This arithmetic example assumes a 70-byte raw payload and a feasible 32-byte segment size. Actual capacity depends on replay. The implementation must preflight each frame with its final header.

| Part | Logical byte interval | Data bytes | Common metadata |
|---:|---|---:|---|
| 0 | [0,32) | 32 | Table 42, key 9, version 1, count 3 |
| 1 | [32,64) | 32 | Same identity and whole CRC |
| 2 | [64,70) | 6 | Same identity and whole CRC |

Each frame has a separate CRC. Use the multipart flag and original length 70. Verify the parts individually, then validate the assembled bytes before exposing a row.

## Field lookup

Suppose a field spans payload bytes [28,38). Highlight the last four payload bytes in part 0 and the first six in part 1. With a 19-byte header in each frame, those intervals are [376,408) bits in game 0 and [152,200) in game 1. Match them against each game's own ply trace.

## Interrupted write

Arrival order 2, 0, 0, 1 yields one complete object if both copies of part 0 match. Before part 1 arrives the assembly is incomplete. A conflicting duplicate is a recovery error. A retry compares existing verified parts to the original intended plan and appends only missing ones.

For compressed data split the compressed bytes after compressing the complete payload. Reassemble before inflation. Display whole-block provenance instead of assigning compressed bits to individual values.
