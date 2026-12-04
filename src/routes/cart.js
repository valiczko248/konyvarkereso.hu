const express = require("express");
const db = require("../db");
const { optimizeSimple, optimizeWithShipping, coverageReport } = require("../optimizer");

const router = express.Router();

// POST /api/cart/compare   body: { bookIds: ["<id>", ...] }
router.post("/compare", (req, res, next) => {
  try {
    const bookIds = Array.isArray(req.body && req.body.bookIds) ? req.body.bookIds : [];
    if (bookIds.length === 0) {
      return res.status(400).json({ error: "bookIds (nem üres tömb) kötelező" });
    }

    const bookTitles = Object.fromEntries(db.getBooks(bookIds).map((b) => [b.id, b.title]));
    const offers = db.getOffers(bookIds);
    const merchants = db.getMerchants();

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

    // A "naiv" (könyvenként legolcsóbb bolt) összeállítás valós költsége szállítással
    let simpleWithShippingHuf = null;
    if (simple) {
      simpleWithShippingHuf = simple.booksCostHuf;
      for (const [m, sub] of Object.entries(simple.perMerchantSubtotal)) {
        const mm = merchants[m];
        const free = mm.freeShippingThresholdHuf != null && sub >= mm.freeShippingThresholdHuf;
        if (!free) simpleWithShippingHuf += mm.shippingFeeHuf || 0;
      }
    }

    res.json({ bookTitles, missingBookIds, simple, simpleWithShippingHuf, optimized, coverage, offers });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
