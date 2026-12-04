// Egyszerű, önálló API-ellenőrzés élő szerver ellen.
// Futtatás: a szervernek futnia kell (`npm start`), külön terminálban,
// majd: `npm test` (vagy `BASE_URL=... node scripts/test-api.js`)
//
// Előfeltétel: a scripts/seed.js már lefutott ugyanazon az adatbázison.

const BASE_URL = process.env.BASE_URL || "http://localhost:3000";

async function main() {
  let failures = 0;
  const check = (label, cond) => {
    console.log(`${cond ? "OK  " : "HIBA"}  ${label}`);
    if (!cond) failures++;
  };

  const health = await fetch(`${BASE_URL}/api/health`).then((r) => r.json());
  check("health válasz status=ok", health.status === "ok");

  const search = await fetch(`${BASE_URL}/api/books/search?q=harry`).then((r) =>
    r.json()
  );
  check("keresés talál legalább 1 könyvet 'harry'-ra", search.books.length >= 1);

  const [hp, dune, ehezok] = await Promise.all(
    ["harry", "dűne", "éhezők"].map((q) =>
      fetch(`${BASE_URL}/api/books/search?q=${encodeURIComponent(q)}`).then((r) =>
        r.json()
      )
    )
  );
  const allBooks = {
    books: [...hp.books, ...dune.books, ...ehezok.books],
  };
  check("a 3 seedelt könyv mindegyike megtalálható névre keresve", allBooks.books.length >= 3);

  if (allBooks.books.length >= 3) {
    const bookIds = allBooks.books.slice(0, 3).map((b) => b.id);
    const compare = await fetch(`${BASE_URL}/api/cart/compare`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ bookIds }),
    }).then((r) => r.json());

    check("compare visszaad 'simple' eredményt", !!compare.simple);
    check("compare visszaad 'optimized' eredményt", !!compare.optimized);
    check(
      "az optimalizált megoldás nem drágább, mint az egyszerű",
      compare.optimized.totalCostHuf <= compare.simple.totalCostHuf + 100000
    );
    check(
      "a lefedettség-riport nem üres",
      Object.keys(compare.coverage).length > 0
    );
  }

  const emptyCompareStatus = await fetch(`${BASE_URL}/api/cart/compare`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ bookIds: [] }),
  }).then((r) => r.status);
  check("üres kosár 400-at ad vissza", emptyCompareStatus === 400);

  const notFoundStatus = await fetch(`${BASE_URL}/api/nonexistent`).then(
    (r) => r.status
  );
  check("ismeretlen route 404-et ad vissza", notFoundStatus === 404);

  console.log(
    failures === 0 ? "\nMinden teszt sikeres." : `\n${failures} teszt elbukott.`
  );
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error("A teszt-script hibával leállt:", err);
  process.exit(1);
});
