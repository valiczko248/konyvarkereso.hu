const express = require("express");
const db = require("../db");

const router = express.Router();
const merchants = db.getMerchants();

// "category=Sci-fi,Fantasy" vagy "merchants=libri,lira" — vesszővel
// elválasztott lista, több kiválasztható érték (checkbox-szűrőkhöz).
const parseList = (v) =>
  String(v || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

const toDto = (b) => ({
  id: b.id,
  isbn13: b.isbn13,
  title: b.title,
  authors: b.authors,
  coverImageUrl: b.coverImageUrl,
  category: b.category || null,
  // A katalógusban egyelőre nincs e-könyv/hangoskönyv tétel (lásd a "Típus"
  // szűrő e-könyv/hangoskönyv ágát is), ezért ez ma mindig "Könyv" — ha
  // majd lesz ilyen ajánlat, ide kerül a tényleges formátum-levezetés.
  format: "Könyv",
  ...db.offerStats(b.id),
  offers: db
    .getOffers([b.id])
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
});

// GET /api/books?category=...&merchants=...&type=... — szűrt katalógus (checkbox-szűrők)
router.get("/", (req, res) => {
  const categories = parseList(req.query.category);
  const merchantIds = parseList(req.query.merchants);
  const types = parseList(req.query.type);
  res.json({ books: db.listBooks(categories, merchantIds, types).map(toDto) });
});

// GET /api/books/categories
router.get("/categories", (req, res) => {
  res.json({ categories: db.listCategories() });
});

// GET /api/books/merchants — a bolt-szűrő checkbox-listájához
router.get("/merchants", (req, res) => {
  res.json({ merchants: db.listMerchants() });
});

// GET /api/books/by-ids?ids=a,b,c — a kosár soraihoz kell (cím, ár, borító),
// amikor egy könyv épp nincs a heti válogatásban vagy a friss keresésben.
router.get("/by-ids", (req, res) => {
  res.json({ books: db.getBooks(parseList(req.query.ids)).map(toDto) });
});

// GET /api/books/search?q=harry&category=...&merchants=...&type=... — cím
// vagy szerző alapján, ékezet-független; minden találat (kiadás/cím) megjelenik.
router.get("/search", (req, res) => {
  const q = String(req.query.q || "").trim();
  const categories = parseList(req.query.category);
  const merchantIds = parseList(req.query.merchants);
  const types = parseList(req.query.type);
  if (q.length < 2) return res.json({ books: [] });
  res.json({ books: db.searchBooks(q, categories, merchantIds, types).map(toDto) });
});

// GET /api/books/featured?limit=N — determinisztikusan, hetente váltakozó
// minta a katalógusból (nincs valós keresési statisztikánk — a frontend
// címkézése a felhasználó kifejezett döntése, nem mért adatot takar).
router.get("/featured", (req, res) => {
  const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 9));
  const ids = db.weeklyPickIds(limit);
  const byId = new Map(db.getBooks(ids).map((b) => [b.id, toDto(b)]));
  res.json({ books: ids.map((id) => byId.get(id)).filter(Boolean) });
});

module.exports = router;
