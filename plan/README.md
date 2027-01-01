# LichessDB development roadmap

[Repository guide](../README.md) · [Research PDF](../LichessDB_Research_and_Architecture.pdf) · [Milestone status](tracking/milestones.md) · [Acceptance checklist](tracking/acceptance-checklist.md)

The goal is a local SQL playground where a reader can click a value, see its exact chess moves and recover the database from exported games. A separate experiment evaluates Lichess as a remote store. This folder contains the design and implementation sequence. See the [milestone tracker](tracking/milestones.md) for implementation status and verification evidence.

**Start with [Phase 00](00-project-foundation.md).** For each phase read its prerequisites, follow the implementation checklist and save verification evidence in the milestone tracker. Keep changes in the listed repository work areas. Run `node scripts/verify-scaffold.mjs` from the repository root for the current scaffold check.

## How a table grows

Each table starts its own chess game. CREATE plays the first moves. Each INSERT, UPDATE or DELETE continues from the current position, choosing legal moves for the new data. SELECT replays or reads the validated results without playing a move. A **page** is one game. A **record** is one operation inside it, or one part of an oversized operation.

```text
Table 42     Page 1, one continuous game              Page 2, fresh board
             CREATE → INSERT → INSERT → INSERT   →    UPDATE → DELETE
Plies        1–87     88–134   135–182  183–239       1–62     63–83
```

These ranges come from [two replayed PGNs](examples/table-pages.md). They depend on the bytes and board history. See also the [Students walkthrough](examples/students.md). A new page starts only when continuing the current one cannot safely accommodate the next record. Splitting one oversized value across pages is a separate fallback.

The initial application targets [LDB2](architecture/protocol-v2.md). [LDB1](architecture/protocol-v1.md) retains the original isolated codec examples. This choice updates the PDF's one-game-per-row prototype while retaining its requirement that moves carry everything needed for recovery.

## Understand the design

| Question | Reference | Worked example |
|---|---|---|
| How does a SQL value become a legal game? | [Write path](architecture/write-path.md) | [INSERT to PGN](examples/insert-end-to-end.md) |
| How can SELECT find stored games? | [Read path](architecture/read-path.md) | [Filter, project and locate](examples/select-end-to-end.md) |
| How does a byte span moves? | [Wire format and codec](architecture/protocol-v2.md) | [Bit boundaries](examples/multi-move-encoding.md) |
| Can the moves recover bytes without tags? | [Safety and replay](04-game-safety-and-pgn.md) | [HELLO WORLD](examples/hello-world-roundtrip.md) |
| What survives a restart? | [Storage model](architecture/storage-model.md) | [Catalog reconstruction](examples/database-reconstruction.md) |
| How do updates and deletes work? | [SQL subset](architecture/sql-support.md) | [Row history](examples/update-and-delete.md) |
| How does a result cell select moves? | [UI interactions](architecture/ui-interactions.md) | [Versioned API](architecture/api-contracts.md) |
| What if one game is too short? | [Compression and chunking](13-compression-and-chunking.md) | [Multipart recovery](examples/multi-game-record.md) |

## Phase guides

| Phase | Implementation guide | Completion target |
|---|---|---|
| 00 | [Project foundation](00-project-foundation.md) | Reproducible TypeScript and test setup |
| 01 | [System architecture](01-system-architecture.md) | Shared CLI and server engine boundaries |
| 02 | [Binary serialization](02-binary-serialization.md) | Typed bytes and field ranges |
| 03 | [Bitstream and move codec](03-bitstream-and-move-codec.md) | HELLO WORLD and variable-width choices |
| 04 | [Game safety and PGN](04-game-safety-and-pgn.md) | Legal replay, bounded search and padding |
| 05 | [Record framing and integrity](05-record-framing-and-integrity.md) | Multiple verified records per legal game |
| 06 | [Local storage and discovery](06-local-storage-and-discovery.md) | Atomic page extension, rollover and cold scan |
| 07 | [Catalog and schema management](07-catalog-and-schema-management.md) | Table names and schemas recovered from games |
| 08 | [SQL engine and query execution](08-sql-engine-and-query-execution.md) | CREATE, INSERT and filtered SELECT |
| 09 | [Versioning and recovery](09-versioning-and-recovery.md) | UPDATE, DELETE and reliable rebuild |
| 10 | [Backend API](10-backend-api.md) | Local HTTP routes and versioned references |
| 11 | [Frontend and move visualization](11-frontend-and-move-visualization.md) | Clickable SQL results and chessboard replay |
| 12 | [Lichess integration](12-lichess-integration.md) | Opt-in remote feasibility assessment |
| 13 | [Compression and chunking](13-compression-and-chunking.md) | Large rows and block-level provenance |
| 14 | [Indexing and query optimization](14-indexing-and-query-optimization.md) | Verified secondary equality lookup |
| 15 | [Testing and benchmarks](15-testing-and-benchmarks.md) | Measured capacity, cost and correctness |
| 16 | [Reliability and security](16-reliability-and-security.md) | Fault recovery and data boundaries |
| 17 | [Release and demo](17-release-and-demo.md) | Repeatable research demonstration |

The [dependency map](tracking/dependencies.md) shows where work can branch. Phase 11 is the first complete local demo. Phase 12 can record a limitation while the local track continues.

## Where future work belongs

Follow the [repository ownership map](architecture/system-overview.md). The existing `src/` tree owns the engine and CLI. Keep reusable tests in `tests/`, measured workloads in `benchmarks/`, runnable samples in `examples/` and tested specifications in `docs/`. The proposed `src/api/` and `web/` additions begin only in phases 10 and 11. Planning examples here are Markdown references.

- [Architecture decisions](decisions/README.md) explain design choices and their tradeoffs.
- [Requirements traceability](tracking/requirements-traceability.md) maps all 19 PDF sections and the additional UI requirements.
- [Risk register](tracking/risk-register.md) lists detection methods, fallback behavior and responsible phases.
- [Research questions](tracking/research-questions.md) separates experiments from observed behavior.

## Scope of v1

One writer owns a local directory. Opt-in Lichess publishing stores immutable page snapshots for remote reads and restoration. Default to exact, uncompressed field tracing. Keep network tests opt-in. Defer multiple writers, distributed transactions, joins, schema migrations and engine-guided move selection until the local protocol and recovery behavior are established.
