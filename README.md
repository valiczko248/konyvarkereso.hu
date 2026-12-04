# Könyvárkereső

Könyv-árösszehasonlító: keresés, kosár, és a kosár legolcsóbb
összeállítása a boltok között **szállítási díjjal együtt** (egzakt
optimalizálás, `src/optimizer.js`). A kosár nem csak a legolcsóbb
összeállítást adja vissza, hanem alternatívákat is (legkevesebb
webshopból, egyetlen webshopból), és darabszámot (mennyiséget) is kezel
— két példány ugyanabból a könyvből akár két különböző boltból is
jöhet, ha összességében az a legolcsóbb.

Szándékosan egyszerű és hordozható: **nincs külső adatbázis, nincs build
lépés**. Ugyanaz a kód fut helyben, GitHub + Vercelen és cPanelen. A
frontend (`public/`) egy önálló, prémium dizájnrendszerre épül (lásd a
`style.css` tetején a CSS-változókat) — sima HTML/CSS/JS, build nélkül.

## Felépítés

| Mappa / fájl | Mi ez |
|---|---|
| `public/` | Frontend (sima HTML/CSS/JS) |
| `data/catalog.json` | Boltok, könyvek, árak, kategóriák (jelenleg **demó adatok**) |
| `public/covers/` | Könyvborítók (a `coverImageUrl` mező mutat rájuk) |
| `src/app.js` | Express API + a `public/` kiszolgálása |
| `src/db.js` | Adatréteg — a JSON-t olvassa. Később csak ezt kell cserélni, ha adatbázis kell |
| `server.js` | Önálló szerver: helyben és cPanelen ez fut |
| `api/index.js` | Vercel serverless belépési pont (ugyanazt az appot adja át) |

## Helyben

```
npm install
npm start          # http://localhost:3000
npm test           # másik terminálban: API-ellenőrzés
```

## Vercel

A GitHub repo össze van kötve a Vercel projekttel: minden `main`-re
pusholt commit automatikusan élesedik. Környezeti változó nem kell.

## Költözés cPanelre

1. Töltsd fel a repó tartalmát (a `node_modules` nélkül) a szerverre,
   pl. cPanel → Git Version Control, vagy File Manager / FTP.
2. cPanel → **Setup Node.js App** → Create Application
   - Node.js verzió: 18 vagy újabb
   - Application root: a feltöltött mappa
   - **Application startup file: `server.js`**
3. „Run NPM Install”, majd Restart.

Ennyi — a frontendet és az API-t is a `server.js` szolgálja ki, adatbázis
nélkül. (Ha a tárhelyen nincs Node.js, a `public/` mappa statikusan is
feltölthető, de akkor a kosár-optimalizálót kliensoldalra kell hozni.)

## API

| Végpont | Leírás |
|---|---|
| `GET /api/health` | életjel |
| `GET /api/books` | teljes katalógus, legalacsonyabb árral |
| `GET /api/books/search?q=...` | keresés cím/szerző alapján (ékezet-független) |
| `POST /api/cart/compare` | body: `{"bookIds":["dune","1984"]}` → `plans` tömb (legolcsóbb / legkevesebb bolt / egyetlen bolt), szállítással együtt. Egy id többször is szerepelhet, ha több példány kell belőle |

## Adatok frissítése

A `data/catalog.json` szerkesztésével (boltok, könyvek, ajánlatok). Ha
később valódi árfeed-import kell, a script ezt a fájlt írja újra, vagy az
`src/db.js` cserélhető egy MySQL-t (cPanel) olvasó változatra.
