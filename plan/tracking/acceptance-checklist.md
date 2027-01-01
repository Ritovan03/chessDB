# Acceptance checklist

[Roadmap](../README.md) · [Milestones](milestones.md)

## Offline checks by feature

The aggregate `npm run verify` runs the scaffold check, typechecks, offline engine and adapter tests, and builds the workbench. After the build, run `npm run verify:e2e` for the browser checks. `npm run verify:lichess` runs the mocked remote adapter tests.

| Planned script | Pass condition |
|---|---|
| `verify:scaffold` | Existing tracked directories and empty placeholders pass |
| `verify:serialization` | Supported typed values and byte spans round-trip exactly |
| `verify:bits` | All byte values and scripted variable widths recover correctly |
| `verify:codec` | Successful encodes recover exact bytes. Capacity failures are explicit |
| `verify:legality` | Eligible choices, forced plies, promotions and terminal checks agree |
| `verify:pgn` | Standalone PGN replay preserves UCI history |
| `verify:protocol` | Fixed frames, checksums, malformed lengths and versions behave consistently |
| `verify:metadata` | Header-free mainlines recover the same bytes |
| `verify:pages` | Extend an exact UCI prefix, validate each boundary and roll over only when needed |
| `verify:rebuild` | Shuffled, renamed games rebuild without caches |
| `verify:sql` | Valid statements match expected rows. Rejected writes append nothing |
| `verify:versions` | Highest complete version, delete, drop and conflict cases agree |
| `verify:trace` | Field, metadata and padding ranges cover the correct bits |
| `verify:chunks` | Missing or conflicting parts fail and complete assemblies match |
| `verify:indexes` | Equality results match scans before and after index repair |
| `verify:api` | Status codes, input validation and origin restrictions hold |
| `verify:e2e` | Browser selection, replay, errors and restart work offline |

## Shared-game gates

- [ ] Use [table 42](../examples/table-pages.md) to check that the opening remains identical after appending each row. Verify boundaries at 87, 134, 182 and 239 plies, including a promotion on Black's turn.
- [ ] Confirm the UPDATE opens a linked second game, the DELETE continues it and the oldest row remains inspectable. Reject a game missing one final ply.
- [ ] Run [Students](../examples/students.md) with an independent namespace. Interleave tables and reopen after each write. Verify their turns and histories remain independent.
- [ ] Simulate a dead end, forced choices, an exact capacity fit and a limit exhausted mid-search. A failed trial leaves every committed move intact. A whole record on a fresh board takes priority over splitting.
- [ ] Test stale local writes, interrupted replacements, a missing page, overlapping remote snapshots, a branch and an out-of-order multipart publication.
- [ ] Compare the original LDB1 examples against their independent decoder. Reject an accidental mix of writable formats.

## Local demonstration

Start with a fresh namespace. Submit each statement separately.

```sql
CREATE TABLE users (id INT PRIMARY KEY, name TEXT, age INT);
INSERT INTO users VALUES (1, 'Ritovan', 21);
INSERT INTO users VALUES (2, 'Alice', 24);
INSERT INTO users VALUES (3, 'Bob', 21);
SELECT name FROM users WHERE age = 21;
```

- [ ] Verify Ritovan and Bob. Inspect the first page's catalog and subsequent rows and select Ritovan in a projection that omits id.
- [ ] Walk the board both ways, select a move and inspect the exact contributing bits. Use the [table 42 fixture](../examples/table-pages.md) when testing fixed ply numbers.
- [ ] Export the complete page chain, remove headers and comments, and recover the original values. Confirm SELECT preserves game bytes.

```sql
UPDATE users SET age = 22 WHERE id = 1;
DELETE FROM users WHERE id = 2;
SELECT name FROM users WHERE age = 21;
```

- [ ] Verify only Bob matches. Inspect the old and current age of id 1 and the tombstone for id 2.
- [ ] Reopen a fresh local database using only a copy of the games. Verify schema, active rows, versions and query results.
- [ ] Run the offline checks and note the commit, dependency versions and command results.
- [ ] Record the [remote assessment](research-questions.md) separately. Live success is required only for a claim of remote compatibility.
- [ ] Link benchmark results, known limits and recovery instructions in the release notes.
