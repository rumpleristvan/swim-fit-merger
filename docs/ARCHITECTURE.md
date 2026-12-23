# Architektúra és kódtérkép

Ez a leírás segít eligazodni a kódban: milyen nyelven készült, melyik fájl mire való, és hogyan halad végig egy úszás adata a programon. Érdemes a GitHubon a kód mellett nyitva tartani.

## 1. Nagy kép

A Swim FIT Merger egy **weboldal, amely telepíthető alkalmazásként is működik** (PWA, lásd [PWA.md](PWA.md)). Szerver nincs: minden számítás a böngészőben, a telefonon vagy a gépen fut.

| Mi | Mire való |
|---|---|
| **TypeScript** (`.ts`) | A program nyelve. A JavaScript egy változata típusokkal: minden változónál és függvénynél meg van adva, milyen adatot vár (szám, szöveg, lista…). Így a hibák nagy része már fordításkor kiderül. A böngésző végül sima JavaScriptet futtat, erre a Vite fordítja le. |
| **HTML** (`index.html`) | Az oldal szerkezete: fejléc, fájlválasztók, gombok, eredménypanel. |
| **CSS** (`src/ui/style.css`) | A megjelenés: színek, betűk, elrendezés, világos/sötét mód, telefonos nézet. |
| **Node.js + npm** | Fejlesztői eszközök futtatása a gépen (nem része a kész appnak). Az `npm` telepíti a `package.json`-ban felsorolt csomagokat. |
| **Vite** | Fejlesztői szerver (`npm run dev`) és fordító (`npm run build`): a TypeScriptből és CSS-ből kész, tömörített fájlokat készít a `dist/` mappába. |
| **Vitest** | Tesztfuttató (`npm test`): automatikusan ellenőrzi, hogy a számítások helyesek. |
| **GitHub Actions** | Minden feltöltés után a GitHub gépén lefut a típusellenőrzés, a teszt és a fordítás, majd kiteszi az oldalt (CI/CD). |
| **GitHub Pages** | Ingyenes tárhely, innen érhető el az app: https://rumpleristvan.github.io/swim-fit-merger/ |
| **Python** (`tools/python/`) | Az első, prototípus változat. Ugyanazt csinálja, mint a TypeScript-motor, bájtra azonos eredménnyel; referenciaként maradt meg. |

A kód **három rétegre** oszlik, ahogy a fejlesztési tervben is szerepelt. A rétegek csak „lefelé” hivatkoznak egymásra, így a motor (fit + merge) böngésző nélkül is használható, például a tesztekben vagy egy későbbi mobilappban.

```mermaid
flowchart TD
  UI["src/ui/ — felület<br/>main.ts, chart.ts, style.css"] --> MERGE["src/merge/merge.ts — egyesítési algoritmus"]
  UI --> FIT
  MERGE --> FIT["src/fit/fit.ts — FIT fájl olvasása és írása"]
  TESTS["tests/ — automatikus tesztek"] --> MERGE
  TESTS --> FIT
```

## 2. Mappaszerkezet

```
index.html              az oldal HTML-je (a Vite ebből indul)
src/
  fit/fit.ts            FIT olvasó/író, CRC számítás – nincs benne semmi úszás-specifikus
  merge/merge.ts        az egyesítés: fájlfelismerés, pihenők, hosszok, pulzus, jelentés
  ui/main.ts            a felület logikája: fájlbetöltés, gombok, jegyzetek, mentés, PWA
  ui/chart.ts           a táv + pulzus grafikon (SVG)
  ui/style.css          megjelenés
  vite-env.d.ts         egy sor: a Vite típusait teszi elérhetővé
public/                 változatlanul kikerülő fájlok
  manifest.webmanifest  az app neve, ikonja, színe (telepítéshez)
  sw.js                 service worker (offline működés)
  icons/                ikonok (scripts/make_icons.py rajzolja)
tests/
  helpers/synth.ts      kitalált (szintetikus) Watch- és Polar-fájlok előállítása
  unit/                 egységtesztek (fit, merge)
  regression/           valódi úszások – csak helyben fut, a saját fájlok nincsenek a repóban
tools/python/           az eredeti Python prototípus
.github/workflows/ci.yml  a GitHub Actions folyamat
package.json            projektleírás, parancsok (npm run …), fejlesztői csomagok
tsconfig.json           TypeScript-beállítások (pl. szigorú típusellenőrzés)
vite.config.ts          Vite-beállítás (a /swim-fit-merger/ útvonal a GitHub Pages miatt)
```

