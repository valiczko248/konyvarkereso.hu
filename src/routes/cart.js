const express = require("express");
const { pool } = require("../db");
const { optimizeSimple, optimizeWithShipping, coverageReport } = require("../optimizer");

const router = express.Router();

// POST /api/cart/compare   body: { bookIds: ["<uuid>", ...] }
router.post("/compare", async (req, res, next) => {
  try {
    const bookIds = Array.isArray(req.body.bookIds) ? req.body.bookIds : [];
    if (bookIds.length === 0) {
      return res.status(400).json({ error: "bookIds (nem üres tömb) kötelező" });
    }

    const booksResult = await pool.query(
      `select id, title from books where id = any($1::uuid[])`,
      [bookIds]
    );
    const bookTitles = Object.fromEntries(
      booksResult.rows.map((r) => [r.id, r.title])
    );

    const offersResult = await pool.query(
      `select mp.book_id as "bookId",
              mp.merchant_id as "merchantId",
              co.price_huf as "priceHuf"
       from merchant_products mp
       join current_offers co on co.merchant_product_id = mp.id
       where mp.book_id = any($1::uuid[])
         and co.is_in_stock = true`,
      [bookIds]
    );
    const offers = offersResult.rows;

    const merchantsResult = await pool.query(
      `select id, display_name as name,
              default_shipping_fee_huf as "shippingFeeHuf",
              free_shipping_threshold_huf as "freeShippingThresholdHuf"
       from merchants
       where is_active = true`
    );
    const merchants = Object.fromEntries(
      merchantsResult.rows.map((m) => [m.id, m])
    );

    const coveredBookIds = [...new Set(offers.map((o) => o.bookId))];
    const missingBookIds = bookIds.filter((b) => !coveredBookIds.includes(b));

    const usableBookIds = bookIds.filter((b) => coveredBookIds.includes(b));

    let simple = null;
    let optimized = null;
    if (usableBookIds.length > 0) {
      simple = optimizeSimple(usableBookIds, offers);
      optimized = optimizeWithShipping(usableBookIds, offers, merchants);
    }
    const coverage = coverageReport(bookIds, offers, merchants);

    res.json({
      bookTitles,
      missingBookIds,
      simple,
      optimized,
      coverage,
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
