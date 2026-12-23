# Swim FIT Merger

Apple Watch pool swim + Polar H10 heart rate → one FIT file that Strava accepts.

- **Distance, laps, lengths, rests:** from the Apple Watch (Strava → activity → ⋯ → *Export Original*)
- **Heart rate, every second:** from the Polar H10 (Polar Flow web → workout → *Export* → FIT)
- Runs entirely in the browser; files are never uploaded. Installable as a PWA (iPhone: Safari → Share → *Add to Home Screen*), works offline.

**App:** https://rumpleristvan.github.io/swim-fit-merger/

## Telepítés

Az alkalmazás telepítés nélkül is használható a fenti címen, böngészőből. Telepítve saját ikonnal indul, és az első megnyitás után internet nélkül is működik. A fájlok sosem kerülnek fel sehova, minden a készüléken történik.

### iPhone / iPad

1. Nyisd meg a címet **Safariban** (iPhone-on csak Safariból lehet a kezdőképernyőre tenni).
2. Koppints a **Megosztás** gombra (négyzet felfelé mutató nyíllal).
3. Válaszd a **Főképernyőhöz adás** pontot, majd a **Hozzáadás** gombot.
4. Nyisd meg egyszer az ikonról internetkapcsolattal; utána offline is indul.

Használat: a két fájlválasztóval a **Fájlok** appból választod ki az exportokat. A kész FIT-et a **„Megosztás / Mentés a Fájlokba”** gombbal mentsd el (telepített appból a sima letöltés iPhone-on nem mindig megbízható).

### Android

1. Nyisd meg a címet **Chrome-ban**.
2. Ha alul megjelenik az **Alkalmazás telepítése** sáv, koppints rá. Ha nem, a jobb felső **⋮** menüben válaszd az **Alkalmazás telepítése** pontot (régebbi Chrome-ban: **Hozzáadás a kezdőképernyőhöz**).
3. Erősítsd meg a **Telepítés** gombbal. Az app az alkalmazások közé és a kezdőképernyőre kerül.

Samsung Internet böngészőben: menü (☰) → **Oldal hozzáadása** → **Kezdőképernyő**.

Használat: a kész FIT a **Letöltések** mappába kerül, vagy a **Megosztás** gombbal közvetlenül máshová (pl. Google Drive) is küldheted.

### Mac / Windows

- **Chrome vagy Edge:** a címsor jobb szélén megjelenő telepítés ikon (monitor lefelé mutató nyíllal), vagy menü → **Mentés és megosztás** / **Alkalmazások** → **Telepítés**.
- **Safari (macOS Sonoma vagy újabb):** **Fájl** menü → **Hozzáadás a Dockhoz**.

A letöltött FIT a Letöltések mappába kerül. A Strava-feltöltés a webes felületen történik: strava.com/upload/select.

### Frissítés

Új verzió a `main` ágra feltöltés után néhány perccel kikerül; a telepített app a következő, internettel történő megnyitáskor magától frissül.

## A kiinduló fájlok letöltése

**Egyszerűbb út: az Egészség-export (ZIP).** iPhone: **Egészség** → profilkép → az összes egészségügyi adat exportálása, majd a kész ZIP-et AirDroppal vagy iCloud Drive-on a Macre. Az app a ZIP-ből kiolvassa az úszásokat (táv, hosszok, pihenők), és a legfrissebbet választja; több úszásnál lista jelenik meg. Ha a Polar Flow app szinkronizál az Egészség appba, az exportban a H10 pulzusa is benne van másodpercenként, így **H10-fájl sem kell**: elég a ZIP. Ha mégis megadsz H10-fájlt, az app annak az időpontja alapján keresi ki az úszást, és a pulzust abból veszi. A ZIP nagy (akár 1–2 GB kicsomagolva), ezért ezt az utat Macen érdemes használni; a fájl helyben marad, semmi nem kerül fel sehova.

**A korábbi út** továbbra is működik, változatlanul: a Strava és a Polar Flow mobilappjából nem lehet FIT fájlt exportálni, ezért mindkettőt a **webes felületről** kell letölteni. Macen ez egyszerű böngészőben megy, iPhone-on Safariban, **asztali webhely** módban.

