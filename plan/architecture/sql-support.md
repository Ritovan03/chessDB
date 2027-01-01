# SQL v1 contract

[Roadmap](../README.md) · [Query implementation](../08-sql-engine-and-query-execution.md) · [History](../examples/update-and-delete.md)

Use node-sql-parser in MySQL mode as a syntax frontend. Translate only the following statement shapes into typed commands. Reject unconsumed clauses and unsupported AST nodes before execution. Permit a trailing semicolon and one non-empty statement per request.

| Operation | Supported shape | Storage effect |
|---|---|---|
| CREATE TABLE | Ordered INT, TEXT or BOOLEAN columns with exactly one inline INT PRIMARY KEY | Catalog version 1 |
| INSERT | One VALUES tuple, optionally naming all columns exactly once | Full row version |
| SELECT | Star or distinct named columns from one table, optional WHERE | Read snapshot |
| UPDATE | Literal assignments to non-key columns with exact key equality | Full successor row |
| DELETE | Exact primary-key equality | Row tombstone |
| DROP TABLE | One active table name | Table drop event |
| CREATE INDEX | Phase 14, one named secondary index on one non-key column | Sorted index snapshot |

## How statements use turns

CREATE opens the first page for a table. The next successful INSERT, UPDATE or DELETE extends that game from its current board. DROP appends the last event. When a complete event cannot fit, follow [the rollover policy](write-path.md). CREATE INDEX uses a separate derived stream. SELECT, invalid statements and zero-row mutations consume zero plies. The [Students example](../examples/students.md) shows why a new row can start with Black.

## Binding and evaluation

- Allow simple unquoted identifiers matching `[A-Za-z_][A-Za-z0-9_]*`. Fold ASCII names to lower case. Reject ambiguous, qualified or duplicate references.
- Require complete non-null values. Accept signed decimal INT32 integers, single-quoted strings and TRUE/FALSE. Primary keys must be nonnegative. Reject implicit type coercion, fractional values, overflows and expressions in VALUES.
- Accept column-to-literal comparisons `=`, `!=`, `<>`, `<`, `<=`, `>`, `>=` for integers and text. Compare TEXT by UTF-8 bytes with case preserved. BOOLEAN supports equality and inequality. Parentheses override AND before OR. No NULL or three-valued logic.
- Preserve declared order for star and requested order for explicit projections. SQL without ORDER BY makes no ordering guarantee. Compare result sets by logical key in tests.
- Exclude joins, subqueries, aggregates, aliases, sorting, LIMIT, transactions, defaults and ALTER from v1. Return `UNSUPPORTED_SQL` with the clause name.
- A missing UPDATE or DELETE target affects zero rows. A duplicate live INSERT key is a conflict. A reinsert after deletion advances the old version. Reject primary-key changes.

## Binding example

```sql
SELECT name FROM users WHERE age = 21 AND id >= 1;
```

Bind table ID 42 and ordinals 1 for name, 2 for age and 0 for id in the fixture. Evaluate the comparisons on typed values including the key from the frame. Return names and a parallel logical reference for each result. A validated age index may supply candidates, but both predicates still run.

## Failure examples

| Input | Expected outcome |
|---|---|
| `SELECT absent FROM users` | Unknown column |
| `SELECT * FROM users WHERE age = '21'` | Type mismatch |
| `DELETE FROM users` | Reject unbounded mutation |
| `UPDATE users SET id = 3 WHERE id = 1` | Reject primary-key change |
| `SELECT 1; DROP TABLE users` | Reject batch, no side effects |
