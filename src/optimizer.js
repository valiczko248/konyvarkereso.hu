// Kosár-optimalizáló — a Python prototípus (cart_optimizer.py) Node.js-es
// megfelelője, hogy a backend egy nyelven (JS), egyetlen futtatható
// szerverben éljen — ez kell a Vercel + (később) cPanel hordozhatósághoz.
//
// Két szint, ugyanaz a logika, mint a prototípusban:
//   optimizeSimple()       — legolcsóbb bolt könyvenként, szállítás nélkül
//   optimizeWithShipping() — egzakt MIP (javascript-lp-solver), szállítási
//                            díjat és ingyenes szállítási küszöböt is
//                            figyelembe vevő optimalizálás

const solver = require("javascript-lp-solver");

const BIG_M = 10_000_000; // jóval nagyobb, mint bármilyen reális kosárösszeg (Ft)

/**
 * @param {string[]} bookIds
 * @param {{bookId:string, merchantId:string, priceHuf:number}[]} offers
 */
function optimizeSimple(bookIds, offers) {
  const best = new Map(); // bookId -> offer
  for (const o of offers) {
    if (!bookIds.includes(o.bookId)) continue;
    const cur = best.get(o.bookId);
    if (!cur || o.priceHuf < cur.priceHuf) best.set(o.bookId, o);
  }

  const missing = bookIds.filter((b) => !best.has(b));
  if (missing.length > 0) {
    throw new Error(`Nincs ajánlat ezekre a könyvekre: ${missing.join(", ")}`);
  }

  const assignment = {};
  const perMerchantSubtotal = {};
  for (const [bookId, o] of best) {
    assignment[bookId] = o.merchantId;
    perMerchantSubtotal[o.merchantId] =
      (perMerchantSubtotal[o.merchantId] || 0) + o.priceHuf;
  }
  const merchantsUsed = Object.keys(perMerchantSubtotal).sort();
  const booksCost = Object.values(perMerchantSubtotal).reduce((a, b) => a + b, 0);

  return {
    totalCostHuf: booksCost,
    booksCostHuf: booksCost,
    shippingCostHuf: 0,
    assignment,
    merchantsUsed,
    perMerchantSubtotal,
    perMerchantShipping: Object.fromEntries(merchantsUsed.map((m) => [m, 0])),
  };
}

/**
 * @param {string[]} bookIds
 * @param {{bookId:string, merchantId:string, priceHuf:number}[]} offers
 * @param {Record<string, {id:string, name:string, shippingFeeHuf:number, freeShippingThresholdHuf:number|null}>} merchants
 */
