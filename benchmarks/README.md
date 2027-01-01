# Benchmarks

Build with `npm run build`. Run `npm run bench:capacity` and `npm run bench:queries` from the repository root. Both scripts accept `-- --quick` for a reduced smoke run. The default workloads use seed 42, 30 trials, and write versioned JSON under `benchmarks/results/`.

- **Capacity** checks text, repetitive bytes, UTF-8 and seeded random bytes at 0, 8, 32, 64, 128 and 256 bytes against 80, 160 and 240 ply limits. It compares raw and automatic compression. The report includes exact byte recovery, failed trials, padding, zero-bit moves, framing overhead, and the same append workload with and without packing.
- **Queries** generates local data and index PGNs for 10, 100 and 1000 rows. It records cold process startup and rebuild separately from warm query execution. The indexed and forced-scan paths read the same verified snapshot. Every execution checks returned keys against the workload. The report records decoded games at rebuild, warm candidate counts, matched pages, and the index's page cost.

Run timing measurements on an idle machine. Peak RSS in the reports is the process high-water mark. Capacity measurements time planning and exact verified replay. The query harness generates its fixture collection before measuring startup. No live requests are made.

## Smoke results

On Windows with Node 22.18.0 and chess.js 1.4.0, the quick runs recovered all three capacity samples. At 240 plies, 256 repetitive bytes fit in a compressed 30-byte segment using 60 plies. Packing four writes used one game at the same limit. Starting each write on a new page used five games, including the catalog. The 10-row query workload returned the same key through both paths, with one index candidate and ten scan candidates. The full trial matrix is pending.