## 3. Egy úszás útja a programon át

```mermaid
sequenceDiagram
  participant U as Felhasználó
  participant UI as ui/main.ts
  participant F as fit/fit.ts
  participant M as merge/merge.ts
  U->>UI: kiválaszt két fájlt
  UI->>F: parseFit(bájtok) – mindkét fájlra
  UI->>M: describe(fájl) – Watch vagy Polar? előnézet
  U->>UI: Egyesítés
  UI->>M: mergeSwim(watch, polar, beállítások)
  M->>F: parseFit, majd buildFile (új fejléc + CRC)
  M-->>UI: { bytes, report }
  UI->>F: parseFit(eredmény) – visszaolvasás ellenőrzésként
  UI->>U: számok, jegyzetek, grafikon, letöltés / megosztás
```

## 4. A FIT formátum dióhéjban

A FIT a Garmin bináris sportadat-formátuma; a Strava, a Polar és az Apple-exportok is ezt használják.

- **Fejléc** (14 bájt): a „.FIT” aláírás és az adatrész hossza.
- **Üzenetek** egymás után. Kétféle van:
  - *definíciós üzenet*: leírja, hogy egy üzenettípus (pl. `record` = mérési pont, `lap` = szakasz, `session` = összesítés, `event` = start/stop) milyen mezőkből áll, hány bájtosak és milyen típusúak;
  - *adatüzenet*: a tényleges értékek, a hozzá tartozó definíció szerint.
  A definíciókat egy „helyi szám” (0–15) köti össze az adatokkal, ezért ugyanaz a fájl menet közben újra is definiálhat egy típust.
- **CRC**: a fájl végén egy ellenőrzőösszeg. Ha egyetlen bájt is megváltozik, a CRC nem stimmel – ezért kell minden módosítás után újraszámolni.

Az értékek egész számok, egy rögzített skálával: a táv centiméterben (`2500` = 25 m), az idő másodpercben 1989. 12. 31. óta (ez a FIT „korszakkezdete”, `FIT_EPOCH`), az időtartam ezredmásodpercben.

**Miért saját olvasó/író a Garmin SDK helyett?** A Watch-fájl minden üzenetét bájtra érintetlenül kell továbbadni (pl. a Strava saját fejlesztői mezőit). A saját olvasó minden üzenet eredeti bájtjait is megőrzi (`raw`), így csak azt kell újraírni, amit szándékosan megváltoztatunk.

## 5. Fájlonként

### `src/fit/fit.ts` – FIT olvasó és író

| Elem | Mit csinál |
|---|---|
| `FIT_EPOCH`, `MSG` | Állandók: a FIT-időszámítás kezdete, az üzenettípusok számai (`RECORD = 20`, `LAP = 19` …). |
| `crc16()` | A FIT ellenőrzőösszege. Ha a fájlra a végén lévő CRC-vel együtt futtatjuk, 0-t ad – így ellenőrizzük a beolvasott fájlt. |
| `parseFit()` | Végigolvassa a fájlt: ellenőrzi a fejlécet és a CRC-t, majd üzenetenként szétszedi. Minden adatüzenetnél eltárolja az eredeti bájtokat (`raw`) és a kiolvasott számértékeket (`vals`, mezőszám szerint – pl. `vals[3]` a pulzus, `vals[5]` a táv, `vals[253]` az időbélyeg). |
| `dataMessages()` | Kiszűri egy típus adatüzeneteit, pl. az összes `record`-ot. |
| `encodeDefinition()`, `encodeDefinitionWith()` | Új definíciós üzenetet állítanak elő; az utóbbi egy meglévőt egészít ki új mezőkkel (így kerül az átlag/max pulzus a szakaszokba). |
| `buildFile()` | Az új üzenetekből kész fájlt készít: frissíti a fejlécben a hosszt és a fejléc-CRC-t, a végére odaírja a fájl-CRC-t. |

### `src/merge/merge.ts` – az egyesítés

Ez a program „agya”. A fő függvény a `mergeSwim()`; a lépései a kódban kommentekkel (`// --- …`) vannak elválasztva:

