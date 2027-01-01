# 01 · System architecture

Give the CLI and HTTP server one database engine. Storage sees PGN. Chess logic sees moves and bits. SQL operates on typed values.

[Roadmap](README.md) · Requires [00](00-project-foundation.md) · [PDF](../LichessDB_Research_and_Architecture.pdf) §§ 1–4, 7, 13

**Work areas** `src/cli/`, `src/sql/`, `src/records/`, `src/codec/` and `src/storage/`

## Proposed contract

```ts
type GameReference = { store: 'local' | 'lichess'; id: string }
type StoredGame = { pgn: string; reference?: GameReference }
interface GameStore {
  append(pgn: string): Promise<GameReference>
  get(reference: GameReference): Promise<string>
  scan(): AsyncIterable<StoredGame>
}
```

```mermaid
flowchart LR
    Client --> Engine --> Records --> Codec --> PGN --> Store
```

## Implementation sequence

- [ ] Define the boundaries and structured errors in the owning modules. Compose them once per selected database at process startup.
- [ ] Give each engine a single writer queue and an immutable current read snapshot. Capture a snapshot per statement.
- [ ] Use a memory store in tests that accepts PGN only. Retain scan results without stable IDs as snapshot-local references.
- [ ] Separate prefix recognition from complete frame validation. Make derived metadata, cached PGNs and traces disposable.
- [ ] Decide how to surface unsupported protocol, invalid data, missing storage and uncertain write outcomes before exposing HTTP.

## Worked case

An INSERT enters through the CLI today and HTTP later. Both callers await the same append and verification path. Reopening against a new store instance must depend only on the PGN collection.

## Deterministic checks

- Exercise store append, scan and retrieval through a shared contract test.
- Run the codec with no account or filesystem. Check that engine imports never reach React, Fastify or the CLI.

## Exit criteria

The local and future remote adapters can pass equivalent game data to one engine. Phases 02–09 can be developed without a browser.

**References** [system overview](architecture/system-overview.md) · [write path](architecture/write-path.md) · [read path](architecture/read-path.md)

Next guide → [02-binary-serialization](02-binary-serialization.md)
