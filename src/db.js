// Adatréteg — fájl-alapú (data/catalog.json), külső adatbázis NÉLKÜL.
//
// Így ugyanaz a kód fut helyben, Vercelen és cPanelen is, és nem kell
// hozzá semmilyen fizetős / külső szolgáltatás. A katalógust a require()
// tölti be, így a Vercel a függvénnyel együtt csomagolja.
//
// Ha később valódi adatbázis kell (pl. a cPanel MySQL-je), csak ezt a
// fájlt kell kicserélni: a route-ok kizárólag az itt exportált
// függvényeket hívják.

const catalog = require("../data/catalog.json");

const norm = (s) =>
  String(s || "")
    .toLocaleLowerCase("hu")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");

const booksById = new Map(catalog.books.map((b) => [b.id, b]));

function searchBooks(q, limit = 20) {
  const nq = norm(q);
  return catalog.books
    .filter((b) => norm(b.title).includes(nq) || b.authors.some((a) => norm(a).includes(nq)))
    .sort((a, b) => a.title.localeCompare(b.title, "hu"))
    .slice(0, limit);
}

function listBooks() {
  return [...catalog.books].sort((a, b) => a.title.localeCompare(b.title, "hu"));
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

module.exports = { searchBooks, listBooks, getBooks, getOffers, getMerchants, offerStats };