### Asztali webhely kérése iPhone-on (Safari)

Nyisd meg az oldalt, koppints a címsor bal szélén az **aA** (vagy ☰) ikonra, majd válaszd az **Asztali webhely kérése** pontot. Így ugyanazok a menük jelennek meg, mint gépen.

### 1. Apple Watch-úszás a Stravából (Export Original) – a ZIP helyett

1. Nyisd meg a **strava.com** oldalt, és jelentkezz be.
2. Nyisd meg az Apple Watch-csal rögzített úszást (nem a Polar-edzést, ha az is fent van).
3. Az aktivitás oldalán a **⋯** menüben válaszd az **Export Original** pontot. A fájl neve általában `Evening_Swim.fit` vagy hasonló.

Gyorsabb út: az aktivitás azonosítóját (a címben a `/activities/` utáni szám) beírva közvetlenül is letölthető:

```
https://www.strava.com/activities/AZONOSÍTÓ/export_original
```

iPhone-on az azonosító a Strava appból is megszerezhető: aktivitás → **Megosztás** → **Link másolása**; a linket Safariban megnyitva látszik a cím.

Fontos: az **Export GPX** nem jó, mert abból hiányoznak a medencehosszok. Az **Export Original** kell.

### 2. Polar H10-felvétel a Polar Flow-ból (FIT export)

1. Nyisd meg a **flow.polar.com** oldalt, és jelentkezz be.
2. A **Napló**ban (Diary) nyisd meg ugyanannak az úszásnak a Polar-edzését.
3. Az edzés oldalán válaszd az **Exportálás** lehetőséget, majd a **FIT** formátumot (ne a TCX-et vagy GPX-et). A fájl neve általában `Vezetéknév_Keresztnév_ÉÉÉÉ-HH-NN_óó-pp-mm.FIT`.

Nem kell előtte a távot beírni a Flow-ban, és a Polar-edzést sem kell a Stravába feltölteni.

### 3. Egyesítés és feltöltés

1. iPhone-on mindkét fájl a **Fájlok → Letöltések** mappába kerül; Macen a Letöltések mappába.
2. Nyisd meg a Swim FIT appot, válaszd ki a két fájlt (a sorrend mindegy), és nyomd meg az **Egyesítés** gombot.
3. Mentsd el a kész fájlt (`Uszas_ÉÉÉÉ-HH-NN_AppleWatch_PolarH10.fit`).
4. Töröld a Stravából az eredeti Apple Watch-os aktivitást (lásd lent).
5. Töltsd fel az új fájlt: **strava.com/upload/select** → **Fájl kiválasztása**. iPhone-on ez is asztali webhely módban megy.

### Teendő a Stravában feltöltés előtt

Az eredeti Apple Watch-os aktivitást előbb töröld a Stravából (miután az *Export Original* fájlt már letöltötted), különben a Strava „Duplicate” hibával elutasítja az egyesített fájlt. A törléssel az aktivitás kudosai és hozzászólásai elvesznek.

## How the merge works

1. Both files are read and checked (header, CRC). The Watch file is recognised by its distance data, the Polar file by HR-only records.
2. The Watch structure (file_id, session, laps, events, developer fields) is copied byte for byte; avg/max HR from the H10 is added to every lap and the session.
3. Records are rebuilt at 1 Hz: H10 heart rate (nearest sample within 2 s, otherwise marked missing) and Watch distance.
4. Distance between two wall touches is spread over the swimming seconds of that length; Watch rests hold it constant.
   - A Watch rest that leaves less than 60 % of the typical length time to swim inside a normal-length interval (e.g. kickboard) is ignored for that length.
   - A "length" shorter than 15 s including rest is a push-off and is removed from records, its lap and the session.
   - In open water the distance points are GPS samples, not lengths: neither rule applies, the distance is kept.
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

More on how the PWA works (manifest, service worker, offline, iPhone specifics): [docs/PWA.md](docs/PWA.md) (Hungarian).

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

A kód felépítése, nyelvei és fájlonkénti leírása: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) (magyarul).
