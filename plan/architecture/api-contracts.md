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
| GET `/records/:tableId/:rowId/trace` | Optional `version` and zero-based `chunk` | Requested version, part count, PGN, frame hex, fields, moves, provenance |
| POST `/codec/encode` | `{hex}` | Locally verified preview PGN and trace |
| POST `/codec/decode` | `{pgn}` | Validated frame, payload hex and trace |
| POST `/storage/rebuild` | Empty object | Scan report and recovery status |
| GET `/storage/status` | None | Mode, snapshot ID, health, issues and writable state |
| GET `/health` | None | Process availability |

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

The timing and snapshot label are illustrative. Mutations return empty columns and rows with the affected count and an optional `source` for row changes. A query returns either a complete result or a limit error. Use a 1 MiB JSON body cap, 64 KiB SQL cap and 1000 result rows initially. Cap PGN work using the [protocol limits](protocol-v1.md). Reject malformed hex and non-canonical numeric path parameters.

## Errors and consistency

Return `{error: {code, message, retryable}}`. Use 400 for malformed requests, 404 for missing resources, 409 for conflicts or an active rebuild, 413 for oversized input, 422 for SQL binding, protocol and capacity errors, 502 for upstream rejection and 503 for incomplete recovery or an uncertain write. Supply a safe field or ply location when available. Hide stack traces and tokens.

Read retries are bounded. An uncertain mutation returns `WRITE_UNCERTAIN` with `retryable=false` and requires reconciliation. The browser sends an explicit version for a selected result. Missing history returns 404 and a refresh action. Never substitute the latest row for a historical selection.
