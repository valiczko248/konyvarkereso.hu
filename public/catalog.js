// Katalógus-réteg a böngészőben — a korábbi szerver-oldali src/db.js
// pontos megfelelője, csak a data/catalog.json-t fetch-csel tölti be
// (nem require-rel, mert itt nincs Node/szerver). A statikus tárhelyek
// (cPanel, Vercel is statikusan) mind egyformán ki tudják szolgálni.
(function () {
  const norm = (s) =>
    String(s || "")
      .toLocaleLowerCase("hu")
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "");

  let catalog = null;
  let booksById, merchantsByBook, typesByBook;
  let loadingPromise = null;

  function buildIndexes() {
    booksById = new Map(catalog.books.map((b) => [b.id, b]));

    // bookId -> Set<merchantId>, csak a készleten lévő ajánlatokból.
    merchantsByBook = new Map();
    for (const o of catalog.offers) {
      if (o.inStock === false) continue;
      if (!merchantsByBook.has(o.bookId)) merchantsByBook.set(o.bookId, new Set());
      merchantsByBook.get(o.bookId).add(o.merchantId);
    }

    // bookId -> Set<"new"|"used">, az ajánlatok tényleges állapotából.
    typesByBook = new Map();
    for (const o of catalog.offers) {
      if (o.inStock === false) continue;
      const type = String(o.condition || "new").startsWith("used") ? "used" : "new";
      if (!typesByBook.has(o.bookId)) typesByBook.set(o.bookId, new Set());
      typesByBook.get(o.bookId).add(type);
    }
  }

  function load() {
    if (!loadingPromise) {
      loadingPromise = fetch("/data/catalog.json")
        .then((r) => r.json())
        .then((data) => {
          catalog = data;
          buildIndexes();
        });
    }
    return loadingPromise;
  }

  function matchesCategories(b, categories) {
    return !categories || categories.length === 0 || categories.includes(b.category);
  }

  function matchesMerchants(b, merchantIds) {
    if (!merchantIds || merchantIds.length === 0) return true;
    const set = merchantsByBook.get(b.id);
    return !!set && merchantIds.some((m) => set.has(m));
  }

  function matchesTypes(b, types) {
    if (!types || types.length === 0) return true;
    const set = typesByBook.get(b.id);
    return !!set && types.some((t) => set.has(t));
  }

  function searchBooks(q, categories, merchantIds, types, limit = 50) {
    const nq = norm(q);
    return catalog.books
      .filter((b) => matchesCategories(b, categories))
      .filter((b) => matchesMerchants(b, merchantIds))
      .filter((b) => matchesTypes(b, types))
      .filter((b) => norm(b.title).includes(nq) || b.authors.some((a) => norm(a).includes(nq)))
      .sort((a, b) => a.title.localeCompare(b.title, "hu"))
      .slice(0, limit);
  }

  function listBooks(categories, merchantIds, types) {
    return catalog.books
      .filter((b) => matchesCategories(b, categories))
      .filter((b) => matchesMerchants(b, merchantIds))
      .filter((b) => matchesTypes(b, types))
      .sort((a, b) => !!b.coverImageUrl - !!a.coverImageUrl || a.title.localeCompare(b.title, "hu"));
  }

  function listCategories() {
    return [...new Set(catalog.books.map((b) => b.category).filter(Boolean))].sort((a, b) =>
      a.localeCompare(b, "hu")
    );
  }

  function listMerchants() {
    return catalog.merchants.map((m) => ({ id: m.id, name: m.name, real: m.dataSource === "real" }));
  }

  function booksWithOffers() {
    return catalog.books.filter((b) => (merchantsByBook.get(b.id)?.size || 0) > 0);
  }

  function isoWeekSeed(date = new Date()) {
    const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
    d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
    const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    const week = Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
    return d.getUTCFullYear() * 100 + week;
  }

  function seededShuffle(arr, seed) {
    let a = seed >>> 0;
    const rand = () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function weeklyPickIds(n) {
    const candidateIds = booksWithOffers()
      .map((b) => b.id)
      .sort();
    return seededShuffle(candidateIds, isoWeekSeed()).slice(0, n);
  }

  function getBooks(ids) {
    return ids.map((id) => booksById.get(id)).filter(Boolean);
  }

  function getOffers(bookIds) {
    return catalog.offers.filter((o) => bookIds.includes(o.bookId) && o.inStock !== false);
  }

  function getMerchants() {
    return Object.fromEntries(catalog.merchants.map((m) => [m.id, m]));
  }

  function offerStats(bookId) {
    const prices = getOffers([bookId]).map((o) => o.priceHuf);
    return { offerCount: prices.length, minPriceHuf: prices.length ? Math.min(...prices) : null };
  }

  window.Catalog = {
    load,
    searchBooks,
    listBooks,
    listCategories,
    listMerchants,
    booksWithOffers,
    weeklyPickIds,
    getBooks,
    getOffers,
    getMerchants,
    offerStats,
  };
})();
