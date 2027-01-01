# SELECT · resolving stored records

[Roadmap](../README.md) · [Read path](../architecture/read-path.md)

Assume the [users catalog](database-reconstruction.md) and three live rows. Run one statement at a time.

```sql
INSERT INTO users VALUES (1, 'Ritovan', 21);
INSERT INTO users VALUES (2, 'Alice', 24);
INSERT INTO users VALUES (3, 'Bob', 21);
SELECT name FROM users WHERE age = 21;
```

| Logical source | Current decoded values | Predicate | Output |
|---|---|---|---|
| (42, 1, 1) | 1, Ritovan, 21 | true | Ritovan |
| (42, 2, 1) | 2, Alice, 24 | false | — |
| (42, 3, 1) | 3, Bob, 21 | true | Bob |

## Execution

1. Resolve users from the catalog. Bind name to ordinal 1 and age to ordinal 2. Validate 21 as an INT.
2. Use the live key map for table 42. Resolve physical references through the current scan. All three keys share [page 1](table-pages.md), at plies 88–134, 135–182 and 183–239 respectively. Replay the page once or read cached validated bytes.
3. Decode with the correct schema and evaluate age before projecting name. The response includes both names and their hidden source references.
4. Click Ritovan. Fetch the trace for table 42, row 1, version 1. Use record 2 and the frame's actual field spans to show the name bits.
5. Repeat with a verified secondary age index. Restrict candidates to keys 1 and 3 and recheck both live records. Compare logical result sets.

After [the mutations](update-and-delete.md), the same query returns only Bob. A stale index missing the new age 22 must trigger a scan until repaired.