function optimizeWithShipping(bookIds, offers, merchants) {
  const relevantOffers = offers.filter((o) => bookIds.includes(o.bookId));
  const offersByBook = new Map(bookIds.map((b) => [b, []]));
  for (const o of relevantOffers) offersByBook.get(o.bookId).push(o);

  const missing = bookIds.filter((b) => offersByBook.get(b).length === 0);
  if (missing.length > 0) {
    throw new Error(`Nincs ajánlat ezekre a könyvekre: ${missing.join(", ")}`);
  }

  const merchantIds = [...new Set(relevantOffers.map((o) => o.merchantId))];

  const model = {
    optimize: "cost",
    opType: "min",
    constraints: {},
    variables: {},
    binaries: {},
  };

  const addToVar = (varName, constraintName, coeff) => {
    if (!model.variables[varName]) model.variables[varName] = {};
    model.variables[varName][constraintName] =
      (model.variables[varName][constraintName] || 0) + coeff;
  };

  // minden könyvet pontosan egy boltnál veszünk meg
  for (const b of bookIds) {
    const c = `book_${b}`;
    model.constraints[c] = { equal: 1 };
    for (const o of offersByBook.get(b)) {
      const xVar = `x_${o.bookId}__${o.merchantId}`;
      addToVar(xVar, c, 1);
      addToVar(xVar, "cost", o.priceHuf);
      model.binaries[xVar] = 1;
    }
  }

  // ha egy könyvet egy boltnál veszünk, az a bolt "használatban" van (y_m >= x)
  for (const o of relevantOffers) {
    const xVar = `x_${o.bookId}__${o.merchantId}`;
    const yVar = `y_${o.merchantId}`;
    const c = `ymin_${o.bookId}__${o.merchantId}`;
    model.constraints[c] = { min: 0 };
    addToVar(yVar, c, 1);
    addToVar(xVar, c, -1);
    model.binaries[yVar] = 1;
  }

  for (const merchantId of merchantIds) {
    const merchant = merchants[merchantId];
    const yVar = `y_${merchantId}`;
    const shippingFee = merchant.shippingFeeHuf || 0;

    if (merchant.freeShippingThresholdHuf == null) {
      // nincs ingyenes szállítási küszöb -> a díj fixen rászáll, ha a boltot használjuk
      addToVar(yVar, "cost", shippingFee);
      continue;
    }

    const threshold = merchant.freeShippingThresholdHuf;
    const wVar = `w_${merchantId}`;
    const sVar = `s_${merchantId}`;
    model.binaries[wVar] = 1;

    // subtotal_m - BIG_M*w_m, egyetlen (ranged) megkötésbe sűrítve:
    // threshold - BIG_M <= subtotal_m - BIG_M*w_m <= threshold - 1
    const threshC = `thresh_${merchantId}`;
    model.constraints[threshC] = {
      min: threshold - BIG_M,
      max: threshold - 1,
    };
    for (const o of relevantOffers) {
      if (o.merchantId !== merchantId) continue;
      addToVar(`x_${o.bookId}__${o.merchantId}`, threshC, o.priceHuf);
    }
    addToVar(wVar, threshC, -BIG_M);

    // s_m = ténylegesen fizetett szállítási díj
    // s_m >= shippingFee*(y_m - w_m)   =>   s_m - shippingFee*y_m + shippingFee*w_m >= 0
    const sMinC = `smin_${merchantId}`;
    model.constraints[sMinC] = { min: 0 };
    addToVar(sVar, sMinC, 1);
    addToVar(yVar, sMinC, -shippingFee);
    addToVar(wVar, sMinC, shippingFee);

    // s_m <= shippingFee*y_m   =>   s_m - shippingFee*y_m <= 0
    const sMaxC = `smax_${merchantId}`;
    model.constraints[sMaxC] = { max: 0 };
    addToVar(sVar, sMaxC, 1);
    addToVar(yVar, sMaxC, -shippingFee);

    addToVar(sVar, "cost", 1);
  }

  const result = solver.Solve(model);
  if (!result.feasible) {
    throw new Error("Az optimalizáló nem talált megoldást.");
  }

  const assignment = {};
  for (const b of bookIds) {
    for (const o of offersByBook.get(b)) {
      const xVar = `x_${o.bookId}__${o.merchantId}`;
      if (result[xVar] > 0.5) assignment[b] = o.merchantId;
    }
  }

  const perMerchantSubtotal = {};
  for (const [bookId, merchantId] of Object.entries(assignment)) {
    const offer = offersByBook
      .get(bookId)
      .find((o) => o.merchantId === merchantId);
    perMerchantSubtotal[merchantId] =
      (perMerchantSubtotal[merchantId] || 0) + offer.priceHuf;
  }

  const merchantsUsed = Object.keys(perMerchantSubtotal).sort();
  const perMerchantShipping = {};
  for (const merchantId of merchantsUsed) {
    const merchant = merchants[merchantId];
    if (merchant.freeShippingThresholdHuf == null) {
      perMerchantShipping[merchantId] = merchant.shippingFeeHuf || 0;
    } else {
      perMerchantShipping[merchantId] = Math.round(result[`s_${merchantId}`] || 0);
    }
  }

  const booksCost = Object.values(perMerchantSubtotal).reduce((a, b) => a + b, 0);
  const shippingCost = Object.values(perMerchantShipping).reduce((a, b) => a + b, 0);

  return {
    totalCostHuf: booksCost + shippingCost,
    booksCostHuf: booksCost,
    shippingCostHuf: shippingCost,
    assignment,
    merchantsUsed,
    perMerchantSubtotal,
    perMerchantShipping,
  };
}

/**
 * "Milyen %-ban van meg az egyes boltnál az X könyvből" — kiegészítő nézet.
 */
function coverageReport(bookIds, offers, merchants) {
  const report = {};
  for (const [merchantId, merchant] of Object.entries(merchants)) {
    const merchantOffers = offers.filter(
      (o) => o.merchantId === merchantId && bookIds.includes(o.bookId)
    );
    const coveredBooks = [...new Set(merchantOffers.map((o) => o.bookId))];
    if (coveredBooks.length === 0) continue;

    const subtotal = coveredBooks.reduce((sum, bookId) => {
      const cheapest = Math.min(
        ...merchantOffers.filter((o) => o.bookId === bookId).map((o) => o.priceHuf)
      );
      return sum + cheapest;
    }, 0);

    report[merchantId] = {
      name: merchant.name,
      coveredBooks: coveredBooks.length,
      totalBooks: bookIds.length,
      coveragePct: Math.round((coveredBooks.length / bookIds.length) * 1000) / 10,
      subtotalHuf: subtotal,
    };
  }
  return Object.fromEntries(
    Object.entries(report).sort((a, b) => b[1].coveragePct - a[1].coveragePct)
  );
}

module.exports = { optimizeSimple, optimizeWithShipping, coverageReport };
