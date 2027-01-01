# Milestones and evidence

[Roadmap](../README.md) · [Dependencies](dependencies.md) · [Acceptance](acceptance-checklist.md)

The roadmap is documentation. Every runtime milestone starts as planned. Change status to in progress when work starts, blocked if a prerequisite fails, and verified only with a commit, reproducible command and observed result. For the optional live experiment, record the verdict separately.

| Phase | Required result | Status | Evidence |
|---|---|---|---|
| [00](../00-project-foundation.md) | Clean offline build | In progress | Clean offline install from the lockfile on Windows with Node 22.18.0 and npm 10.9.3. `npm run verify` passed twice with 79 tests. Linux is configured in pull-request CI. |
| [01](../01-system-architecture.md) | One engine contract | In progress | `npm test` passed the shared engine suite with 15 tests covering PGN retrieval, snapshot capture, writer ordering, rollover, stale writes, and reconciliation. The built engine imports only workspace modules outside the CLI. |
| [02](../02-binary-serialization.md) | Exact typed bytes | In progress | `npm run verify:serialization` passed 53 tests. The INSERT vector occupied 12 bytes, and 600 seeded cases exercised uvar and row round trips. |
| [03](../03-bitstream-and-move-codec.md) | Raw byte recovery | In progress | `npm run verify` recovered all 11 HELLO WORLD bytes in 21 baseline plies and exhausted the 256 byte values across scripted widths. |
| [04](../04-game-safety-and-pgn.md) | Legal PGN replay | In progress | `npm run verify` passed forced-move, terminal-position, alternate-branch rollback and header-free replay checks. |
| [05](../05-record-framing-and-integrity.md) | Multiple checked records on one board | In progress | `npm run verify` recovered six checked records from the two frozen LDB2 games, and matched the standalone preview, catalog and row byte vectors. |
| [06](../06-local-storage-and-discovery.md) | Atomic page extension, rollover and cold scan | In progress | `npm run verify` passed all 128 tests on Windows, including restart, rollover, stale writes, publication failure, forks and recovery from mixed exports. |
| [07](../07-catalog-and-schema-management.md) | Rebuilt table bindings | In progress | The frozen catalog re-encodes to the exact documented bytes. Recovery binds out-of-order continuations and retains dropped schemas by ID. |
| [08](../08-sql-engine-and-query-execution.md) | Filtered SELECT | In progress | `npm run verify` exercises the three-row fixture and checks that invalid SQL and reads preserve the PGN bytes. A built CLI smoke test ran CREATE, INSERT, SELECT and DELETE in separate processes. |
| [09](../09-versioning-and-recovery.md) | Recovered CRUD history | In progress | `npm run verify` passed all 196 tests on Windows. The suite covers queued updates, tombstones, reinsertion, table recreation, corrupt newer records and reconciliation after an unconfirmed write. |
| [10](../10-backend-api.md) | Versioned HTTP results | In progress | `npm run verify:api` is included in the 209-test offline verification. Injection checks historical pages, request limits, origin validation, read-only previews and uncertain writes. |
| [11](../11-frontend-and-move-visualization.md) | Local visual demo | In progress | `npm run verify:e2e` passed on Windows with Edge. The tests inspect a projected value across versions, step by keyboard, rebuild, check a 390 px viewport and discard a stale trace request. |
| [12](../12-lichess-integration.md) | Snapshot publication and recovery verdict | In progress | `npm run verify:lichess` is included in offline verification. Live compatibility is unverified. See the [experiment verdict](../../docs/lichess/experiment.md). |
| [13](../13-compression-and-chunking.md) | Complete multipart recovery | In progress | Offline tests recover a raw multipart UPDATE after reopen, trace its first and last parts, reject incomplete recovery and check compressed block provenance. The original frozen PGNs still decode exactly. |
| [14](../14-indexing-and-query-optimization.md) | Indexed and scan parity | In progress | Offline checks cover stale coverage after writes, tombstones and refresh. The 10-row query smoke workload visited one candidate through the index and ten through the scan. |
| [15](../15-testing-and-benchmarks.md) | Reproducible measurements | In progress | `npm run verify` passed 209 tests on Windows. Capacity and query smoke runs generated JSON. The full 30-trial matrix and Linux CI results are pending. See [benchmark commands and results](../../benchmarks/README.md). |
| [16](../16-reliability-and-security.md) | Recovery under faults | Planned | — |
| [17](../17-release-and-demo.md) | Clean-clone walkthrough | Planned | — |

## Demonstration checkpoints

- **First byte proof, 03–05.** Compare a known message, legal game and header-free replay against independently recorded bytes.
- **First growing game, 05–06.** Verify [table 42](../examples/table-pages.md) across both games, including an INSERT that begins with Black, and exercise failed extension without mutating the prefix.
- **First recoverable database, 06–09.** Run SQL, reopen with empty cache and compare live rows and historical versions.
- **First user demo, 10–11.** Click a projected value, inspect its source game, then navigate from a move back to bits and fields.
- **Research assessment, 12–16.** Record remote limitations, large-row behavior, index correctness and measured performance.
- **Release, 17.** Reproduce the walkthrough and document the exact supported subset.
