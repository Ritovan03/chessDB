# Lichess import experiment

The local database is the reference copy. The adapter sends one request at a time to Lichess. An HTTP 429 pauses the queue for at least 60 seconds. A lost POST response triggers read-only discovery. A confirmed import requires the same ordered UCI moves and frame bytes in a fresh authenticated collection export. [API guidance](https://lichess.org/page/api-tips) · [Import schema](https://raw.githubusercontent.com/lichess-org/api/master/doc/specs/tags/games/api-import.yaml) · [Authenticated export schema](https://raw.githubusercontent.com/lichess-org/api/master/doc/specs/tags/games/api-games-export-imports.yaml)

Imports are public and may replicate earlier versions or deleted values from the same page. The live experiment is limited to a dedicated account collection and one synthetic page. Stop after rejection, a conflicting page, a changed mainline, missing rediscovery or an uncertain result. The scope of the experiment is a single round trip. Sustained database use needs a separate acceptable-use and reliability verdict. [Public visibility](https://lichess.org/paste) · [Terms](https://lichess.org/terms-of-service)

## Reproduce

1. Run `npm run verify:lichess`. The mocks cover arbitrary UTF-8 stream splits, comments, duplicate imports, lost responses, stale remote comparisons, and rate-limited reads.
2. For a separately authorized live test, set `LICHESS_TOKEN` and `LICHESSDB_ACCOUNT` in the server or CLI environment. Use a fresh account collection and synthetic data only.
3. Build and run `npm run lichess -- publish --data-dir data/synthetic` for a read-only plan against that account. Check the affected page and stored record counts. Add `--confirm-public-synthetic` to execute the experiment.
4. Run `npm run lichess -- restore --data-dir data/restored` to validate the authenticated stream and restore into a new directory. Compare with local SQL. For an HTTP read-only view, start the server with `LICHESSDB_MODE=lichess`.

An uncertain write exits without another POST. Rerun the read-only plan to see whether the expected snapshot appeared. Preserve the local copy and report normalized movetext or failed rediscovery before attempting another live write.

## Verdict

The integration is exercised offline. Live import, normalization and rediscovery have not been established. Remote mode remains explicit and local SQL works independently.
