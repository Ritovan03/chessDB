# 07 · Catalog and schema management

Make SQL names resolvable from games even when continuation pages arrive before page 1.

[Roadmap](README.md) · Requires [06](06-local-storage-and-discovery.md) · [PDF](../LichessDB_Research_and_Architecture.pdf) §§ 2, 7–8, 12, 17

**Work areas** `src/catalog/schema/`, `src/catalog/rebuild/`, `src/records/serialization/`, `tests/unit/catalog/`

## Proposed contract

```ts
type Column = { name: string, type: 'INT' | 'TEXT' | 'BOOLEAN' }
interface TableSchema {
  tableId: number
  name: string
  schemaVersion: number
  columns: Column[]
  primaryKey: number
}
interface Catalog {
  byName: Map<string, TableSchema>
  byId: Map<number, TableSchema>
}
```

```mermaid
flowchart LR
    VerifiedFrames --> CatalogEvents --> ActiveSchemas --> BindRows
```

## Implementation sequence

- [ ] Validate identifiers and normalize unquoted names once. Enforce one INT primary key, distinct column names and supported column types. Freeze column order at creation.
- [ ] Allocate the next positive table ID from the largest observed table ID including dropped tables, within the writer queue. Begin at 1 in a fresh namespace. Fail on overflow.
- [ ] CREATE opens page 1 with a catalog frame. Publish its verified tail for the first INSERT. Keep each table's board history separate.
- [ ] During rebuild process all catalog and drop records first. Deduplicate equivalent definitions and quarantine conflicts. Bind rows by table ID and schema version.
- [ ] Keep historical schema definitions for history views. A recreated table name gets a fresh ID. Reject ALTER TABLE until migration semantics exist.

## Worked case

The fixture catalog defines table 42 with columns id, name and age. A continuation containing rows for table 42 can arrive first. Hold it until the catalog pass finishes. If no definition exists, report an orphan and avoid guessing types.

## Deterministic checks

- Compare results for catalog-first and row-first discovery. Test unknown schemas, duplicate column names and conflicting table definitions.
- Decode the catalog vector, verify the primary-key ordinal, and encode it to the same bytes.
- Drop and recreate the same name and check that old pages remain associated with the original table ID.

## Exit criteria

Name lookup and schema-based row decoding work after a cold rebuild. The SQL binder can use this catalog.

**References** [LDB2 protocol](architecture/protocol-v2.md) · [read path](architecture/read-path.md) · [database reconstruction](examples/database-reconstruction.md)

Next guide → [08-sql-engine-and-query-execution](08-sql-engine-and-query-execution.md)
