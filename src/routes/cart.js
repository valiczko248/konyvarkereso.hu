const express = require("express");
const db = require("../db");
const {
  optimizeSimple,
  optimizeSimpleWithShipping,
  optimizeWithShipping,
  optimizeFewestShops,
  optimizeAnchoredByMerchant,
  coverageReport,
} = require("../optimizer");

const router = express.Router();

// Két terv "ugyanaz", ha pontosan ugyanazokat a boltokat ugyanannyiért használja —
// ekkor nem érdemes külön alternatívaként megjeleníteni.
const sameAssignment = (a, b) =>
  !!a &&
  !!b &&
  a.totalCostHuf === b.totalCostHuf &&
  a.merchantsUsed.length === b.merchantsUsed.length &&
  a.merchantsUsed.every((m, i) => m === b.merchantsUsed[i]);

// POST /api/cart/compare   body: { bookIds: ["<id>", ...] }  — egy id annyiszor
// szerepelhet, ahány példányt a felhasználó a kosárban kér belőle.
router.post("/compare", (req, res, next) => {
  try {
    const rawBookIds = Array.isArray(req.body && req.body.bookIds) ? req.body.bookIds : [];
    if (rawBookIds.length === 0) {
      return res.status(400).json({ error: "bookIds (nem üres tömb) kötelező" });
    }

    const uniqueBookIds = [...new Set(rawBookIds)];
    const books = db.getBooks(uniqueBookIds);
    const bookTitles = Object.fromEntries(books.map((b) => [b.id, b.title]));
    const bookCovers = Object.fromEntries(books.map((b) => [b.id, b.coverImageUrl]));
    const offers = db.getOffers(uniqueBookIds);
    const merchants = db.getMerchants();

    const coveredBookIds = [...new Set(offers.map((o) => o.bookId))];
    const missingBookIds = uniqueBookIds.filter((b) => !coveredBookIds.includes(b));

    // Minden darabot önálló "virtuális" tételként kezelünk, hogy két példány
    // akár két eltérő boltból is jöhessen, ha összesítve az a legolcsóbb.
    const usableRawIds = rawBookIds.filter((b) => coveredBookIds.includes(b));
    const seenCount = new Map();
    const virtualToBook = {};
    const usableVirtualIds = usableRawIds.map((id) => {
      const n = (seenCount.get(id) || 0) + 1;
      seenCount.set(id, n);
      const vid = n === 1 ? id : `${id}__x${n}`;
      virtualToBook[vid] = id;
      return vid;
    });
    const virtualOffers = usableVirtualIds.flatMap((vid) => {
      const realId = virtualToBook[vid];
      return offers.filter((o) => o.bookId === realId).map((o) => ({ ...o, bookId: vid }));
    });

    let simple = null;
    let optimized = null;
    let fewestShops = null;
    let simpleWithShipping = null;
    const anchoredPlans = [];
    if (usableVirtualIds.length > 0) {
      simple = optimizeSimple(usableVirtualIds, virtualOffers);
      optimized = optimizeWithShipping(usableVirtualIds, virtualOffers, merchants);
      fewestShops = optimizeFewestShops(usableVirtualIds, virtualOffers, merchants);
      simpleWithShipping = optimizeSimpleWithShipping(usableVirtualIds, virtualOffers, merchants);
      // Minden olyan boltra, ahol legalább 1 kért könyv kapható, megnézzük:
      // "mi lenne, ha elsősorban onnan rendelnél" — a hiányzó könyveket a
      // könyvenkénti legolcsóbb (más) boltból pótolva. Ez adja a teljes,
      // ár szerint rendezhető listát, részleges lefedettséggel is.
      for (const merchantId of Object.keys(merchants)) {
        const anchored = optimizeAnchoredByMerchant(merchantId, usableVirtualIds, virtualOffers, merchants);
        if (anchored) anchoredPlans.push(anchored);
      }
    }
    const coverage = coverageReport(uniqueBookIds, offers, merchants);
    const simpleWithShippingHuf = simpleWithShipping ? simpleWithShipping.totalCostHuf : null;

    // Megjelenítésre kész, deduplikált alternatívák, a legjobbtól a legrosszabbig.
    const plans = [];
    if (optimized) plans.push({ kind: "cheapest", label: "Legolcsóbb teljes összeállítás", ...optimized });
    if (fewestShops && !plans.some((p) => sameAssignment(p, fewestShops))) {
      plans.push({ kind: "fewest_shops", label: "Legkevesebb webshopból", ...fewestShops });
    }
    for (const anchored of anchoredPlans) {
      if (plans.some((p) => sameAssignment(p, anchored))) continue;
      const merchantName = merchants[anchored.anchorMerchantId].name;
      plans.push({
        kind: `anchor_${anchored.anchorMerchantId}`,
        label:
          anchored.anchorMissingCount === 0
            ? `Minden a(z) ${merchantName}-nál`
            : `${merchantName}, ami kapható (+${anchored.anchorMissingCount} könyv máshonnan)`,
        ...anchored,
      });
    }
    plans.sort((a, b) => a.totalCostHuf - b.totalCostHuf);
    const bestTotal = plans.length ? plans[0].totalCostHuf : null;
    for (const p of plans) p.differenceFromBestHuf = p.totalCostHuf - bestTotal;

    const involvedMerchantIds = new Set(plans.flatMap((p) => p.merchantsUsed));
    const merchantInfo = Object.fromEntries(
      [...involvedMerchantIds].map((id) => [
        id,
        {
          id,
          name: merchants[id].name,
          homepageUrl: merchants[id].homepageUrl,
          type: merchants[id].type,
          real: merchants[id].dataSource === "real",
          logoUrl: merchants[id].logoUrl || null,
        },
      ])
    );

    res.json({
      bookTitles,
      bookCovers,
      virtualToBook,
      missingBookIds,
      simple,
      simpleWithShippingHuf,
      optimized,
      coverage,
      offers,
      plans,
      merchants: merchantInfo,
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
