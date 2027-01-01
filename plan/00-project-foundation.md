# 00 · Project foundation

Establish a reproducible offline development loop. Keep the first task small enough to prove that clean installs, type checking and tests work on Windows and Linux.

[Roadmap](README.md) · Starting phase · [PDF](../LichessDB_Research_and_Architecture.pdf) §§ 4, 13, 16

**Work areas** repository root, `src/`, `tests/` and `scripts/`

## Proposed contract

```ts
type StorageMode = 'local' | 'lichess'
interface RuntimeConfig { mode: StorageMode; dataDir: string; port: number }
```

```mermaid
flowchart LR
    Checkout --> Install --> Typecheck --> Tests --> Build
```

## Implementation sequence

- [x] Use Node 22.18 and npm with a lockfile, strict TypeScript, ESM and a private root package. Add the web workspace at phase 11.
- [x] Keep the engine and CLI under the existing root source tree. Pin chess.js 1.4.0 for the proposed vectors. Add other libraries when their phase needs them.
- [x] Wire npm scripts for build, typecheck, test, verify:scaffold and verify. Reuse the existing scaffold script. Add a Vitest smoke test that parses runtime defaults and refuses invalid settings.
- [x] Use in-memory fixtures for the current tests. Use temporary directories once tests need disk-backed storage. Ignore local data, tokens and generated reports.
- [x] Run npm ci and npm run verify in GitHub Actions on pull requests. Use the same commands locally. Set the default test path to offline mode.

## Worked case

A fresh checkout with no credentials selects local storage under `data/demo/` and loopback port 3000. A missing configuration file is valid. An unknown storage mode fails before opening files.

## Deterministic checks

- Run a clean install from the lockfile and execute verification twice.
- Test invalid ports, an unknown mode and a missing Lichess token in remote mode. Local tests must run with networking disabled.

## Exit criteria

A clean clone builds and verifies without a running service. Record actual tool versions and commands with the milestone evidence. This unlocks engine work.

**References** [system overview](architecture/system-overview.md) · [milestones](tracking/milestones.md)

Next guide → [01-system-architecture](01-system-architecture.md)
