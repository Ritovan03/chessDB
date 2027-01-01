# Acceptance checklist

[Roadmap](../README.md) · [Milestones](milestones.md)

## Offline checks by feature

Only `node scripts/verify-scaffold.mjs` exists today. The names below are planned npm commands. Implement each with its feature and include it in `npm run verify`. Reuse the same tests for focused and aggregate runs.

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
| `verify:rebuild` | Shuffled, renamed games rebuild without caches |
| `verify:sql` | Valid statements match expected rows. Rejected writes append nothing |
| `verify:versions` | Highest complete version, delete, drop and conflict cases agree |
| `verify:trace` | Field, metadata and padding ranges cover the correct bits |
| `verify:chunks` | Missing or conflicting parts fail and complete assemblies match |
| `verify:indexes` | Equality results match scans before and after index repair |
| `verify:api` | Status codes, input validation and origin restrictions hold |
| `verify:e2e` | Browser selection, replay, errors and restart work offline |

## Local demonstration

Start with a fresh namespace. Submit each statement separately.

```sql
CREATE TABLE users (id INT PRIMARY KEY, name TEXT, age INT);
INSERT INTO users VALUES (1, 'Ritovan', 21);
INSERT INTO users VALUES (2, 'Alice', 24);
INSERT INTO users VALUES (3, 'Bob', 21);
SELECT name FROM users WHERE age = 21;
```

- [ ] Verify Ritovan and Bob. Inspect the schema game and select Ritovan in a projection that omits id.
- [ ] Walk the board both ways, select a move and inspect the exact contributing bits. Use the [table 42 fixture](../examples/multi-move-encoding.md) when testing fixed ply numbers.
- [ ] Export the catalog and row, remove headers and comments, and recover the original values.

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
