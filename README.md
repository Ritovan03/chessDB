# LichessDB

LichessDB is a proposed Node.js and TypeScript database that stores records in legal chess move sequences. PGN carries those moves between the application and Lichess. SQL runs locally, and the moves alone must be sufficient to discover, classify, decode, and validate records after PGN headers and comments are stripped.

The [research and architecture document](LichessDB_Research_and_Architecture.pdf) describes the design. The repository implements the shared engine and storage contracts and [typed row serialization](docs/protocol/row-payload.md).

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
5. Extend the current game with verified records and recover linked pages after restart.
6. Run local SQL CRUD and inspect the legal turns behind a selected value.
7. Test opt-in Lichess snapshot publication, export and discovery.
8. Handle oversized records and compare secondary index lookups with full scans.

[The roadmap](plan/README.md) uses one growing chess game per active table page. CREATE encodes the schema. Later writes extend the same legal mainline, preserving previous moves. When a record cannot fit safely, continue on a linked game from the initial position. [See three inserts in one game](plan/examples/table-pages.md).

## Development checks

Use Node.js 22.18.0 and npm. Run `npm ci` from the repository root to install locked dependencies and activate Husky, then `npm run verify` to check the scaffold, types, offline tests and build. Run `npm run verify:serialization` to check the fixed byte vectors, field spans and seeded round trips independently.

### Commits and pull requests

Use `type(scope): short description` for commit subjects and PR titles. The scope is optional and uses lowercase letters or digits with optional hyphens or slashes. Add `!` before the colon for a breaking change. Keep the subject or title to 72 characters.

Use one of `feat`, `fix`, `docs`, `refactor`, `test`, `build`, `ci`, `chore`, `perf`, `style`, or `revert`.

- Commit subject example: `docs(plan): describe page rollover`
- PR title example: `feat(codec): encode several records per game`

Husky checks the first line of the commit message. GitHub Actions checks PR titles when a PR opens, changes, or receives a push. To make the title check a merge requirement, require **Validate PR title** in the branch rules.

Use `$commit` for [local commits](.agents/skills/commit/SKILL.md) and `$commit-and-open-pr` when you want to [open a pull request](.agents/skills/commit-and-open-pr/SKILL.md).

Run `node scripts/verify-scaffold.mjs` from a Git checkout to verify that the scaffold's top-level directories have tracked files and that tracked `.gitkeep` files are empty. The check runs offline with Node.js and Git.

For failed GitHub Actions checks on a pull request, the repo includes the [OpenAI `gh-fix-ci` skill](https://github.com/openai/skills/tree/49f948faa9258a0c61caceaf225e179651397431/skills/.curated/gh-fix-ci). Its log inspection requires Python and an authenticated GitHub CLI.

Use `$impeccable` for UI design, accessibility reviews, and visual polish. The repo includes the standalone Codex skill. [Impeccable source](https://github.com/pbakaus/impeccable/tree/98b3a9d307d5e2477bac5fba66b557c8728bf3ad/.agents/skills/impeccable)

Use `$ponytail` for focused implementation and refactoring across the frontend and backend. [Ponytail source](https://github.com/DietrichGebert/ponytail/tree/c01848810e995f356b91dfcf5d1d24fa8c5dda67/skills/ponytail)
