# ADR-004 · Append row versions and tombstones

[Decision index](README.md) · Proposed for v1 · [Technical reference](../architecture/write-path.md)

## Context

Changing an early move changes the position for every later move. Import order can also change on export.

## Decision

Write a complete successor on UPDATE and an empty successor tombstone on DELETE. Extend only the active page's move suffix. Resolve by namespace, table ID, primary key and version under a single writer.

## Alternatives considered

In-place replacement depends on remote mutation. Delta-only updates make every historical operation necessary to reconstruct a row.

## Consequences and evidence

History increases scan cost and logical deletion retains public data. Verify shuffled replay, duplicate versions and reinsertion.

## Revisit trigger

Revisit when compaction or multiple writers become requirements. Define explicit version conflict semantics first.
