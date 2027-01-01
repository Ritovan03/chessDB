# ADR-003 · Pack a continuous stream across plies

[Decision index](README.md) · Proposed for v1 · [Technical reference](../architecture/protocol-v2.md)

## Context

Position capacity varies. An integer or even a single character can require several moves.

## Decision

Read most-significant bits first using floor(log2(n)) per eligible position. Prefer the first matching index, allow congruent alternatives during bounded search, and log zero-capacity plies.

## Alternatives considered

A fixed width fails in sparse positions. More elaborate range coding complicates bit provenance and independent replay.

## Consequences and evidence

The last choice of each record may need zero padding. Discard it at that boundary and preserve the board for the next ply. Test boundary-spanning fields and forced choices. A failed search must yield a capacity error.

## Revisit trigger

Compare more efficient methods only after the baseline has measured usable capacity and reproducible traces.
