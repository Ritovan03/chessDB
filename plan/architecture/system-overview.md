# System overview and repository ownership

[Roadmap](../README.md) · [Source design](../../LichessDB_Research_and_Architecture.pdf) §§ 1–4, 13

One Node.js process serves a local writable database or a read-only view of a published collection. Each table has a current chess game. Writes extend its exact UCI history until a new page is needed. [LDB2](protocol-v2.md) defines the move boundaries. A user runs a CLI command or works in a local React playground. Both reach the same TypeScript engine.

```mermaid
flowchart TD
    Web[React playground] --> HTTP[Fastify]
    CLI --> Engine
    HTTP --> Engine
    Engine --> SQL[Parser and executor]
    SQL --> Snapshot[Catalog and current rows]
    SQL --> Records[Typed records and frames]
    Records --> Planner[Continue page or roll over]
    Planner --> Codec[Bitstream and legal moves]
    Codec --> PGN
    PGN --> Store[Page store]
    Store --> Local[Local PGN directory]
    Store --> Lichess[Optional Lichess imports]
    Store --> Discovery
    Discovery --> Snapshot
    Records --> Trace
    Codec --> Trace
    Trace --> HTTP
```

## Ownership and dependencies

| Existing home | Owns | Boundary |
|---|---|---|
| `src/cli/` | Process arguments, local configuration, output | Invoke the engine like any other client |
| `src/sql/parser/` and `src/sql/executor/` | Validated statements and query plans | Bind logical IDs through catalog |
| `src/catalog/schema/` and `src/catalog/rebuild/` | Definitions and reconstructed schema map | Resolve event order independently of file order |
| `src/records/` | Typed bytes, framing, versions, compression, chunks | PGN-independent data contracts |
| `src/codec/` | Bits, moves, terminal checks, PGN and move spans | No network, account, schema or cache dependency |
| `src/storage/` | Local adapter, Lichess adapter, discovery and cache | Persist games and expose scans |
| `src/indexing/` | Secondary entries and repair | Derived data confirmed against current rows |
| `tests/` | Unit, integration, end-to-end and fixture evidence | No live traffic in CI |
| `benchmarks/` | Capacity and query experiments | Keep generated results separate |
| `docs/` and `examples/` | Tested reference and runnable examples as phases land | This plan tracks intended behavior |

Only add `src/api/` at phase 10 and `web/` at phase 11. Keep the root package responsible for the CLI, engine and server. Use a private npm workspace for Vite. Shared JSON types belong at the HTTP boundary. The browser consumes trace results and does no second encoding.

## Consistency model

Capture one immutable snapshot for each statement. Run mutations through one writer queue, rechecking constraints inside the queue. An acknowledged SQL mutation is durable in local PGNs. Uncertain local publication pauses mutations pending reconciliation. Explicit remote publication snapshots a verified page prefix. Track pending exports separately from local commits. Invalidate derived results after publication. Each read result carries its own logical version. A later click must inspect that version even after further writes.

Follow the [write path](write-path.md), [read path](read-path.md) and [storage states](storage-model.md).
