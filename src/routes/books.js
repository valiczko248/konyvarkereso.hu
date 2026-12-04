const express = require("express");
const db = require("../db");

const router = express.Router();

const toDto = (b) => ({
  id: b.id,
  isbn13: b.isbn13,
  title: b.title,
  authors: b.authors,
  coverImageUrl: b.coverImageUrl,
  ...db.offerStats(b.id),
});

// GET /api/books — teljes (demó) katalógus
router.get("/", (req, res) => {
  res.json({ books: db.listBooks().map(toDto) });
});

// GET /api/books/search?q=harry — cím vagy szerző alapján, ékezet-függetlenül
router.get("/search", (req, res) => {
  const q = String(req.query.q || "").trim();
  if (q.length < 2) return res.json({ books: [] });
  res.json({ books: db.searchBooks(q).map(toDto) });
});

module.exports = router;
