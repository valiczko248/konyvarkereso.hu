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

// bookId -> Set<merchantId>, csak a készleten lévő ajánlatokból — ez teszi
// gyorssá a bolt szerinti szűrést és a "van-e egyáltalán ajánlata" kérdést.
const merchantsByBook = new Map();
for (const o of catalog.offers) {
  if (o.inStock === false) continue;
  if (!merchantsByBook.has(o.bookId)) merchantsByBook.set(o.bookId, new Set());
  merchantsByBook.get(o.bookId).add(o.merchantId);
}

// bookId -> Set<"new"|"used">, az ajánlatok tényleges állapotából (condition
// hiányában az alapértelmezés "new", ugyanúgy, ahogy a books.js DTO-ja is
// számolja). "e-könyv"/"hangoskönyv" típusra szándékosan nincs itt adat —
// a katalógusban jelenleg nincs ilyen formátumú tétel, ezt nem találjuk ki.
const typesByBook = new Map();
for (const o of catalog.offers) {
  if (o.inStock === false) continue;
  const type = String(o.condition || "new").startsWith("used") ? "used" : "new";
  if (!typesByBook.has(o.bookId)) typesByBook.set(o.bookId, new Set());
  typesByBook.get(o.bookId).add(type);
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

// Csak azok a könyvek, amikre van jelenleg kapható ajánlat valahol —
// ez adja a "heti válogatás" és a példa-megtakarítás alapját, hogy
// sosem ajánljunk olyan könyvet, aminek nincs ára.
function booksWithOffers() {
  return catalog.books.filter((b) => (merchantsByBook.get(b.id)?.size || 0) > 0);
}

// Determinisztikus "hét sorszáma" (év*100+ISO hét) — ugyanazt a
// válogatást adja mindenkinek egész héten, és magától vált hetente.
function isoWeekSeed(date = new Date()) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
  return d.getUTCFullYear() * 100 + week;
}

// mulberry32 — kis, függőség nélküli, determinisztikus PRNG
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

// A heti válogatás könyv-id-i — nem kézzel kiválasztott "népszerű" lista
// (nincs hozzá valós keresési statisztikánk), hanem egy őszintén
// "válogatás"-ként jelölt, hetente automatikusan váltakozó minta.
function weeklyPickIds(n) {
  const candidateIds = booksWithOffers()
    .map((b) => b.id)
    .sort(); // ábécésorrend, hogy a shuffle mindenhol (minden gépen) ugyanonnan induljon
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

module.exports = {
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
