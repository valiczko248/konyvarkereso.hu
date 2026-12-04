# Könyv-árösszehasonlító — backend

Express (Node.js) API. Szándékosan **egyetlen, hordozható kódbázis**: ugyanaz
a kód fut helyben, GitHub + Vercelen (fejlesztés/staging) és — amikor eljön
az ideje — cPanelen (éles) is, kódmódosítás nélkül.

Ezt a `src/app.js`-ben definiált Express-app teszi lehetővé, amit két
belépési pont importál:

- **`server.js`** — önálló szerver, ezt futtatod helyben (`npm start`) és
  ezt futtatja majd a cPanel is ("Setup Node.js App" → Application startup
  file: `server.js`).
- **`api/index.js`** — Vercel serverless belépési pont, ugyanazt az
  Express-appot adja át a Vercelnek.

Az adatbázis (PostgreSQL) **szándékosan külső szolgáltatónál van** (pl.
Supabase, Neon), nem magán a webszerveren — így a Vercel→cPanel költözéskor
csak a Node-szerver helye változik, az adatbázis és a `DATABASE_URL` ugyanaz
marad.

## Helyi fejlesztés

1. `npm install`
2. Hozz létre egy Postgres adatbázist (helyi, vagy ingyenes Supabase/Neon),
   és futtasd le rajta a `schema.sql`-t (a projekt gyökerében).
3. Másold le a `.env.example`-t `.env` néven, töltsd ki a `DATABASE_URL`-t.
4. `npm run seed` — betölt 3 minta-könyvet és 3 boltot teszteléshez.
5. `npm start` — elindítja a szervert a `http://localhost:3000` címen.
6. Másik terminálban: `npm test` — végigkéri az API-t, és ellenőrzi a
   válaszokat (health, keresés, kosár-összehasonlítás, hibaesetek).

## API végpontok

| Végpont | Leírás |
|---|---|
| `GET /api/health` | `{status:"ok"}` — életjel |
| `GET /api/books/search?q=...` | Könyvkeresés cím alapján (min. 2 karakter) |
| `POST /api/cart/compare` | Body: `{"bookIds":["<uuid>", ...]}` — visszaadja az egyszerű és a szállítás-tudatos optimalizált megoldást, boltonkénti lefedettséggel |

A `cart/compare` válasza:
```json
{
  "bookTitles": { "<uuid>": "Könyv címe" },
  "missingBookIds": ["<uuid, amire nincs ajánlat>"],
  "simple": { "totalCostHuf": 0, "assignment": {...}, "...": "..." },
  "optimized": { "totalCostHuf": 0, "assignment": {...}, "...": "..." },
  "coverage": { "<merchantId>": { "name": "...", "coveragePct": 100, "...": "..." } }
}
```

## Deploy Vercelre (GitHub-bal összekötve)

1. Told fel a repót GitHubra.
2. Vercel → "Import Project" → a GitHub repo kiválasztása.
3. A Vercel automatikusan felismeri a `vercel.json`-t és az `api/index.js`-t.
4. Environment Variables alatt add meg a `DATABASE_URL`-t (ugyanaz, mint
   helyben).
5. Deploy — a `https://<projekt>.vercel.app/api/health` végpontnak válaszolnia
   kell.

## Költözés cPanelre (amikor eljön az ideje)

1. cPanel → **Setup Node.js App** → Create Application.
2. Node.js verzió: 18 vagy újabb.
3. Application root: a projekt mappája a szerveren (pl. ide töltöd fel
   Git-ből vagy FTP-vel, a `node_modules` nélkül).
4. **Application startup file: `server.js`** (ez a kulcs — ez teszi
   lehetővé, hogy ne kelljen átírni semmit).
5. Environment Variables: `DATABASE_URL` (ugyanaz, mint Vercelen — a
   Postgres maradhat ugyanott, külső szolgáltatónál).
6. A cPanel felületén: "Run NPM Install" (ez telepíti a `package.json`
   függőségeit a szerveren).
7. Restart — a cPanel a megadott (sub)domainen kiszolgálja az appot.

Semmilyen kódsort nem kell emiatt megváltoztatni — a `server.js` pontosan
ugyanúgy működik cPanelen, mint helyben.

## Ha mégis MySQL-re váltanál (cPanel-only adatbázis)

Ha a végén úgy döntesz, hogy nem külső Postgres-t, hanem a cPanel-fiók saját
MySQL-adatbázisát használod, a `schema.sql`-t át kell írni (más típusnevek,
nincs `gen_random_uuid()`/`uuid` típus natívan, a `materialized view` helyett
sima view vagy cron-frissített tábla kell), és az `src/db.js`-t a `pg`
helyett a `mysql2` csomagra kell cserélni. Ez megoldható, de ezt a beállítást
(külső Postgres) azért javasoltuk, hogy ez a lépés **ne** legyen szükséges.
