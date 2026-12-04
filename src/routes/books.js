const express = require("express");
const db = require("../db");

const router = express.Router();
const merchants = db.getMerchants();

const toDto = (b) => ({
  id: b.id,
  isbn13: b.isbn13,
  title: b.title,
  authors: b.authors,
  coverImageUrl: b.coverImageUrl,
  category: b.category || null,
  ...db.offerStats(b.id),
  offers: db
    .getOffers([b.id])
    .map((o) => ({
      merchantId: o.merchantId,
      merchantName: merchants[o.merchantId].name,
      priceHuf: o.priceHuf,
      url: o.url,
      condition: o.condition || "new",
      real: merchants[o.merchantId].dataSource === "real",
    }))
    .sort((x, y) => x.priceHuf - y.priceHuf),
});

// GET /api/books?category=... — teljes (demó) katalógus
router.get("/", (req, res) => {
  res.json({ books: db.listBooks(req.query.category).map(toDto) });
});

// GET /api/books/categories
router.get("/categories", (req, res) => {
  res.json({ categories: db.listCategories() });
});

// GET /api/books/search?q=harry — cím vagy szerző alapján, ékezet-függetlenül
router.get("/search", (req, res) => {
  const q = String(req.query.q || "").trim();
  if (q.length < 2) return res.json({ books: [] });
  res.json({ books: db.searchBooks(q, req.query.category).map(toDto) });
});

module.exports = router;
