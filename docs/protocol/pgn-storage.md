# Local PGN storage and recovery

Build with `npm run build` to use the modules from `dist/`. `encodeGame(bytes)` produces a legal PGN from raw bytes. `decodeGame(pgn, bitLength)` recovers the original bits using the supplied length. For an independently decodable preview, use `encodePreview(bytes)` and `decodeLegacy(pgn)`. The preview carries its own length and checksum. Local database discovery skips previews and reports standalone LDB1 database records as requiring migration.

The [LDB2 protocol](../../plan/architecture/protocol-v2.md) uses the full standard-chess history, filters moves that would end the game, and sorts eligible moves by UCI. Each frame's last move may include zero padding. The next frame starts on a fresh ply on the same board. `decodePage(pgn)` returns verified record bodies, running checksums, header bit spans and inclusive ply ranges. Header and move bit offsets are relative to the segment. The first segment includes the page prefix. Removing PGN tags and comments preserves recovery.

## Opening a local namespace

Call `openLocalDatabase(dataDir)` to open the directory and scan its `games/` collection. It returns an engine and an asynchronous `close` function. Await `close()` on orderly shutdown. `engine.execute` binds [local SQL](../sql/local-sql.md) against the recovered catalog. `encodeRecord` produces the raw record body passed to `engine.append`. The first data record must be a catalog.

A local write first tries to extend the active page. If the record cannot fit, it tries a fresh page linked to the predecessor's last verified CRC. If a complete record still fails to fit, the planner can split it across fresh pages. Each placement has a 240-ply ceiling and a 4,096-attempt search budget. The statement has a 65,536-attempt limit. Set `LICHESSDB_COMPRESSION=auto` to consider zlib alongside raw bytes.

Local publication stages and flushes the PGN before renaming it into the collection. A multipart batch uses one directory rename after every part has been staged and verified. The reader exposes a multipart event only after its whole-record length and CRC match. On systems that support directory sync, publication also flushes directory metadata.

Recovery enumerates final PGNs and ignores staging files. It selects the longest compatible copy of each page by exact UCI prefix and checks predecessor links and versions. A broken authoritative chain blocks ordinary reads. After a failed rebuild, `engine.status()` exposes the last verified snapshot for diagnosis. A complete older ending can still look valid if the entire newer suffix or final page is missing. Keep a separate export to detect that loss.

## Writer lock recovery

Only one writer may open the namespace. After a crash, inspect the lock with `LocalPgnStore.readLock(dataDir)`. After confirming the owner process has exited, pass that exact owner to `LocalPgnStore.recoverStaleLock(dataDir, owner)`. Recovery checks that the lock still belongs to the confirmed owner and refuses to clear a live writer's lock. Then reopen normally and let discovery verify the stored games.

Run `npm run verify` for the offline suite or `npm run verify:rebuild` for focused restart, rollover and publication tests. The [frozen PGNs](../../tests/fixtures/pgn/) and [expected frame bytes](../../tests/fixtures/records/) come from the worked protocol examples and are checked independently of the encoder.
