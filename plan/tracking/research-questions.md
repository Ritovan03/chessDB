# Research questions and experiments

[Roadmap](../README.md) · [Risk register](risk-register.md)

The [table 42](../examples/table-pages.md) and [Students](../examples/students.md) games demonstrate local packing for those inputs. Three earlier LDB1 samples cover the standalone format. The following questions remain open. Capture date, commit, dependencies, input seed, environment, result and resulting decision for each experiment.

## Offline experiments

| Question | Procedure | Decision |
|---|---|---|
| How many writes share a page? | Vary row size, table ID, insert order and update frequency | Measure utilization and rollover causes, including board safety and search budget |
| Does reopening preserve exactly the same moves? | Stop after each record, rebuild without caches, then continue | Require identical prefixes and the same deterministic suffix as uninterrupted replay |
| How much fits safely? | Generate seeded bytes under 80, 160 and 240 ply limits, measure net payload, width distribution and search failures | Publish measured ranges by workload |
| Does backtracking help? | Replay identical inputs with lowest-index choices and bounded alternatives | Compare success, latency and reproducibility before freezing budgets |
| When is compression useful? | Compare complete raw and zlib plans with part headers included | Keep exact provenance by default. Prefer compression only when enabled and smaller |
| Is an index worth its write cost? | Repeat identical queries on full scan and validated snapshots, including cold rebuild | Report latency, decoded games, extra appends and coverage failures |
| Does UI mapping remain exact? | Test empty values, prefixes, shared moves and chunk boundaries against known spans | Require complete coverage or label block-level precision |
| Can plausible moves preserve deterministic decoding? | After v1, compare a fixed alternative candidate policy offline | Require a new compatibility decision and capacity report before adoption |

## Remote feasibility gate

Review [the official API](https://lichess.org/api), [API guidance](https://lichess.org/page/api-tips), [terms](https://lichess.org/terms-of-service) and [public visibility notice](https://lichess.org/paste) before enabling any live experiment. Keep the token on the server. Use synthetic games only. Default to mock responses.

1. Determine whether the intended research use is acceptable. Keep the adapter disabled if unresolved. Record account access requirements and observed service constraints.
2. In an opt-in test import one synthetic game containing multiple small records. Record acceptance, returned ID and normalized result. Compare exported UCI moves and bytes. Stop on divergence.
3. Search a fresh authenticated export for every record in that page, including its last checksum. Record response framing and any missing identifiers. A single success demonstrates the tested case only.
4. Investigate duplicate handling and length constraints with official documentation, mock cases and existing samples first. Any additional live experiment requires deliberate selection. Avoid automated limit probing.
5. Classify each question as verified for the tested sample, limited, untried or blocked. Keep the local release independent of remote availability.

## Evidence template

| Date and commit | Experiment and input | Expected | Observed | Decision and follow-up |
|---|---|---|---|---|
| Pending | Remote export equivalence | Identical moves and bytes | Untried | Local demo remains the default |
