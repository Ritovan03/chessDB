# 01 · System architecture

Give the CLI and HTTP server one database engine. Storage sees PGN. Chess logic sees moves and bits. SQL operates on typed values.

[Roadmap](README.md) · Requires [00](00-project-foundation.md) · [PDF](../LichessDB_Research_and_Architecture.pdf) §§ 1–4, 7, 13

**Work areas** `src/cli/`, `src/sql/`, `src/records/`, `src/codec/` and `src/storage/`

## Proposed contract

```ts
type GameReference = { store: 'local' | 'lichess'; id: string }
type StoredGame = { pgn: string; reference?: GameReference }
interface GameStore {
  get(reference: GameReference): Promise<string>
  scan(): AsyncIterable<StoredGame>
}
type PageKey = { tableId: number, stream: 'data' | 'index', page: number }
type PageWrite = { key: PageKey, pgn: string }
interface LocalPageStore extends GameStore {
  commit(expectedTail: StoredGame | null, pages: PageWrite[]): Promise<GameReference[]>
}
interface PagePublisher {
  publish(page: PageWrite): Promise<GameReference>
}
```

```mermaid
flowchart LR
    Client --> Engine --> Records --> Codec --> PGN --> Store
```

## Implementation sequence

- [x] Define the page planner under `src/records/framing/`. Keep the move search under `src/codec/`. A commit extends the expected active page or creates a consecutive set of new pages. Compose them once per selected database at process startup.
- [x] Give each engine a single writer queue and an immutable current read snapshot. Capture a snapshot per statement.
- [x] Use a memory store in tests that accepts PGN only. Retain scan results without stable IDs as snapshot-local references.
- [x] Separate prefix recognition from complete frame validation. Make derived metadata, cached PGNs and traces disposable.
- [x] Decide how to surface unsupported protocol, invalid data, missing storage and uncertain write outcomes before exposing HTTP.

## Worked case

An INSERT enters through the CLI today and HTTP later. Both callers await the same append and verification path. Reopening against a new store instance must depend only on the PGN collection.

## Deterministic checks

- Exercise shared scan and retrieval. Separately test conditional local extension, stale-writer rejection and explicit remote snapshot publication.
- Run the codec with no account or filesystem. Check that engine imports never reach React, Fastify or the CLI.

## Exit criteria

The local and future remote adapters can pass equivalent game data to one engine. Phases 02–09 can be developed without a browser.

## Engine contract in use

The process opens one `DatabaseEngine` with the selected `GameStore` and a `PageReader`. A local engine also receives a `PagePlacer` and a `LocalPageStore`. `read` captures a single immutable snapshot. `append` binds against the current snapshot inside the writer queue, then plans, verifies, commits and reads back the PGN before publishing the next snapshot. `rebuild` uses the same queue. A scan can retain a PGN under an opaque snapshot-local reference when the store has no stable locator. `PagePublisher` is a separate interface for explicit publication.

| Error code | Meaning |
| --- | --- |
| `UNSUPPORTED_PROTOCOL` | The prefix identifies an unsupported storage format |
| `INVALID_DATA` | A recognized game or planned page failed verification |
| `MISSING_GAME` | The adapter cannot retrieve the specified locator |
| `STORAGE_UNAVAILABLE` | The scan failed or the adapter confirmed the write stopped before publication |
| `STALE_WRITE` | The expected tail changed. Rebuild before binding the write again |
| `WRITE_UNCERTAIN` | Publication or read-back could not be confirmed. Rebuild and inspect state before retrying |

Phase 01 tests use in-memory stores and fixture implementations of the framing ports. Legal move search, record validation and complete page-chain recovery are implemented in Phases 03–06.

**References** [system overview](architecture/system-overview.md) · [write path](architecture/write-path.md) · [read path](architecture/read-path.md)

Next guide → [02-binary-serialization](02-binary-serialization.md)
