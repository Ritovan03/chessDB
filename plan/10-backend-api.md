# 10 · Backend API

Expose one engine instance to a loopback HTTP client. Keep storage credentials and PGN parsing on the server.

[Roadmap](README.md) · Requires [09](09-versioning-and-recovery.md) · [PDF](../LichessDB_Research_and_Architecture.pdf) §§ 4, 8, 13–15

**Work areas** `src/cli/`, `src/sql/executor/`, `src/storage/`, `tests/integration/`

## Proposed contract

```ts
interface QueryRequest { sql: string }
type ApiError = { error: { code: string, message: string, retryable: boolean } }
type QueryResponse = QueryResult & { snapshot: string, elapsedMs: number }
```

```mermaid
flowchart LR
    Browser --> Validate --> Engine --> Result --> JSON
```

## Implementation sequence

- [ ] Add `src/api/` for Fastify routes and Zod schemas. Compose the server with the engine created at startup. Keep CLI commands usable without HTTP.
- [ ] Mount the versioned routes from the API contract. Restrict the listening address to loopback and use a same-origin Vite development proxy. Validate host and browser origin on mutations.
- [ ] Pass validated SQL directly to the shared executor. Include logical provenance per result row. Load ordered page spans, headers, frame boundaries and trace details on demand. Validate page and record identity together.
- [ ] Bound request size, row counts and replay work. Return a structured error for truncated or oversized requests. Never retry an uncertain write at the HTTP layer.
- [ ] Use a single active storage namespace per process. Publish scan state through status and rebuild endpoints. Redact credentials and submitted data from logs.

## Worked case

An editor requests a filtered projection. Its response includes the hidden key and version. A subsequent trace request for that version must replay the same record range in its page even if another query has updated the row.

## Deterministic checks

- Use Fastify injection with a temporary store. Check valid and invalid requests, host/origin rejection, missing records, body limits and status codes.
- Assert preview encode/decode leaves the store unchanged and ordinary queries omit trace arrays.
- Check multiple rows sharing one locator, a stale page revision, a record spanning games and a historical trace after rollover.
- Simulate an interrupted append and verify the error reports uncertain status without issuing a second append.

## Exit criteria

The CLI and HTTP endpoint return the same logical results. A browser can obtain the source trace for a selected cell without receiving a token.

**References** [api contracts](architecture/api-contracts.md) · [ui interactions](architecture/ui-interactions.md)

Next guide → [11-frontend-and-move-visualization](11-frontend-and-move-visualization.md)