1. **Polar pulzus** – a H10-fájl `record` üzeneteiből egy idő → pulzus táblázat. A `nearest()` megkeresi egy adott másodperchez a legközelebbi mintát (legfeljebb 2 mp eltéréssel; ha nincs, a másodperc „hiányzó” marad – nem találunk ki adatot).
2. **Watch időablak** – a `session` üzenetből az úszás kezdete és hossza. Ha a Polar-felvétel nem fedi le, hibaüzenet (pl. rossz napot választottál).
3. **Pihenők** – a Watch `event` üzeneteiből (stop → start párok). Az azonos másodpercben lévő események eredeti sorrendje számít (ez volt a december 3-i hiba oka).
4. **Távolságpontok** – a Watch medencehosszonként rögzít távolságot (falérintés). Itt dől el két különleges eset:
   - **elrugaszkodás**: ha egy „hossz” a pihenőkkel együtt is 15 mp-nél rövidebb, kivesszük a távból (`shortS` beállítás);
   - **tévesen jelzett pihenő** (pl. deszkás lábtempó): ha a pihenő után a tipikus hosszidő 60%-ánál kevesebb úszás maradna, a pihenőt arra a hosszra figyelmen kívül hagyjuk (`minFrac`).
   A tipikus hosszidő a pihenő nélküli hosszok mediánja.
   Nyílt vízen a távolságpontok GPS-minták, nem hosszok (`isPoolSwim()`), ezért ott egyik szabály sem érvényes, és a táv változatlan marad.
5. **Másodpercenkénti táv** – két falérintés között a távot az úszással töltött másodpercekre egyenletesen osztjuk el; pihenő alatt nem nő. Ettől tud a Strava tempógörbét rajzolni.
6. **Kimenet** – a Watch-fájl üzeneteit a rekordokig változatlanul átmásoljuk, a szakaszokhoz és az összesítéshez hozzáírjuk a H10 átlag/max pulzusát, majd másodpercenként egy új `record` üzenetet írunk (idő, pulzus, táv). Végül `buildFile()`.
7. **Jelentés** – minden, amit a felület kiír: átlag/max pulzus, pihenők, javított hosszok, figyelmeztetések, óraszinkron.

További függvények:

| Elem | Mit csinál |
|---|---|
| `describe()` | Felismeri, melyik fájl az óráé (van benne táv) és melyik a pántté (csak pulzus), és előnézeti adatokat ad. Ezért mindegy, melyik fájl melyik mezőbe kerül. |
| `clockCheck()` | A Watch saját csuklós pulzusát összeveti a H10-ével ±90 mp eltolással (korreláció). Ha eltolással sokkal jobb az egyezés, figyelmeztet, hogy a két óra ideje eltér. |
| `pyRound()` | Kerekítés pontosan úgy, ahogy a Python csinálja (a .5-öt a páros felé) – ettől bájtra azonos a TypeScript és a Python kimenete. |
| `DEFAULT_OPTIONS` | Az alapbeállítások: 15 mp elrugaszkodás-határ, 2 mp pulzustolerancia, 60%-os hihetőségi határ. |

### `src/health/` – az Egészség-export (ZIP) mint Watch-bemenet

Az `xml.ts`, `units.ts`, `export.ts`, `zip.ts` és `read.ts` a watch-fit repóból másolt export-olvasó: a ZIP tartalomjegyzékéből megkeresi az `export.xml`-t, a böngésző kicsomagolójával darabonként olvassa, és csak az edzéseket, valamint a kért típusú mintákat (távolság, pulzus) tartja meg egy időablakban. A `watchSwim.ts` ebből a Strava „Export Original” fájljával azonos szerkezetű Watch FIT-et épít (időzítő-események a szakaszok körül, köridők, távolság hosszonként, a végén a rekordok), így a `mergeSwim()` változatlanul dolgozik rajta. Ha az exportban más app (Polar Flow) írt pulzust az úszás idejére, abból H10-szerű pulzus-FIT készül, és a H10-fájl elhagyható. A december 1-jei és 3-i úszáson a ZIP-es út ugyanazt a távot, pihenőszámot és pulzust adja, mint a Strava-fájl (`tests/regression/health-export.test.ts`, csak helyben, személyes adattal fut).

### `src/ui/main.ts` – a felület

