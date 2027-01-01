# ADR-008 · Compress optionally and chunk complete representations

[Decision index](README.md) · Proposed for v1 · [Technical reference](../architecture/protocol-v1.md)

## Context

A legal game has uncertain capacity. Compression can expand small inputs and blur exact field attribution.

## Decision

Prefer raw by default. When requested, compare total framed sizes of feasible plans. Split after compression. Preflight every game and require complete verified assembly.

## Alternatives considered

Compressing every field adds overhead. Publishing partial records makes crash recovery and predicate evaluation ambiguous.

## Consequences and evidence

Multipart writes require reconciliation. Trace raw spans per game and compressed data at block level. Verify missing, duplicate and conflicting chunks.

## Revisit trigger

Revisit segment planning after recording failures by payload, metadata overhead and search depth.
