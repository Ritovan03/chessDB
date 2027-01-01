# ADR-001 · Use chess moves as the durable record

[Decision index](README.md) · Proposed for v1 · [Technical reference](../architecture/storage-model.md)

## Context

The database must survive renaming files and removing tags. A Lichess export may change PGN formatting.

## Decision

Encode schema events, logical IDs, row bytes, versions and integrity metadata in mainline move choices. Store a sequence of framed operations per game and link games by table and page. See [ADR-009](ADR-009-table-pages.md). A game ID serves only as a locator.

## Alternatives considered

Custom tags, Study chapters and a separate SQL metadata database would introduce an additional recovery dependency.

## Consequences and evidence

A cold scan must replay a prefix of every candidate. Test a clean rebuild after stripping tags, comments and local state.

## Revisit trigger

Revisit only if the research requirement changes or a transport destroys the move sequence.
