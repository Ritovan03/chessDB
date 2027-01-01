# Requirements traceability

[Roadmap](../README.md) · [Research and architecture PDF](../../LichessDB_Research_and_Architecture.pdf) · [Acceptance checks](acceptance-checklist.md)

Section numbers refer to the source PDF. Phase numbers refer to the roadmap. [ADR-009](../decisions/ADR-009-table-pages.md) updates the PDF's physical layout. One table can span several PGNs, with multiple records sharing each legal game.

| PDF section | Design requirement | Phases | Evidence to collect |
|---|---|---|---|
| 1 · Executive summary | Locally executed SQL and recoverable game data | 01, 08, 17 | Full demo |
| 2 · Stored concepts | Namespace, logical IDs, versions and locators | 02, 05, 07 | Recovered catalog and row |
| 3 · PGN games | Header-independent mainline | 04, 05 | Stripped-game replay |
| 4 · Architecture | Independent parser, engine, codec and storage | 01, 10 | Shared CLI and API tests |
| 5 · Move encoding | Canonical order and variable capacity | 03, 04 | Opening and forced-move vectors |
| 6 · Framing | Self-describing versioned record | 05 | CRC, length and invalid-frame cases |
| 7 · Discovery | Scan and classify imported games | 06, 07, 12 | Rebuild with shuffled games |
| 8 · CRUD | Append versions and tombstones | 08, 09 | Lifecycle tests |
| 9 · Indexes | Move-encoded secondary data and repair | 14 | Indexed versus scan equivalence |
| 10 · Capacity | Measure net payload and split large rows | 13, 15 | Capacity report |
| 11 · Game validity | Prevent early termination, assess plausibility separately | 04, 15 | Terminal fixtures and research notes |
| 12 · SQL scope | Document and enforce supported subset | 08, 09, 14 | Negative SQL fixtures |
| 13 · Stack | Node, TypeScript, chess rules, SQL parser | 00, 01 | Reproducible build |
| 14 · API integration | Import, export, authentication and backoff | 12 | Mock suite and remote verdict |
| 15 · Risks | Service, visibility, conflict and corruption | 16 | Fault injection and limitations |
| 16 · Prototype sequence | Demonstrate milestones A–H | 03–14 | Crosswalk below |
| 17 · Worked INSERT | Store Ritovan, id 1, age 21 | 02, 05, 08, 11 | [Row in a shared game](../examples/insert-end-to-end.md) |
| 18 · Final recommendation | Moves alone and scan-first execution | 06–09, 17 | Cache-free walkthrough |
| 19 · References | Verify current external behavior | 12, 17 | Dated [research notes](research-questions.md) |

## Prototype crosswalk

A maps to 03, B to 05, C and D to 04, E to 12, F to 06–07 and 12, G to 08–09 and H to 14. [Dependencies](dependencies.md) explains the local-first sequence.

## Additional project requirements

| Requirement | Design | Evidence |
|---|---|---|
| Continue a game for later SQL writes | [LDB2](../architecture/protocol-v2.md) | [Replayed table pages](../examples/table-pages.md) |
| Preserve valid turns across multiple games | [Write policy](../architecture/write-path.md) | [Students rollover](../examples/students.md) |
| Explain how SELECT finds games | [Read path](../architecture/read-path.md) | [Query example](../examples/select-end-to-end.md) |
| Trace fields and moves in both directions | [UI contract](../architecture/ui-interactions.md) | Shared-move and history tests |
| Handle variable bit widths | [Protocol](../architecture/protocol-v2.md) | [Multi-move trace](../examples/multi-move-encoding.md) |
| Support records across games | [Phase 13](../13-compression-and-chunking.md) | [Part assembly](../examples/multi-game-record.md) |
| Keep verification reproducible | [Acceptance matrix](acceptance-checklist.md) | Seeded offline checks |
| Retain the existing repository layout | [Module map](../architecture/system-overview.md) | Review work areas at each phase |
