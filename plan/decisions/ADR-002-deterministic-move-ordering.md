# ADR-002 · Use deterministic candidate ordering

[Decision index](README.md) · Proposed for v1 · [Technical reference](../architecture/protocol-v1.md)

## Context

Library enumeration and SAN rendering can change across releases. A single differing index desynchronizes every later bit.

## Decision

Pin the v1 rules engine, standard initial position and history-aware safety filter. Sort UCI moves by ASCII order including lowercase promotion suffixes. Recompute after each ply.

## Alternatives considered

Native move iteration is easy to call but lacks the protocol ordering guarantee. SAN ordering introduces display-specific ambiguity.

## Consequences and evidence

Simulating every candidate costs CPU. Replay frozen PGNs and compare all bytes when updating dependencies.

## Revisit trigger

A chess rules upgrade or new variant requires compatibility tests and a bootstrap decision.
