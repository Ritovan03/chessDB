# Local SQL

Use Node.js 22.18.0, run `npm ci`, and build with `npm run build`. The CLI takes one SQL statement per invocation. It opens and closes the named local namespace for each call.

```sh
npm run sql -- --data-dir data/demo "CREATE TABLE users (id INT PRIMARY KEY, name TEXT, age INT)"
npm run sql -- --data-dir data/demo "INSERT INTO users VALUES (1, 'Ritovan', 21)"
npm run sql -- --data-dir data/demo "SELECT name FROM users WHERE age = 21"
```

`LICHESSDB_DATA_DIR` selects the default directory when no `--data-dir` is supplied. The CLI prints one JSON result on success. The example SELECT returns the projected text and the exact logical row version.

```json
{
  "columns": ["name"],
  "rows": [{"values": ["Ritovan"], "source": {"tableId": 1, "rowId": 1, "version": 1}}],
  "affected": 0
}
```

| Statement | Supported syntax |
| --- | --- |
| CREATE TABLE | Ordered INT, TEXT and BOOLEAN columns with one inline INT primary key |
| INSERT | One VALUES tuple containing every column exactly once |
| SELECT | One table, * or distinct named columns, optional WHERE with comparisons, AND, OR and parentheses |
| UPDATE | Literal assignments to non-key columns, with exact equality on a single primary key |
| DELETE | Exact equality on a single primary key |
| DROP TABLE | One active table name |

Use simple unquoted identifiers. Names are case-insensitive, and TEXT contents are case-sensitive. TEXT comparisons use the order of UTF-8 bytes. Strings use single quotes and accept doubled apostrophes and MySQL backslash escapes. BOOLEAN comparisons support equality and inequality. Integers are signed decimal INT32 values, and primary keys are nonnegative. UPDATE or DELETE on an absent key affects zero rows. Successful row writes return one affected row and its new source. CREATE and DROP report zero affected rows.

Use `CREATE INDEX by_age ON users (age)` to build one secondary index per table. Reissue the same statement to refresh stale coverage after row mutations. The snapshot lives on a separate move-encoded index chain. Key equality can use the primary key directly. A verified secondary snapshot can answer equality on its indexed column.

The engine rebuilds the catalog and current rows from PGN when opening the namespace. Updates append complete row versions, and DELETE appends a tombstone. Reinserting that key continues its version sequence. DROP closes the old table, so recreating its name allocates a fresh table ID. Historical versions stay attached to the original ID and retain their page, record ordinal, and ply range.

From TypeScript, call `engine.execute(sql)` on a database opened with `openLocalDatabase`. Use `engine.read(({ database }) => database.history(tableId, rowId))` to inspect historical versions newest first. After `WRITE_UNCERTAIN`, call `engine.rebuild()` and inspect `engine.status().reconciliation` before retrying. The engine compares verified storage with the previous tail and the exact intended append.

See the [starter queries](starter-queries.md), [complete sample](../../examples/sql/users.sql), and [local PGN recovery](../protocol/pgn-storage.md).
