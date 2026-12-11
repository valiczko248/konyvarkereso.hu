# Könyvárkereső

Könyv-árösszehasonlító: keresés, kosár, és a kosár legolcsóbb
összeállítása a boltok között **szállítási díjjal együtt** (egzakt
optimalizálás, `public/optimizer.js`). A kosár nem csak a legolcsóbb
összeállítást adja vissza, hanem alternatívákat is (legkevesebb
webshopból, egyetlen webshopból), és darabszámot (mennyiséget) is kezel
— két példány ugyanabból a könyvből akár két különböző boltból is
jöhet, ha összességében az a legolcsóbb.

**Tisztán statikus**: nincs szerver, nincs backend, nincs build lépés —
a katalógus-keresés és a kosár-optimalizáló is a böngészőben fut. A
`public/` mappa feltöltve (FTP, Git, bármi) bármilyen statikus
tárhelyen működik: Vercelen, cPanelen, vagy bárhol, ahol csak fájlokat
lehet kiszolgálni.

## Felépítés

| Mappa / fájl | Mi ez |
|---|---|
| `public/` | A teljes, önálló statikus site (HTML/CSS/JS) — ez kerül fel a tárhelyre |
| `public/data/catalog.json` | Boltok, könyvek, árak, kategóriák. A **Booksi** bolt valódi, feedből importált adat (`merchants[].dataSource: "real"`), a többi egyelőre **demó adat** |
| `public/covers/` | Könyvborítók (a `coverImageUrl` mező mutat rájuk) |
| `public/catalog.js` | Adatréteg — betölti és indexeli a `data/catalog.json`-t, keresés/szűrés |
| `public/booksApi.js` | Könyv-DTO-k (ár, ajánlatok) a `catalog.js` fölött |
| `public/optimizer.js` | Kosár-optimalizáló (MIP, `vendor/lp-solver.js`-re épül) |
| `public/cartApi.js` | A kosár-összehasonlítás összerakása (tervek, rangsor) |
| `public/vendor/lp-solver.js` | Vendorolt `javascript-lp-solver` böngésző-build |
| `scripts/static-server.js` | Csak helyi fejlesztéshez: a `public/`-ot szolgálja ki (Node beépített modulokkal) |

## Helyben

```
npm install
npm start          # http://localhost:3000
```

## Vercel

A GitHub repo össze van kötve a Vercel projekttel: minden `main`-re
pusholt commit automatikusan élesedik, a `public/` mappát statikusan
szolgálja ki (`vercel.json` → `outputDirectory`).

## Költözés cPanelre (vagy bármilyen más statikus tárhelyre)

Nincs szükség Node.js App / Passenger beállításra — a `public/` mappa
tartalmát kell feltölteni a tárhely dokumentum-gyökerébe (FTP-vel,
File Managerrel, Git Version Controllal, bármivel). Ennyi; a keresés
és a kosár-optimalizáló is a böngészőben fut, nincs mit elindítani a
szerveren.

## Adatok frissítése

Kézzel a `public/data/catalog.json` szerkesztésével (boltok, könyvek,
ajánlatok).

### Valódi árfeed: Booksi

A [Booksi](https://booksi.hu) a **Pepita feed 1.0** (XML) formátumban
teszi közzé a termék- és ár/készlet-adatait. A `scripts/import-booksi.js`
ezt tölti le, és a `public/data/catalog.json`-ba írja (a `booksi` bolt +
hozzá tartozó könyvek/ajánlatok cseréjével — újrafuttatva nem
halmozódik, csak frissül):

```
npm run import:booksi
```

Csak olyan terméket vesz fel könyvként, aminek van ISBN-je
(`StructuredId`) — a könyvcsomagokat (nincs ISBN-jük) kihagyja, mert
nem illenek az "egy könyv — több bolt" összehasonlítás modelljébe. A
szállítási díj (1490 Ft) a bolt ÁSZF-jében szereplő legolcsóbb
belföldi módra (FOXPOST/MPL csomagautomata) épül; nyilvánosan rögzített,
mindig érvényes ingyenes szállítási küszöb nincs, ezért azt a script
nem állítja be (nem kitalált adat).

A `scripts/lib/pepita-feed.js` a feed-formátum beolvasása — ha egy
másik bolt is Pepita feedet használ, elég hozzá egy új, rövid
`scripts/import-<bolt>.js` driver (lásd a Booksi-s script szerkezetét),
ami a saját kategória-besorolását és bolt-adatait (szállítási díj stb.)
adja meg. Az importáló script Node-ot igényel (`npm run import:booksi`
helyben fut, nem a böngészőben), a frissített `catalog.json`-t aztán
fel kell tölteni a tárhelyre.
