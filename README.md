# LichessDB

A SQL database that keeps your rows in legal chess games. Creating `users (id, name, age)` takes 87 moves and ends with `44. c4`. Eleven bytes of `HELLO WORLD` take 56 plies. That is the storage engine.

It is a slow database that checks its work. A bad checksum, an illegal move, or a torn-off suffix is an error. The engine will not hand you an older row and call it current. Use made-up data. A person who can edit the folder can delete a game.

SQLite stores this table in a few pages. LichessDB stores it as a game, and then, when the board runs out, as another game.

| | SQLite | LichessDB |
| --- | --- | --- |
| Where a row lives | a page in a file | a span of plies in a PGN |
| `CREATE TABLE` | one write | 87 plies |
| One `INSERT` | microseconds | about 47 plies, sometimes in check, sometimes after a promotion |
| `SELECT` | whatever index you built | replay every move, then play none |
| `UPDATE` / `DELETE` | rewrite the row | append another version, or a tombstone, and keep the old moves |
| Full | a bigger file | a fresh board, linked by the previous checksum |
| Crash | a journal | one writer, and a lock you may clear only after that process is gone |

The figures are the [table 42 replay](plan/examples/table-pages.md). `SELECT` is the fast path, which here means it consumes zero turns.

```text
Table 42     Page 1, one continuous game              Page 2, fresh board
             CREATE → INSERT → INSERT → INSERT   →    UPDATE → DELETE
Plies        1–87     88–134   135–182  183–239       1–62     63–83
```

## Run a statement

Node.js 22.18.0. One statement per invocation. The directory fills up with games.

```sh
npm ci
npm run build
npm run sql -- --data-dir data/demo "CREATE TABLE users (id INT PRIMARY KEY, name TEXT, age INT)"
npm run sql -- --data-dir data/demo "INSERT INTO users VALUES (1, 'Ritovan', 21)"
npm run sql -- --data-dir data/demo "SELECT name FROM users WHERE age = 21"
```

`LICHESSDB_DATA_DIR` is the default when you skip `--data-dir`. Success prints one JSON object. The sample script is [examples/sql/users.sql](examples/sql/users.sql). Types, quoting, and the version a result points at are in [local SQL](docs/sql/local-sql.md).

| Statement | Accepted form |
| --- | --- |
| `CREATE TABLE` | `INT`, `TEXT`, `BOOLEAN`, in order, with one inline `INT` primary key |
| `INSERT` | one `VALUES` tuple, every column once |
| `SELECT` | one table, `*` or named columns, optional `WHERE` |
| `UPDATE` | literals on non-key columns, one primary key, equality only |
| `DELETE` | one primary key, equality only |
| `DROP TABLE` | one live table name |

Joins, migrations, and a second writer are absent on purpose. The [SQL subset](plan/architecture/sql-support.md) is the whole language.

## What an insert spends

1. Parse the statement against the catalog rebuilt from the games on disk.
2. Frame an [LDB2](plan/architecture/protocol-v2.md) record: kind, ids, version, payload, running CRC.
3. At each ply, list the legal moves that do not end the game, sort them by UCI, and let the next bits pick one. A forced move carries no bits. The record's last move may hold a few zero padding bits.
4. Stage the PGN and replace the published game in one step.
5. On the next open, ignore the filename, the tags, and the comments. Replay the moves.

A page stops at 240 plies. Each placement may search up to 4,096 candidates. The codec is local: bytes in, a legal mainline out, the same bytes back. [PGN storage](docs/protocol/pgn-storage.md) is the crash story.

## What works today

- Local games under `games/`, cold rebuild, page rollover, versions, and tombstones.
- The six statements above, from the CLI or `engine.execute`.
- Frozen fixtures, including the [HELLO WORLD](plan/examples/hello-world-roundtrip.md) mainline and both table-42 games.
- Checksums. A damaged tail fails the read.

Still on the [roadmap](plan/README.md): compression, secondary indexes, an HTTP API, a board you can click, and any real Lichess account. Status is the [milestone tracker](plan/tracking/milestones.md). Lichess has not been asked to host this. Do not point a writer at the live site.

## The tree

| Path | What it is |
| --- | --- |
| [`src/cli/`](src/cli/) | One SQL statement, a data directory, JSON out |
| [`src/sql/`](src/sql/) | The small parser and the one-writer executor |
| [`src/catalog/`](src/catalog/) | Schemas recovered from the games |
| [`src/records/`](src/records/) | Bytes, frames, page planning, versions |
| [`src/codec/`](src/codec/) | Bits, legal moves, PGN replay |
| [`src/storage/`](src/storage/) | The folder of games and the scan that trusts them |
| [`tests/`](tests/) | Offline tests and frozen PGN |
| [`docs/`](docs/) | The SQL contract and the storage notes |
| [`plan/`](plan/) | The design, the decisions, the worked games |
| [`examples/sql/`](examples/sql/) | The `users` script |

`src/indexing/`, `src/api/`, and `web/` are empty on purpose until those phases start.

| If you want the long version | |
| --- | --- |
| Why the moves are the record | [ADR-001](plan/decisions/ADR-001-move-native-storage.md) |
| One insert, move by move | [Write path](plan/architecture/write-path.md) |
| The wire format | [LDB2](plan/architecture/protocol-v2.md) |
| The paper this follows | [Research PDF](LichessDB_Research_and_Architecture.pdf) |

## Working here

`npm run verify` runs the scaffold check, the typecheck, the offline tests, and the build. No network. Narrower runs: `verify:serialization`, `verify:codec`, `verify:pgn`, `verify:protocol`, `verify:rebuild`, `verify:sql`.

Commit subjects and pull request titles are `type(scope): short description`, at most 72 characters. Types: `feat`, `fix`, `docs`, `refactor`, `test`, `build`, `ci`, `chore`, `perf`, `style`, `revert`. A breaking change puts `!` before the colon. Husky checks the first line. Actions checks the pull request title.

```text
docs(plan): describe page rollover
feat(codec): encode several records per game
```
