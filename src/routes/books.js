const express = require("express");
const { pool } = require("../db");

const router = express.Router();

// GET /api/books/search?q=harry
router.get("/search", async (req, res, next) => {
  try {
    const q = (req.query.q || "").trim();
    if (q.length < 2) {
      return res.json({ books: [] });
    }

    const { rows } = await pool.query(
      `select id, isbn13, title, authors, cover_image_url
       from books
       where title ilike '%' || $1 || '%'
       order by title
       limit 20`,
      [q]
    );

    res.json({
      books: rows.map((r) => ({
        id: r.id,
        isbn13: r.isbn13,
        title: r.title,
        authors: r.authors,
        coverImageUrl: r.cover_image_url,
      })),
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
