# UPDATE and DELETE · a history that survives replay

[Roadmap](../README.md) · [Version resolution](../09-versioning-and-recovery.md)

Start with the [three live rows](select-end-to-end.md).

```sql
UPDATE users SET age = 22 WHERE id = 1;
DELETE FROM users WHERE id = 2;
SELECT name FROM users WHERE age = 21;
```

| Key | Stored versions | Current result |
|---:|---|---|
| 1 | v1 Ritovan 21, v2 Ritovan 22 | Ritovan 22 |
| 2 | v1 Alice 24, v2 tombstone | Absent |
| 3 | v1 Bob 21 | Bob 21 |

The filtered SELECT returns Bob. The [verified example](table-pages.md) has six logical operations across two games. The UPDATE starts page 2 and the DELETE continues on ply 63. An unfiltered SELECT returns two rows. History still shows Alice's previous values.

## Recovery cases

- Load the two pages in either order. Rebuild the same state with no timestamps or filenames used for ordering.
- Duplicate page 2 or supply its 62-ply pre-delete snapshot. Keep the longest compatible history. A different valid update branching from page 1 must block recovery.
- Damage the tombstone CRC. The rebuild must report corruption. Treat the old snapshot as stale if present.
- In a separate scenario insert id 2 again. Allocate version 3, retaining the tombstone in history. Repeating DELETE while the key is absent affects zero rows.
- Drop users, then create it again. Allocate a new table ID. Historical rows never attach to the new definition.
