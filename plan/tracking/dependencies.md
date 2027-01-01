# Dependency map

[Roadmap](../README.md) · [Milestones](milestones.md)

```mermaid
flowchart TD
    A[00 Foundation] --> B[01 Architecture]
    B --> C[02 Serialization]
    C --> D[03 Move codec]
    D --> E[04 Safety and PGN]
    E --> F[05 Multiple records per game]
    F --> G[06 Page extension and rollover]
    G --> H[07 Catalog]
    H --> I[08 SQL]
    I --> J[09 History]
    J --> K[10 API]
    K --> L[11 Visual demo]
    L --> M[12 Remote assessment]
    L --> N[13 Compression and chunks]
    N --> O[14 Indexing]
    O --> P[15 Benchmarks]
    M --> Q[16 Reliability]
    P --> Q
    Q --> R[17 Release]
```

Phase 04 proves continuation from the actual board. Phase 05 decodes multiple operations per game. Phase 06 makes whole-record rollover durable before any SQL work. Phase 13 handles payloads that exceed even a fresh page.

The diagram shows immediate predecessors. The frame also directly depends on the serializer. After the local demo the Lichess assessment and large-record work can proceed independently.

| Phase | Requires | Unlocks |
|---|---|---|
| [00](../00-project-foundation.md) | Clean checkout | 01 |
| [01](../01-system-architecture.md) | 00 | 02 |
| [02](../02-binary-serialization.md) | 01 | 03, 05 |
| [03](../03-bitstream-and-move-codec.md) | 02 | 04 |
| [04](../04-game-safety-and-pgn.md) | 03 | 05 |
| [05](../05-record-framing-and-integrity.md) | 02, 04 | 06 |
| [06](../06-local-storage-and-discovery.md) | 05 | 07 |
| [07](../07-catalog-and-schema-management.md) | 06 | 08 |
| [08](../08-sql-engine-and-query-execution.md) | 07 | 09 |
| [09](../09-versioning-and-recovery.md) | 08 | 10 |
| [10](../10-backend-api.md) | 09 | 11 |
| [11](../11-frontend-and-move-visualization.md) | 10 | 12, 13 |
| [12](../12-lichess-integration.md) | 11 | 16 |
| [13](../13-compression-and-chunking.md) | 11 | 14 |
| [14](../14-indexing-and-query-optimization.md) | 13 | 15 |
| [15](../15-testing-and-benchmarks.md) | 14 | 16 |
| [16](../16-reliability-and-security.md) | 12, 15 | 17 |
| [17](../17-release-and-demo.md) | 16 | Release evidence |

## Sequencing decisions

The PDF's framing milestone follows the raw codec. This roadmap puts the PGN safety harness before freezing the wire format so candidate filtering can be tested with known bit lengths. SQL and the browser demo run locally before remote imports. The remote prerequisite for reliability is an assessment of support, including a documented disabled status if live testing is unavailable.

Introduce deterministic tests as each feature lands. Phase 15 consolidates measurement and regression coverage. Review the [risk register](risk-register.md) throughout.
