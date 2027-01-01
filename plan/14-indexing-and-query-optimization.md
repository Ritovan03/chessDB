# 14 · Indexing and query optimization

Demonstrate one move-encoded secondary index for equality queries. Keep scan results as the correctness oracle.

[Roadmap](README.md) · Requires [13](13-compression-and-chunking.md) · [PDF](../LichessDB_Research_and_Architecture.pdf) §§ 8–10, 12, 16

**Work areas** `src/indexing/entries/`, `src/indexing/recovery/`, `src/sql/executor/`, `benchmarks/queries/`, `tests/unit/indexing/`

## Proposed contract

```ts
interface IndexEntry { key: Value, rowId: number, version: number }
type AccessPath = 'full-scan' | 'primary-key' | 'secondary-equality'
interface QueryPlan { access: AccessPath, tableId: number, candidates?: RowRef[] }
```

```mermaid
flowchart LR
    Predicate --> Coverage --> Candidates --> CurrentRows --> Recheck --> Project
```

## Implementation sequence

- [ ] Support one named index per table on a single non-key column. Start with a sorted snapshot of typed keys, logical row IDs and versions encoded as index records. Keep them on an independent LDI2 page chain per table. Extend its active game using the same legal-turn rules.
- [ ] Order entries by typed key then row ID. Use binary search for the equal-key interval. Prefer a direct primary-key lookup when the condition specifies it.
- [ ] Commit row mutations first. Mark derived index state dirty when rows change. Rebuild a replacement snapshot from authoritative rows and append it separately.
- [ ] On startup validate index coverage against every current live row and its key/version. Reject stale, incomplete or conflicting snapshots. Use a scan until verified coverage exists.
- [ ] Map matching row references to their page spans and group by page revision to avoid repeated replay. Recheck candidate versions, tombstones and the entire predicate. Record access path, decoded games, candidate count and returned rows for comparisons.

## Worked case

An age index contains ids 1 and 3 for age 21. Update id 1 to 22 and interrupt index refresh. The scan fallback must find id 1 at 22 and only id 3 at 21, even if a stale index misses the new value.

## Deterministic checks

- Compare indexed and forced-scan result sets on seeded mutations, including missing entries and repeated keys.
- Verify two matching rows on the same page require one cold replay of that page. Check a newer version on another page invalidates the old location.
- Drop individual index games from fixture collections. Confirm correct recovery and no duplicated results.
- Measure cold rebuild cost and warm query work separately. Include updates that make a nonmatch become a match.

## Exit criteria

Every supported indexed query matches its scan equivalent. Record whether lookup benefits justify the extra games.

**References** [sql support](architecture/sql-support.md) · [select end to end](examples/select-end-to-end.md) · [research questions](tracking/research-questions.md)

Next guide → [15-testing-and-benchmarks](15-testing-and-benchmarks.md)
