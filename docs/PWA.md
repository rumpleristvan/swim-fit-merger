# PWA – áttekintés

A **PWA (Progressive Web App)** egy weboldal, amely néhány kiegészítéssel telepíthető alkalmazásként viselkedik. Nincs mögötte alkalmazásbolt vagy natív kód: ugyanaz a HTML, CSS és JavaScript fut, mint egy weboldalon. A böngésző három dolog alapján kezeli „appként”.

## A három alapelem

### 1. HTTPS

Biztonsági okból a böngészők csak titkosított kapcsolaton engedik a telepítést és a service workert. Nálunk ezt a **GitHub Pages** adja (https://rumpleristvan.github.io/swim-fit-merger/). Fejlesztés közben a `localhost` kivétel.

### 2. Webalkalmazás-manifest

Egy kis JSON fájl, amely leírja, hogyan nézzen ki az app telepítve: név, ikonok, színek, és hogy saját ablakban, böngészősáv nélkül induljon (`"display": "standalone"`). Ettől lesz kezdőképernyő-ikon és appszerű megjelenés.

### 3. Service worker

A PWA lényege: egy háttérben futó JavaScript, amely a böngésző és a hálózat között áll. Minden kérést elkap, és eldönti, hogy a hálózatról vagy a saját tárolójából (Cache Storage) szolgálja ki.

- **Első megnyitás:** elmenti az app fájljait (a lefordított JS-t és CSS-t is, az `index.html` hivatkozásai alapján), így később internet nélkül is betölt.
- **Frissítés:** ha van net, letölti az új változatot, a saját régi tárolóját pedig törli (a többi, ugyanazon a címen futó appét nem).

## Hogyan néz ki ez ebben a projektben

| Fájl | Szerep |
|---|---|
| `public/manifest.webmanifest` | Név („Swim FIT Merger” / „Swim FIT”), ikonok, kék témaszín, önálló ablak, magyar nyelv |
| `public/sw.js` | Service worker. Az oldalt (navigáció) **hálózatról** kéri, ha van net, így gyorsan frissül; különben a tárolóból tölti be. A lefordított JS/CSS fájlokat (a nevükben verziójelölő hash van) a **tárolóból** adja. A FIT fájlokat **soha nem tárolja**. |
| `public/icons/` | Ikonok: 192/512 px (Android, asztali gép), „maskable” változat (Android kerek/lekerekített ikonjaihoz), 180 px `apple-touch-icon` (iPhone). A `scripts/make_icons.py` generálja őket. |
| `index.html` | Hivatkozás a manifestre; Apple-specifikus metaadatok (`apple-touch-icon`, `apple-mobile-web-app-*`, állapotsor-stílus); `viewport-fit=cover` a teljes kijelzős megjelenéshez |
| `src/ui/style.css` vége | `env(safe-area-inset-*)`: a tartalom ne csússzon az iPhone állapotsora és a kijelző lekerekítése alá |
| `src/ui/main.ts` vége | A service worker regisztrálása (csak a kiadott változatban), és a „Főképernyőhöz adás” tipp iPhone Safariban |

### Új verzió kiadásakor

Ha változik az app, a `public/sw.js` elején lévő `CACHE` név verzióját érdemes léptetni (`v6` → `v7`). Így a telepített appok biztosan eldobják a régi tárolót. A `main` ágra feltöltés után a GitHub Actions automatikusan lefordítja és kirakja az új verziót; a telepített app a következő, internettel történő megnyitáskor frissül (iPhone-on: az app bezárása az alkalmazásváltóban, majd újranyitás).

## Hogyan dolgozik a böngészőben

- **Beolvasás:** a `File` API-val (`<input type="file">` vagy fogd-és-vidd) a kiválasztott fájlok tartalma a memóriába kerül.
- **Feldolgozás:** bájtszinten, `Uint8Array` és `DataView` segítségével (`src/fit/fit.ts`, `src/merge/merge.ts`).
- **Mentés:** sima letöltéssel (Blob + `<a download>`), vagy iPhone-on/Androidon a rendszer megosztás menüjével (**Web Share API**, `navigator.share({ files })`), például „Mentés a Fájlokba”.
- **Nincs szerver:** semmi nem kerül fel sehova, nincs mit feltörni, nincs üzemeltetési költség.

## Mit tud a PWA, és mit nem, a natív apphoz képest

**Előnyök**
- Egy kódbázis iPhone-ra, Androidra, Macre és Windowsra
- Nem kell App Store / Google Play, nincs jóváhagyás és fejlesztői díj
- Azonnali frissítés feltöltés után
- Offline működés, fájlok megnyitása és mentése

**Korlátok**
- Az **Apple Egészség (HealthKit)** webről nem érhető el, így a Watch-úszást nem lehet közvetlenül onnan olvasni. Ehhez natív app kell (Swift, vagy Capacitor + HealthKit plugin).
- iPhone-on a PWA-támogatás szűkebb, mint Androidon, és csak **Safariból** telepíthető. Az Apple az iOS-verziókkal változtat rajta; háttérfutás és egyes értesítések korlátozottak lehetnek.

## Hol érdemes olvasni

- **MDN Web Docs – Progressive web apps:** https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps
  A legmegbízhatóbb referencia; a manifest és a service worker minden mezője le van írva. Érdemes mellé elolvasni a „Using Service Workers” oldalt is.
- **web.dev – Learn PWA:** https://web.dev/learn/pwa
  Lépésenként felépített tanfolyam a Google Chrome-csapatától, sok példával.
- **A saját kód:** a `public/sw.js` kb. 30 sor, kommentekkel; az MDN mellett végigolvasva pontosan látszik, mi történik.
