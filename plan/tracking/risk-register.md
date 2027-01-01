# Risk register

[Roadmap](../README.md) · [Research questions](research-questions.md)

Critical risks can invalidate the experiment or lose the current state. High risks can block a feature or produce misleading results. Medium risks affect usability and cost. All entries start open. Record evidence when closing them.

| Priority | Risk | Detection | Mitigation and fallback | Phase |
|---|---|---|---|---|
| Critical | Appending rewrites history | Compare previous UCI sequence and every old range | Lock the prefix during search. Reject a mismatched revision before replacement | 04–06 |
| Critical | Misread record boundary | Replay nonzero padding and forced turns | Enforce lengths, legal next ply and rolling CRC at every boundary | 05 |
| Critical | Page fork or missing predecessor | Compare exact prefixes and links | Block conflicts, recover from verified complete exports | 06, 12 |
| Critical | Torn local write | Crash around file or batch rename | Flush and atomically replace a verified page or publish a complete staged directory | 06, 13 |
| High | Older public snapshot mistaken for latest | Compare full UCI lists and expected last record | Keep local changes pending until every page is verified | 12 |
| High | One public upload includes unrelated rows from the same table | Inspect all records on each candidate page | Use a dedicated synthetic database and display full publication scope | 12 |
| Medium | Wrong move highlighted after page growth | Compare logical version, ordinal and ply bounds | Discard stale responses and scope offsets to a single record | 10–11 |
| Critical | Game terminates early | Replay reports terminal board before end | Filter, bounded alternate search, fail without append or try smaller parts | 04, 13 |
| Critical | Protocol drift | Frozen PGN decodes differently | Pin candidate rules, preserve legacy reader, halt incompatible writes | 05 |
| Critical | Corrupt newest version | CRC or incomplete assembly | Block affected recovery and restore verified games | 09, 16 |
| Critical | Silent loss of stored game | Compare to known complete export | Preserve independent PGN copies. A cold scan cannot discover every deletion | 06, 16 |
| Critical | Remote normalization changes moves | Compare returned UCI and bytes | Disable remote writes and retain local demo | 12 |
| Critical | Service usage unsuitable | Check terms and use-case guidance | Keep remote experiment limited or disabled | 12 |
| High | Import outcome uncertain | Timeout after POST | Reconcile the whole page via scan before retry | 12 |
| High | Concurrent writers | Lock collision or same-version conflict | One writer per namespace, stop on conflicting events | 06, 09 |
| High | Public or logged data | Inspect payload selection and logs | Use synthetic remote data, server-side tokens and redaction | 12, 16 |
| High | Partial scan or stale snapshot | Interrupted stream or missing schema | Publish complete generations only, mark stale and block writes | 06, 07 |
| High | Oversized PGN or expansion | Count bytes, plies, parts and output | Abort within budgets before allocation or publication | 05, 13, 16 |
| High | Index misses a matching row | Compare coverage and scan parity | Invalidate and scan before rebuilding | 14 |
| High | Excessive scan latency | Cold and warm measurements | Cache immutable validated state, use verified index | 14, 15 |
| High | Untrusted imports mimic records | Inspect source and record history | Use a controlled collection. CRC cannot establish ownership | 16 |
| Medium | Framing dominates small payloads | Measure body-to-frame ratio | Compact integers and benchmark representative rows | 02, 15 |
| Medium | Compressed data misattributed | Inspect selected field highlights | Show block precision and raw mode by default | 11, 13 |
| Medium | Trace too large or obsolete | Rapid selection and slow response tests | Load per part on demand, discard stale responses | 11 |
| Medium | Logical deletion mistaken for removal | View history after DELETE | Explain retained games and public visibility | 09, 11 |