- Fájlbetöltés (gomb vagy húzás) → `parseFit` + `describe` → a két mező kitöltése.
- **Egyesítés** gomb → `mergeSwim`, majd a kész fájl visszaolvasása `parseFit`-tel (CRC és szerkezet ellenőrzése).
- A jegyzetek (zöld pipa / sárga figyelmeztetés) a jelentésből készülnek; a szövegek `textContent`-tel kerülnek az oldalra, így egy fájlnévben lévő különleges karakter sem okozhat gondot.
- **Mentés**: letöltés, illetve telefonon a rendszer megosztás menüje (Web Share API – „Mentés a Fájlokba”).
- A végén: iPhone-on a telepítési tipp, és a service worker regisztrálása (csak a kiadott változatban).

### `src/ui/chart.ts` – grafikon

SVG-rajz: kék terület a megtett táv, piros vonal a H10-pulzus, szürke sáv a pihenők. A `ResizeObserver` miatt átméretezéskor újrarajzolódik.

### `public/sw.js`, `public/manifest.webmanifest`

A PWA-réteg; részletesen a [PWA.md](PWA.md)-ben.

## 6. Tesztek

A `tests/` mappában lévő fájlokat a Vitest futtatja (`npm test`). Egy teszt így néz ki: előállít egy bemenetet, lefuttatja a függvényt, és az `expect(...)` sorokkal ellenőrzi az eredményt.

- `tests/helpers/synth.ts` – kitalált, de valósághű Watch- és Polar-fájlokat gyárt, így a tesztekhez nem kell személyes adat.
- `tests/unit/fit.test.ts` – CRC, beolvasás, sérült fájl elutasítása.
- `tests/unit/merge.test.ts` – egyesítés, pihenők, elrugaszkodás, deszkás hossz, hiányzó pulzus, rossz fájlpár.
- `tests/regression/swim-merge.test.ts` – a két valódi úszásra (dec. 1. és 3.) ellenőrzi, hogy a kimenet **bájtra** azonos a Stravában ellenőrzött fájlokkal. Csak akkor fut, ha a fájlok helyben megvannak (`tests/fixtures/personal/`), a repóba nem kerülnek fel.

## 7. A CI/CD folyamat (`.github/workflows/ci.yml`)

Minden `main` ágra történő feltöltéskor a GitHub egy virtuális gépen:

1. letölti a kódot és telepíti a Node.js-t,
2. `npm ci` – telepíti a csomagokat pontosan a `package-lock.json` szerinti verziókban,
3. `npm run typecheck` – TypeScript típusellenőrzés,
4. `npm test` – tesztek,
5. `npm run build` – fordítás a `dist/` mappába,
6. kiteszi a `dist/` tartalmát a GitHub Pagesre.

Ha bármelyik lépés hibát talál, a kiadás elmarad – a működő változat marad kint.

## 8. Hogyan érdemes olvasni

1. `README.md` – mit csinál az app.
2. `src/merge/merge.ts` – a fájl eleji komment és a `mergeSwim()` lépései (ez a lényeg).
3. `src/fit/fit.ts` – ha érdekel, hogyan épül fel a FIT fájl.
4. `tests/unit/merge.test.ts` – a tesztek rövid, olvasható példák arra, mit vár el a program.
5. `src/ui/main.ts` – hogyan kapcsolódik a felület a motorhoz.
6. `tools/python/swimmerge.py` – ugyanez Pythonban, ha az ismerősebb.

### Helyi futtatás a Macen

```
git clone https://github.com/rumpleristvan/swim-fit-merger
cd swim-fit-merger
npm ci          # egyszer: csomagok telepítése (Node.js kell hozzá)
npm run dev     # fejlesztői szerver, a kiírt címen megnyitható; mentéskor azonnal frissül
npm test        # tesztek
```

## 9. Szójegyzék

| Kifejezés | Jelentés |
|---|---|
| `Uint8Array`, `DataView` | Bájttömb és annak olvasója – így dolgozik a program a bináris FIT adattal. |
| `interface`, `type` | TypeScript-típusleírás: milyen mezői vannak egy adatnak (pl. `MergeReport`). |
| `export` / `import` | Egy fájl így teszi elérhetővé, illetve így használja egy másik fájl függvényeit. |
| CRC | Ellenőrzőösszeg, ami minden bájtváltozást kimutat. |
| CI/CD | Folyamatos integráció/kiadás: automatikus ellenőrzés és közzététel feltöltéskor. |
| PWA | Telepíthető, offline is működő weboldal. |
| Regressziós teszt | Azt ellenőrzi, hogy egy korábban jó eredmény egy későbbi módosítás után is ugyanaz maradt. |
