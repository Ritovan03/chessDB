# Local HTTP contract

[Roadmap](../README.md) · [Server phase](../10-backend-api.md) · [Viewer](ui-interactions.md)

Serve JSON under `/api/v1` on loopback port 3000. Use a Vite proxy in development. Select the namespace at startup. The server owns filesystem paths, outbound requests and credentials. Restrict browser mutations to the configured local origin and JSON content type. Validate inputs before passing them to the engine.

| Method and relative path | Input | Success body |
|---|---|---|
| POST `/query` | `{sql}` | columns, rows, affected, snapshot, elapsedMs |
| GET `/tables` | None | Active table IDs and names |
| GET `/tables/:id` | Table ID | TableSchema |
| GET `/records/:tableId/:rowId` | Current key | Typed row and logical reference |
| GET `/records/:tableId/:rowId/history` | Key | Versions, kinds and availability in descending version order |
| GET `/records/:tableId/:rowId/trace` | Optional `version` and zero-based `chunk` | Requested version and typed row, spans, selected page PGN, frame hex, fields, moves, provenance |
| POST `/codec/encode` | `{hex}` | Locally verified preview PGN and trace |
| POST `/codec/decode` | `{pgn}` | Format, page identity and ordered record traces for LDB2 or standalone LDB1 preview |
| POST `/storage/rebuild` | Empty object | Scan report and recovery status |
| GET `/tables/:id/pages` | Optional stream, default data | Ordered page numbers, revisions, ply counts and active or sealed status |
| GET `/tables/:id/pages/:page` | Stream and optional expected revision | Full PGN, record boundaries, verified checksums and move trace |
| GET `/storage/status` | None | Mode, snapshot ID, health, issues, writable state and pending remote pages |
| GET `/health` | None | Process availability |

## Record locations

```ts
interface PageSpan {
  tableId: number
  stream: 'data' | 'index'
  page: number
  revision: string
  ordinal: number
  firstPly: number
  lastPly: number
  chunk: number
}
```

Page, record ordinal and inclusive ply bounds start at 1. Chunk starts at 0. Assign a new opaque revision to every distinct validated page within a snapshot. Scope it to the namespace and snapshot. Check the expected revision on page requests. A mismatch returns 409 and the viewer resolves the pinned logical version again. For a row trace return all its ordered spans, plus the selected chunk's page and record. Each move includes its record ordinal and local bit range. Pages can contain several rows and history entries. Keep SQL results lightweight.

In the [packed example](../examples/table-pages.md), `(42,1,1)` maps to data page 1 ordinal 2, plies 88–134. `(42,1,2)` maps to page 2 ordinal 1, plies 1–62. A trace for key 1 version 1 still returns plies 88–134 after the update.

## Example response

```json
{
  "columns": ["name"],
  "rows": [
    {"values": ["Ritovan"], "source": {"tableId": 42, "rowId": 1, "version": 1}},
    {"values": ["Bob"], "source": {"tableId": 42, "rowId": 3, "version": 1}}
  ],
  "affected": 0,
  "snapshot": "demo-3",
  "elapsedMs": 8
}
```

The timing and snapshot label are illustrative. Mutations return empty columns and rows with the affected count and an optional `source` for row changes. A query returns either a complete result or a limit error. Use a 1 MiB JSON body cap, 64 KiB SQL cap and 1000 result rows initially. Cap PGN work using the [protocol limits](protocol-v2.md). Reject malformed hex and non-canonical numeric path parameters.

## Errors and consistency

Return `{error: {code, message, retryable}}`. Use 400 for malformed requests, 404 for missing resources, 409 for conflicts or an active rebuild, 413 for oversized input, 422 for SQL binding, protocol and capacity errors, 502 for upstream rejection and 503 for incomplete recovery or an uncertain write. Supply a safe field or ply location when available. Hide stack traces and tokens.

Remote views reject mutations as read-only. Lichess publication is an explicit CLI operation in phase 12. Read retries are bounded. An uncertain mutation returns `WRITE_UNCERTAIN` with `retryable=false` and requires reconciliation. The browser sends an explicit version for a selected result. Missing history returns 404 and a refresh action. Never substitute the latest row for a historical selection.
