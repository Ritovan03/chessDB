# ADR-005 · Rebuild caches from the games

[Decision index](README.md) · Proposed for v1 · [Technical reference](../architecture/read-path.md)

## Context

Cold replay is expensive and local mappings can become stale after imports or manual file changes.

## Decision

Keep immutable in-memory snapshots of schema, logical records, physical references and index coverage. Rebuild from complete scans and publish atomically.

## Alternatives considered

A persistent locator database speeds startup but creates another recovery path. Pure repeated scans increase latency on every query.

## Consequences and evidence

Cold start is proportional to the collection. Test cache deletion and interrupted scans. Report stale state on failure.

## Revisit trigger

Consider a disposable on-disk accelerator after measuring cold startup. Verify every cached namespace and protocol version.
