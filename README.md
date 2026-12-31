# LichessDB

LichessDB is a proposed Node.js and TypeScript database that stores records in legal chess move sequences. PGN carries those moves between the application and Lichess. SQL runs locally, and the moves alone must be sufficient to discover, classify, decode, and validate records after PGN headers and comments are stripped.

The [research and architecture document](LichessDB_Research_and_Architecture.pdf) describes the design. This repository currently contains the project scaffold.

## Repository layout

| Path | Planned responsibility |
| --- | --- |
| `src/cli/` | Local entry point for submitting SQL and running demos. |
| `src/sql/` | Parse and validate the supported SQL subset, then execute statements against decoded records. |
| `src/catalog/` | Manage table IDs and schemas, apply catalog events, and rebuild the catalog from discovered records. |
| `src/records/` | Serialize typed values, frame and compress payloads, reassemble chunks, and resolve row versions and tombstones. |
| `src/codec/` | Pack bits, order legal moves deterministically, handle game termination, and build or replay PGN. This layer works locally with bytes and PGN. |
| `src/storage/` | Import and export games through Lichess, discover records by decoding move prefixes, and maintain a disposable cache that can be rebuilt from scans. |
| `src/indexing/` | Represent secondary index entries as move-encoded records and recover indexes from authoritative row versions. |
| `tests/` | Unit, integration, and end-to-end tests with PGN, record, and SQL fixtures. |
| `docs/` | Protocol specification, supported SQL syntax, and Lichess integration notes. |
| `examples/` | Sample PGNs and SQL walkthroughs. |
| `scripts/` | Development and proof-of-concept utilities. |
| `benchmarks/` | Measure usable bytes per game and compare full scans with indexed queries. |

## Prototype milestones

1. Encode and decode arbitrary bytes locally with exact round-trip recovery.
2. Add the versioned record frame, including logical IDs, payload length, and checksum.
3. Ensure the move encoder can finish its payload without premature game termination.
4. Verify that a locally generated PGN preserves the move sequence after parsing, including with custom metadata removed.
5. Import and export a single demo PGN through Lichess and verify exact payload recovery.
6. Discover imported records by move prefix and rebuild the catalog and current row state.
7. Implement the initial SQL CRUD subset with scan-based reads, append-only updates, and tombstones.
8. Store a secondary index in encoded games and compare indexed lookups with full scans.

Start with one game per row. Chunking is reserved for payloads that outgrow a single game.

## Development checks

Run `node scripts/verify-scaffold.mjs` from a Git checkout to verify that the scaffold's top-level directories have tracked files and that tracked `.gitkeep` files are empty. The check runs offline with Node.js and Git.

For failed GitHub Actions checks on a pull request, the repo includes the [OpenAI `gh-fix-ci` skill](https://github.com/openai/skills/tree/49f948faa9258a0c61caceaf225e179651397431/skills/.curated/gh-fix-ci). Its log inspection requires Python and an authenticated GitHub CLI.

Use `$impeccable` for UI design, accessibility reviews, and visual polish. The repo includes the standalone Codex skill. [Impeccable source](https://github.com/pbakaus/impeccable/tree/98b3a9d307d5e2477bac5fba66b557c8728bf3ad/.agents/skills/impeccable)

Use `$ponytail` for focused implementation and refactoring across the frontend and backend. [Ponytail source](https://github.com/DietrichGebert/ponytail/tree/c01848810e995f356b91dfcf5d1d24fa8c5dda67/skills/ponytail)
