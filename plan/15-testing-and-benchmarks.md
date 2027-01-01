# 15 · Testing and benchmarks

Consolidate the tests introduced with each phase and quantify usable storage cost on reproducible local workloads.

[Roadmap](README.md) · Requires [14](14-indexing-and-query-optimization.md) · [PDF](../LichessDB_Research_and_Architecture.pdf) §§ 5, 10–11, 15–16

**Work areas** `benchmarks/capacity/`, `benchmarks/queries/`, `tests/unit/`, `tests/integration/`, `tests/e2e/`, `scripts/`

## Proposed contract

```ts
interface Measurement {
  seed: number
  inputBytes: number
  frameBytes: number
  plies: number
  games: number
  elapsedMs: number
  outcome: 'ok' | 'capacity' | 'invalid'
}
```

```mermaid
flowchart LR
    SeededInputs --> OfflineRun --> Validate --> Aggregate --> Report
```

## Implementation sequence

- [ ] Use the verification matrix in the acceptance checklist. Bind each command to the relevant existing Vitest or Playwright suite. Keep live requests behind separate explicit configuration.
- [ ] Version benchmark inputs, generator seed, runtime, chess library and machine details. Use seed 42 with text, repetitive, UTF-8 and random bytes at 0, 8, 32, 64, 128 and 256 bytes.
- [ ] Run 30 trials per workload. Compare raw and automatic compression, sample 80, 160 and 240 ply budgets and include failed attempts in the denominator.
- [ ] Run SELECT against 10, 100 and 1000 local rows. Separate cold process startup from a reused snapshot. Compare scan and index paths on identical data and validate every result.
- [ ] Write reproducible scripts under the two benchmark directories and generated results under `benchmarks/results/`. Report median, p95, peak memory, failure rate, overhead and games per logical row.

## Worked case

At four usable bits per ply, 80 plies yield 40 bytes before framing. A 14-byte header and four checksum bytes leave at most 22 payload bytes in this simplified case. Record the actual widths and padding when measuring.

## Deterministic checks

- Verify capacity accounting equals frame bits plus padding for each complete game. Check repeated seeds reproduce frame bytes and outcomes.
- Check benchmark summaries against hand-counted samples. Keep timings out of deterministic pass/fail tests.
- Run verification from a fresh checkout on Linux and Windows and save minimized property-test failures as fixtures.

## Exit criteria

All offline suites pass. Results show the cost of failures as well as successes and distinguish measured behavior from arithmetic estimates.

**References** [acceptance checklist](tracking/acceptance-checklist.md) · [research questions](tracking/research-questions.md)

Next guide → [16-reliability-and-security](16-reliability-and-security.md)
