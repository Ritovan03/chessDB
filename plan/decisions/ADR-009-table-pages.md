# ADR-009 · Grow a table across legal turns and linked games

[Decision index](README.md) · Proposed for the first release · [Protocol](../architecture/protocol-v2.md)

## Context

A reader should see the same game advance as rows arrive. The original one-game-per-record prototype made row lookup simple but restarted the board on every INSERT. A single perpetual game cannot guarantee space for an arbitrary table.

## Decision

Use one active data page per table. A page carries a schema or continuation prefix and a series of checked records. Every write tries to extend the exact existing moves with legal plies first. Start the next numbered game if the new record cannot fit safely. Use independent, optional index pages so rebuilding an index never changes data moves.

Keep the PGN mainline append-only at the chess level. Locally replace a complete verified file atomically. Publish immutable page snapshots to Lichess only on explicit request. Use the longest verified compatible prefix extension for each page. A branch in the history requires reconciliation.

## Consequences

A page can hold several rows or part of one large record. Its stored PGN size and available moves change with each write. Reading a later row requires the preceding position and history. Keep a disposable mapping to page, record ordinal and ply range. Never backtrack into a published prefix, fill older sealed pages or reset the board within a game.

## Revisit trigger

Measure rows per page, write cost from replay and the frequency of forced rollover. Keep the current layout while benchmarks show acceptable latency and reproducible recovery. Require compatibility fixtures before changing move rules or boundaries.
