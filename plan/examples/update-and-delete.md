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

The filtered SELECT returns Bob. Counting the initial catalog, the raw single-game example now has six authoritative games. An unfiltered SELECT returns two rows. History still shows Alice's previous values.

## Recovery cases

- Shuffle all six games. Rebuild the same state with no timestamps or filenames used for ordering.
- Add an exact duplicate of key 1 version 2. Keep one logical version. Replace the duplicate with a different valid version 2 and block the conflicting state.
- Damage the tombstone CRC. The rebuild must report corruption. Treat the old snapshot as stale if present.
- In a separate scenario insert id 2 again. Allocate version 3, retaining the tombstone in history. Repeating DELETE while the key is absent affects zero rows.
- Drop users, then create it again. Allocate a new table ID. Historical rows never attach to the new definition.
