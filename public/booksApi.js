// Könyv-lekérdezések a böngészőben — a korábbi szerver-oldali
// src/routes/books.js DTO-építő logikájának pontos megfelelője, csak
// HTTP-kérés helyett közvetlen függvényhívással (ugyanaz a Catalog modul
// szolgál adatforrásul, amit korábban a db.js adott a szervernek).
(function () {
  function toDto(b) {
    const merchants = Catalog.getMerchants();
    return {
      id: b.id,
      isbn13: b.isbn13,
      title: b.title,
      authors: b.authors,
      coverImageUrl: b.coverImageUrl,
      category: b.category || null,
      format: "Könyv",
      ...Catalog.offerStats(b.id),
      offers: Catalog.getOffers([b.id])
        .map((o) => ({
          merchantId: o.merchantId,
          merchantName: merchants[o.merchantId].name,
          merchantLogoUrl: merchants[o.merchantId].logoUrl || null,
          priceHuf: o.priceHuf,
          url: o.url,
          condition: o.condition || "new",
          real: merchants[o.merchantId].dataSource === "real",
        }))
        .sort((x, y) => x.priceHuf - y.priceHuf),
    };
  }

  function list({ category, merchants, type } = {}) {
    return Catalog.listBooks(category, merchants, type).map(toDto);
  }

  function search(q, { category, merchants, type } = {}) {
    if (String(q || "").trim().length < 2) return [];
    return Catalog.searchBooks(q, category, merchants, type).map(toDto);
  }

  function byIds(ids) {
    return Catalog.getBooks(ids).map(toDto);
  }

  function featured(limit) {
    const n = Math.min(50, Math.max(1, parseInt(limit, 10) || 9));
    const ids = Catalog.weeklyPickIds(n);
    const byId = new Map(Catalog.getBooks(ids).map((b) => [b.id, toDto(b)]));
    return ids.map((id) => byId.get(id)).filter(Boolean);
  }

  function categories() {
    return Catalog.listCategories();
  }

  function merchantsList() {
    return Catalog.listMerchants();
  }

  window.BooksApi = { list, search, byIds, featured, categories, merchants: merchantsList };
})();
