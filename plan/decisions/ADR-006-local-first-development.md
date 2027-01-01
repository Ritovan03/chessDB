# ADR-006 · Prove the local path first

[Decision index](README.md) · Proposed for v1 · [Technical reference](../architecture/storage-model.md)

## Context

Remote visibility, normalization, duplicate handling and availability are external constraints. Repeatable development needs isolated data.

## Decision

Build one engine with a PGN-only GameStore. Use local files for the first browser demo and mocks for HTTP tests. Run a small authorized remote experiment separately.

## Alternatives considered

Starting with live imports ties every codec regression to network availability and public game creation.

## Consequences and evidence

Local success cannot prove remote compatibility. Track a separate remote verdict including scan-based rediscovery.

## Revisit trigger

Expand remote use only with acceptable service usage and evidence that all records can be recovered.
