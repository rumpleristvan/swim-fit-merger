# Notes for Claude

- UI text is Hungarian; code and comments are English.
- `src/merge/merge.ts` must stay byte-compatible with `tools/python/swimmerge.py` for the same inputs.
  The regression test (tests/regression) pins the hashes of files verified on Strava; if an intended change
  alters the output, re-verify on Strava and update the hashes in the same commit.
- Never commit personal FIT files or Health exports (tests/fixtures/personal/ is git-ignored).
- `src/health/{xml,units,export,zip,read}.ts` are copied from rumpleristvan/watch-fit; keep fixes in sync. `src/health/watchSwim.ts` must keep producing a Watch FIT that `mergeSwim()` reads like Strava's export (all other messages before the records).
- Run `npm run typecheck && npm test && npm run build` before pushing.
