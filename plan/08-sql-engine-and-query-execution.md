# 08 · SQL engine and query execution

Turn a statement into a validated action on the current snapshot. Support CREATE TABLE, single-row INSERT and scan-based SELECT first.

[Roadmap](README.md) · Requires [07](07-catalog-and-schema-management.md) · [PDF](../LichessDB_Research_and_Architecture.pdf) §§ 4, 8, 12–13, 16–17

**Work areas** `src/sql/parser/`, `src/sql/executor/`, `src/cli/`, `tests/unit/sql/`, `tests/fixtures/sql/`, `tests/e2e/sql/`

## Proposed contract

```ts
type RowRef = { tableId: number, rowId: number, version: number }
type ResultRow = { values: Value[], source: RowRef }
type QueryResult = { columns: string[], rows: ResultRow[], affected: number }
declare function execute(sql: string): Promise<QueryResult>
```

```mermaid
flowchart LR
    SQL --> Parse --> Bind --> Plan --> Execute --> Project
```

## Implementation sequence

- [ ] Use node-sql-parser with the MySQL dialect. Translate the AST into a closed internal union. Explicitly reject unimplemented clauses, extra statements and unsupported expressions before any write.
- [ ] Resolve table and column names using the catalog. Type-check operands. Bind literal values without evaluating generated code.
- [ ] Route CREATE to catalog creation. Bind INSERT values to the schema, check key uniqueness inside the writer queue and append version 1 for a new key. Extend that table's latest game first. Return a capacity error only after a fresh-page attempt fails.
- [ ] Plan SELECT as a scan of the current table's logical rows, use typed predicate evaluation and project in requested order. Group reads by page and replay each required game once per snapshot. Keep source references even when the primary key is omitted.
- [ ] Expose the same engine to the CLI, supporting one statement per invocation and a persistent local data directory. Add SQL fixtures and sample statements under `examples/sql/`.

## Worked case

`SELECT name FROM users WHERE age = 21` binds age to the third column and returns only name. Keep the originating table ID, key and version with each row so the inspector can locate the exact game.

## Deterministic checks

- Run the three-row fixture. Expect Ritovan and Bob. Validate parentheses and AND/OR precedence against hand-computed results.
- Try unknown names, duplicate keys, invalid types, multiple statements and unsupported joins. Compare complete saved mainlines and versions before and after each failure. A changed page can leave the game count unchanged.
- Interleave two tables and verify independent active boards. Confirm SELECT consumes no plies.
- Compare CLI output to direct engine output for a projection excluding the primary key and for an empty result.

## Exit criteria

A new local database survives CREATE, three INSERTs, restart and a filtered SELECT without any remote service. Phase 09 adds mutations.

**References** [sql support](architecture/sql-support.md) · [select end to end](examples/select-end-to-end.md) · [insert end to end](examples/insert-end-to-end.md)

Next guide → [09-versioning-and-recovery](09-versioning-and-recovery.md)
