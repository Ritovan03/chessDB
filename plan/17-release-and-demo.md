# 17 · Release and demo

Package a repeatable walkthrough that connects SQL, a legal chess game, the exact recovered bytes and a cold database rebuild.

[Roadmap](README.md) · Requires [16](16-reliability-and-security.md) · [PDF](../LichessDB_Research_and_Architecture.pdf) §§ 1, 16–19

**Work areas** `examples/sql/`, `examples/pgn/`, `docs/protocol/`, `docs/sql/`, `docs/lichess/`, `tests/e2e/sql/`

## Proposed contract

```ts
interface DemoEvidence {
  version: string
  expectedNames: string[]
  recoveredNames: string[]
  remote: 'verified' | 'limited' | 'untried'
}
```

```mermaid
flowchart LR
    FreshCheckout --> LocalSQL --> Inspect --> Export --> Rebuild --> Verify
```

## Implementation sequence

- [ ] Publish tested setup instructions, dependency versions, supported SQL and protocol details in the existing docs and examples directories. Keep synthetic demo inputs separate from generated databases.
- [ ] Start with a new local namespace. Run the acceptance SQL script and inspect a field before updating the row. Export the complete page chain including the schema and selected row. Inspect both boundaries in a shared PGN.
- [ ] Show history and logical deletion. Reopen using only the final games directory with all derived state removed. Compare schema, current rows and versions.
- [ ] Attach verification results, benchmark methodology and known limitations. Record the Lichess experiment separately, including a disabled or untried result when applicable.
- [ ] Update milestone evidence only after reproducing the walkthrough in a fresh checkout. Identify the exact protocol version used to generate each released fixture.

## Worked case

Before mutations the age-21 query returns Ritovan and Bob. After updating id 1 and deleting id 2, only Bob matches. A fresh rebuild yields the same answer and retains both historical versions for id 1.

## Deterministic checks

- Run the [two-page fixture](examples/table-pages.md) to demonstrate three INSERTs on one game, promotion across a record boundary and rollover for an UPDATE. Use actual measured ranges in a fresh namespace.
- Run the complete demo twice with distinct clean directories. Compare logical results and trace ranges.
- Open the exported games after removing metadata and verify the recovered row against the catalog.
- Check every documentation link and command from a fresh clone. Exercise local startup with no network or token.

## Exit criteria

The acceptance checklist has evidence for every mandatory item. A reader can repeat the local demonstration and identify the limits of any remote result.

**References** [acceptance checklist](tracking/acceptance-checklist.md) · [milestones](tracking/milestones.md) · [requirements traceability](tracking/requirements-traceability.md)

[Return to milestones](tracking/milestones.md)
