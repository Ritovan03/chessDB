# Architecture decision records

[Roadmap](../README.md)

These records describe proposed v1 choices. Accept each when its phase has evidence. If a decision changes after fixtures exist, add a superseding record with its compatibility impact and retain the prior rationale.

| Record | Decision |
|---|---|
| [ADR-001](ADR-001-move-native-storage.md) | Use chess moves as the durable record |
| [ADR-002](ADR-002-deterministic-move-ordering.md) | Use deterministic candidate ordering |
| [ADR-003](ADR-003-variable-width-encoding.md) | Pack a continuous stream across plies |
| [ADR-004](ADR-004-append-only-records.md) | Append row versions and tombstones |
| [ADR-005](ADR-005-rebuildable-cache.md) | Rebuild caches from the games |
| [ADR-006](ADR-006-local-first-development.md) | Prove the local path first |
| [ADR-007](ADR-007-field-level-visualization.md) | Preserve field-level provenance |
| [ADR-008](ADR-008-compression-and-chunking.md) | Compress optionally and chunk complete representations |
| [ADR-009](ADR-009-table-pages.md) | Grow a table across legal turns and linked games |
