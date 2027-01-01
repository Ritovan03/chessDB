# 09 · Versioning and recovery

Make updates append-only and prevent stale results after deletes, conflicts or incomplete recovery.

[Roadmap](README.md) · Requires [08](08-sql-engine-and-query-execution.md) · [PDF](../LichessDB_Research_and_Architecture.pdf) §§ 7–9, 15–16

**Work areas** `src/records/versions/`, `src/catalog/rebuild/`, `src/sql/executor/`, `tests/e2e/sql/`, `tests/integration/discovery/`

## Proposed contract

```ts
type Resolution =
  | { state: 'live', source: RowRef }
  | { state: 'deleted', source: RowRef }
  | { state: 'blocked', issues: ScanIssue[] }
declare function resolveVersions(records: VerifiedRecord[]): Resolution
```

```mermaid
flowchart LR
    Versions --> Group --> Deduplicate --> Resolve --> Publish
```

## Implementation sequence

- [ ] Serialize primary-key mutations. Look up the current version inside the queue, apply typed changes to a complete row and append its successor. Return zero affected for an absent UPDATE or DELETE.
- [ ] Encode deletion as an empty tombstone with a higher version. Reinsert a deleted key at the next version. Assign a table drop its own catalog event.
- [ ] Resolve by table, key and version independently of scan order. Deduplicate physical snapshots first. Walk each validated page chain in order and reject version gaps, repeats inside a chain and conflicts.
- [ ] Treat recognized corrupt or incomplete newer writes as recovery issues. Avoid silently returning an older value. If a damaged identity cannot be trusted, mark the snapshot incomplete.
- [ ] Publish a new snapshot after durable append and verification. Reconcile uncertain outcomes by comparing the expected prefix and newly appended records before allowing another mutation.

## Worked case

Updating id 1 from age 21 to 22 creates version 2. A later tombstone at version 3 removes that row from ordinary results. If the tombstone's checksum is damaged, a fresh rebuild must expose a recovery issue.

## Deterministic checks

- Rebuild shuffled page arrivals and duplicate page revisions containing three versions. Confirm the same result for each.
- Inject a crash after append but before publication. Verify recovery finds the new version exactly once.
- Attempt two queued updates. Verify consecutive versions and unchanged primary keys. Check conflicting versions fail explicitly.

## Exit criteria

CRUD, deletion, reinsertion, drop and restart have reproducible behavior. The HTTP layer can expose immutable version references and meaningful error states.

**References** [storage model](architecture/storage-model.md) · [update and delete](examples/update-and-delete.md) · [database reconstruction](examples/database-reconstruction.md)

Next guide → [10-backend-api](10-backend-api.md)
