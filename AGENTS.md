# LichessDB repository guidance

Read [README.md](README.md) for the repository map and milestones. Consult the [architecture document](LichessDB_Research_and_Architecture.pdf) for the proposed design and record protocol.

## Architecture

- Keep the move codec local and deterministic. A record's legal move sequence must carry enough information to discover, classify, decode, and validate it after stripping PGN headers and comments.
- Keep Lichess import, export, and discovery in the storage layer. SQL executes locally. Treat a Lichess game ID as a physical locator and use the encoded table and row IDs for logical identity.
- Derive the catalog and current row state from stored records. Keep caches disposable and rebuildable. Resolve updates through append-only versions and deletes through tombstones.
- Start with the local byte round trip, then add framing, PGN compatibility, remote storage, and scan-based CRUD. Add chunking and secondary indexes when the relevant milestones need them.

## Verification

Run `node scripts/verify-scaffold.mjs` to check the scaffold in a Git checkout. The repository currently has no runtime test suite.

- Add fixed, offline tests with each implemented milestone. For codec changes, assert exact byte recovery, deterministic move ordering, decoding after PGN metadata is stripped, and behavior around forced moves and terminal positions. Add a frozen PGN-to-bytes fixture once the wire format is defined so matching encoder and decoder bugs cannot hide protocol drift.
- For framing and storage changes, cover malformed frames and discovery from movetext. Mock HTTP for repeatable tests. Keep live Lichess round trips opt-in and use non-sensitive demo data.
- For SQL changes, verify CRUD and rebuild against the same stored games, including how the latest valid version and tombstones affect query results.

## Code Review Rules

- Flag changes that make decoding depend on PGN metadata, Lichess connectivity, or local cache state.
- Flag changes that alter decoding of existing records without a protocol compatibility path.
- Flag rebuild or query logic that can return an older version of a row after a newer valid version or tombstone exists.
