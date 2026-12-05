# Swim FIT Merger

Apple Watch pool swim + Polar H10 heart rate → one FIT file that Strava accepts.

- **Distance, laps, lengths, rests:** from the Apple Watch (Strava → activity → ⋯ → *Export Original*)
- **Heart rate, every second:** from the Polar H10 (Polar Flow web → workout → *Export* → FIT)
- Runs entirely in the browser; files are never uploaded. Installable as a PWA (iPhone: Safari → Share → *Add to Home Screen*), works offline.

**App:** https://rumpleristvan.github.io/swim-fit-merger/

## How the merge works

1. Both files are read and checked (header, CRC). The Watch file is recognised by its distance data, the Polar file by HR-only records.
2. The Watch structure (file_id, session, laps, events, developer fields) is copied byte for byte; avg/max HR from the H10 is added to every lap and the session.
3. Records are rebuilt at 1 Hz: H10 heart rate (nearest sample within 2 s, otherwise marked missing) and Watch distance.
4. Distance between two wall touches is spread over the swimming seconds of that length; Watch rests hold it constant.
   - A Watch rest that leaves less than 60 % of the typical length time to swim inside a normal-length interval (e.g. kickboard) is ignored for that length.
   - A "length" shorter than 15 s including rest is a push-off and is removed from records, its lap and the session.
5. A clock check compares the Watch's wrist HR with the H10 at ±90 s to spot clock offsets.
6. The output is re-read (CRC, structure) before it is offered for download.

## Project layout

```
src/fit/fit.ts        FIT reader/writer, CRC (no external SDK; untouched messages stay byte-identical)
src/merge/merge.ts    merge algorithm, file recognition, clock check, report
src/ui/               page logic, chart, saving (download / share sheet)
public/               manifest, service worker, icons
tests/unit/           Vitest unit tests on synthetic FIT files (tests/helpers/synth.ts)
tests/regression/     real swims - runs only when tests/fixtures/personal/ exists locally (never committed)
tools/python/         the original Python prototype (same output byte for byte)
```

## Development

```
npm ci
npm run dev        # local dev server
npm test           # unit + (local) regression tests
npm run typecheck
npm run build      # -> dist/
```

Pushing to `main` runs typecheck, tests and build in GitHub Actions and deploys `dist/` to GitHub Pages.
Personal workout files must never be committed (`*.fit` is git-ignored).
