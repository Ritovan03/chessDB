# ADR-007 · Preserve field-level provenance

[Decision index](README.md) · Proposed for v1 · [Technical reference](../architecture/ui-interactions.md)

## Context

The inspector must explain a selected SQL value even when its key is hidden or a move crosses two fields.

## Decision

Scope spans by page and record ordinal. Record half-open bit spans at serialization and replay. Intersect spans on demand for the selected immutable version. Associate a primary key with its frame bytes.

## Alternatives considered

One move per character wastes space and fails for narrow positions. Persisted trace files would introduce stale metadata.

## Consequences and evidence

Tracing costs CPU on selection. Verify both selection directions using the actual shared move at ply 111 of the [packed fixture](../examples/table-pages.md), which crosses a character boundary within the same name.

## Revisit trigger

Consider bounded trace caching only if measured replay latency affects navigation.
