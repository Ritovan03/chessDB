# One row across several games

[Roadmap](../README.md) · [Multipart protocol](../architecture/protocol-v2.md)

This arithmetic example assumes a 64-byte raw payload and a feasible 16-byte segment size. Actual capacity depends on replay. The implementation must preflight each frame with its final header.

| Part | Logical byte interval | Data bytes | Common metadata |
|---:|---|---:|---|
| 0 | [0,16) | 16 | Table 42, key 9, version 1, count 4 |
| 1 | [16,32) | 16 | Same identity and whole CRC |
| 2 | [32,48) | 16 | Same identity and whole CRC |
| 3 | [48,64) | 16 | Same identity and whole CRC |

Assume a whole record and then a 32-byte split failed. Try four fresh consecutive pages with 16-byte parts. Each starts with a linked prefix. Set the multipart flag and original length 64. Validate every frame and then the assembled payload. A later row may extend the final page.

## Field lookup

Suppose a field spans payload bytes [28,38). Highlight the last four payload bytes in part 1 and the first six in part 2. With one-byte uvars the first segment on each page has a ten-byte page prefix, eight header bytes and five extra bytes for length and whole CRC. The intervals are [280,312) in part 1 and [184,232) in part 2. Match them against each game's own ply trace.

## Interrupted write

Remote page arrival order 2, 0, 3, 0, 1 yields one complete object if both copies of the page containing part 0 match and the links validate. Locally publish the entire staged batch in one rename. Before part 1 arrives the assembly is incomplete. A conflicting duplicate is a recovery error. A retry compares existing verified parts to the original intended plan and appends only missing ones.

For compressed data split the compressed bytes after compressing the complete payload. Reassemble before inflation. Display whole-block provenance instead of assigning compressed bits to individual values.
