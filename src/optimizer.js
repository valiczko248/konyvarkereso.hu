// Kosár-optimalizáló — a Python prototípus (cart_optimizer.py) Node.js-es
// megfelelője, hogy a backend egy nyelven (JS), egyetlen futtatható
// szerverben éljen — ez kell a Vercel + (később) cPanel hordozhatósághoz.
//
// Stratégiák, ugyanazon az offer-adaton:
//   optimizeSimple()             — legolcsóbb bolt könyvenként, szállítás nélkül
//   optimizeSimpleWithShipping() — ugyanaz, de a tényleges (szállítással
//                                  együttes) költséggel — ez az "alap",
//                                  amihez a megtakarítást mérjük
//   optimizeWithShipping()       — egzakt MIP (javascript-lp-solver), szállítási
//                                  díjat és ingyenes szállítási küszöböt is
//                                  figyelembe vevő, teljes összeg szerinti optimalizálás
//   optimizeFewestShops()        — ugyanaz, de előbb a lehető legkevesebb boltra
//                                  szorítva, és csak azon belül a legolcsóbb
//   optimizeAnchoredByMerchant() — "mi lenne, ha elsősorban ennél a
//                                  boltnál rendelnél" — a hiányzó
//                                  könyveket máshonnan egészíti ki, így
//                                  részleges lefedettségnél is ad tervet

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

function addToVar(model, varName, constraintName, coeff) {
  if (!model.variables[varName]) model.variables[varName] = {};
  model.variables[varName][constraintName] =
    (model.variables[varName][constraintName] || 0) + coeff;
}

/** Közös előkészítés: releváns ajánlatok, könyv→ajánlatok, érintett boltok. Hiányzó könyvnél dob. */
function prepareOffers(bookIds, offers) {
  const relevantOffers = offers.filter((o) => bookIds.includes(o.bookId));
  const offersByBook = new Map(bookIds.map((b) => [b, []]));
  for (const o of relevantOffers) offersByBook.get(o.bookId).push(o);

  const missing = bookIds.filter((b) => offersByBook.get(b).length === 0);
  if (missing.length > 0) {
    throw new Error(`Nincs ajánlat ezekre a könyvekre: ${missing.join(", ")}`);
  }

  const merchantIds = [...new Set(relevantOffers.map((o) => o.merchantId))];
  return { relevantOffers, offersByBook, merchantIds };
}

/**
 * Felépíti a "minden könyv pontosan egy boltnál, y_m jelzi a bolt
 * használatát" alap-MIP-et. `maxShops` opcionálisan korlátozza a
 * használt boltok számát (a legkevesebb-bolt stratégiához).
 */
function buildCostModel(bookIds, relevantOffers, offersByBook, merchantIds, merchants, { maxShops } = {}) {
  const model = { optimize: "cost", opType: "min", constraints: {}, variables: {}, binaries: {} };

  for (const b of bookIds) {
    const c = `book_${b}`;
    model.constraints[c] = { equal: 1 };
    for (const o of offersByBook.get(b)) {
      const xVar = `x_${o.bookId}__${o.merchantId}`;
      addToVar(model, xVar, c, 1);
      addToVar(model, xVar, "cost", o.priceHuf);
      model.binaries[xVar] = 1;
    }
  }

  // ha egy könyvet egy boltnál veszünk, az a bolt "használatban" van (y_m >= x)
  for (const o of relevantOffers) {
    const xVar = `x_${o.bookId}__${o.merchantId}`;
    const yVar = `y_${o.merchantId}`;
    const c = `ymin_${o.bookId}__${o.merchantId}`;
    model.constraints[c] = { min: 0 };
    addToVar(model, yVar, c, 1);
    addToVar(model, xVar, c, -1);
    model.binaries[yVar] = 1;
  }

  for (const merchantId of merchantIds) {
    const merchant = merchants[merchantId];
    const yVar = `y_${merchantId}`;
    const shippingFee = merchant.shippingFeeHuf || 0;

    if (merchant.freeShippingThresholdHuf == null) {
      // nincs ingyenes szállítási küszöb -> a díj fixen rászáll, ha a boltot használjuk
      addToVar(model, yVar, "cost", shippingFee);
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
      addToVar(model, `x_${o.bookId}__${o.merchantId}`, threshC, o.priceHuf);
    }
    addToVar(model, wVar, threshC, -BIG_M);

    // s_m = ténylegesen fizetett szállítási díj
    // s_m >= shippingFee*(y_m - w_m)   =>   s_m - shippingFee*y_m + shippingFee*w_m >= 0
    const sMinC = `smin_${merchantId}`;
    model.constraints[sMinC] = { min: 0 };
    addToVar(model, sVar, sMinC, 1);
    addToVar(model, yVar, sMinC, -shippingFee);
    addToVar(model, wVar, sMinC, shippingFee);

    // s_m <= shippingFee*y_m   =>   s_m - shippingFee*y_m <= 0
    const sMaxC = `smax_${merchantId}`;
    model.constraints[sMaxC] = { max: 0 };
    addToVar(model, sVar, sMaxC, 1);
    addToVar(model, yVar, sMaxC, -shippingFee);

    addToVar(model, sVar, "cost", 1);
  }

  if (maxShops != null) {
    const shopC = "shopcount";
    model.constraints[shopC] = { max: maxShops };
    for (const m of merchantIds) addToVar(model, `y_${m}`, shopC, 1);
  }

  return model;
}

/** A felhasznált boltok minimális száma, ami az összes könyvet lefedi (ár figyelmen kívül). */
function minShopCount(bookIds, relevantOffers, offersByBook, merchantIds) {
  const model = { optimize: "shops", opType: "min", constraints: {}, variables: {}, binaries: {} };

  for (const b of bookIds) {
    const c = `book_${b}`;
    model.constraints[c] = { equal: 1 };
    for (const o of offersByBook.get(b)) {
      const xVar = `x_${o.bookId}__${o.merchantId}`;
      addToVar(model, xVar, c, 1);
      model.binaries[xVar] = 1;
    }
  }
  for (const o of relevantOffers) {
    const xVar = `x_${o.bookId}__${o.merchantId}`;
    const yVar = `y_${o.merchantId}`;
    const c = `ymin_${o.bookId}__${o.merchantId}`;
    model.constraints[c] = { min: 0 };
    addToVar(model, yVar, c, 1);
    addToVar(model, xVar, c, -1);
    model.binaries[yVar] = 1;
  }
  for (const m of merchantIds) addToVar(model, `y_${m}`, "shops", 1);

  const result = solver.Solve(model);
  if (!result.feasible) throw new Error("Az optimalizáló nem talált megoldást.");
  return Math.round(result.result);
}

function extractPlan(result, bookIds, offersByBook, merchants) {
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
 * @param {string[]} bookIds
 * @param {{bookId:string, merchantId:string, priceHuf:number}[]} offers
 * @param {Record<string, {id:string, name:string, shippingFeeHuf:number, freeShippingThresholdHuf:number|null}>} merchants
 */
function optimizeWithShipping(bookIds, offers, merchants) {
  const { relevantOffers, offersByBook, merchantIds } = prepareOffers(bookIds, offers);
  const model = buildCostModel(bookIds, relevantOffers, offersByBook, merchantIds, merchants);
  const result = solver.Solve(model);
  if (!result.feasible) throw new Error("Az optimalizáló nem talált megoldást.");
  return extractPlan(result, bookIds, offersByBook, merchants);
}

/**
 * Ugyanaz, mint optimizeWithShipping, de előbb lerögzíti a lehető
 * legkevesebb boltot, és csak azon belül keresi a legolcsóbbat.
 */
function optimizeFewestShops(bookIds, offers, merchants) {
  const { relevantOffers, offersByBook, merchantIds } = prepareOffers(bookIds, offers);
  const minShops = minShopCount(bookIds, relevantOffers, offersByBook, merchantIds);
  const model = buildCostModel(bookIds, relevantOffers, offersByBook, merchantIds, merchants, {
    maxShops: minShops,
  });
  const result = solver.Solve(model);
  if (!result.feasible) throw new Error("Az optimalizáló nem talált megoldást.");
  return extractPlan(result, bookIds, offersByBook, merchants);
}

/**
 * Könyvenként a legolcsóbb bolt (mint optimizeSimple), de a TÉNYLEGES,
 * szállítással együttes költséggel — ez nem egzakt optimalizálás, csak
 * az "mi lenne, ha senki sem optimalizálna" alapérték, amihez a
 * ténylegesen kínált tervek megtakarítását mérjük.
 */
function optimizeSimpleWithShipping(bookIds, offers, merchants) {
  const simple = optimizeSimple(bookIds, offers);
  const perMerchantShipping = {};
  for (const merchantId of simple.merchantsUsed) {
    const merchant = merchants[merchantId];
    const sub = simple.perMerchantSubtotal[merchantId];
    const free = merchant.freeShippingThresholdHuf != null && sub >= merchant.freeShippingThresholdHuf;
    perMerchantShipping[merchantId] = free ? 0 : merchant.shippingFeeHuf || 0;
  }
  const shippingCost = Object.values(perMerchantShipping).reduce((a, b) => a + b, 0);
  return {
    totalCostHuf: simple.booksCostHuf + shippingCost,
    booksCostHuf: simple.booksCostHuf,
    shippingCostHuf: shippingCost,
    assignment: simple.assignment,
    merchantsUsed: simple.merchantsUsed,
    perMerchantSubtotal: simple.perMerchantSubtotal,
    perMerchantShipping,
  };
}

/**
 * "Mi lenne, ha elsősorban ennél a boltnál rendelnél?" — mindent, amit
 * a megadott bolt kínál, onnan vesz meg (a bolt saját legolcsóbb árán);
 * amit nem, azt a könyvenkénti legolcsóbb (más) boltból egészíti ki.
 * Akkor is ad értelmes tervet, ha a bolt nem fedi le az összes könyvet
 * — ez a lényege: "ennél a boltnál X könyv nincs meg, de összességében
 * még mindig jó ajánlat".
 *
 * @returns {object|null} null, ha a boltnak egyetlen kért könyvre sincs ajánlata
 */
function optimizeAnchoredByMerchant(merchantId, bookIds, offers, merchants) {
  const merchantOffers = offers.filter((o) => o.merchantId === merchantId && bookIds.includes(o.bookId));
  const coveredIds = [...new Set(merchantOffers.map((o) => o.bookId))];
  if (coveredIds.length === 0) return null;

  const merchant = merchants[merchantId];
  const assignment = {};
  let anchorSubtotal = 0;
  for (const bookId of coveredIds) {
    const cheapest = merchantOffers.filter((o) => o.bookId === bookId).reduce((a, c) => (c.priceHuf < a.priceHuf ? c : a));
    assignment[bookId] = merchantId;
    anchorSubtotal += cheapest.priceHuf;
  }
  const anchorFree = merchant.freeShippingThresholdHuf != null && anchorSubtotal >= merchant.freeShippingThresholdHuf;
  const perMerchantSubtotal = { [merchantId]: anchorSubtotal };
  const perMerchantShipping = { [merchantId]: anchorFree ? 0 : merchant.shippingFeeHuf || 0 };

  const missingIds = bookIds.filter((b) => !coveredIds.includes(b));
  if (missingIds.length > 0) {
    const rest = optimizeSimpleWithShipping(missingIds, offers, merchants);
    Object.assign(assignment, rest.assignment);
    for (const [m, sub] of Object.entries(rest.perMerchantSubtotal)) {
      perMerchantSubtotal[m] = (perMerchantSubtotal[m] || 0) + sub;
    }
    for (const [m, ship] of Object.entries(rest.perMerchantShipping)) {
      perMerchantShipping[m] = (perMerchantShipping[m] || 0) + ship;
    }
  }

  const merchantsUsed = Object.keys(perMerchantSubtotal).sort();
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
    anchorMerchantId: merchantId,
    anchorCoveredCount: coveredIds.length,
    anchorMissingCount: missingIds.length,
    anchorMissingBookIds: missingIds,
    // Ha valaki inkább kihagyná a hiányzó könyveket, és CSAK ennél a
    // boltnál maradna: ennyit fizetne (a hiányzók nélkül).
    anchorOnlyTotalHuf: anchorSubtotal + perMerchantShipping[merchantId],
    anchorOnlySubtotalHuf: anchorSubtotal,
    anchorOnlyShippingHuf: perMerchantShipping[merchantId],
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

module.exports = {
  optimizeSimple,
  optimizeSimpleWithShipping,
  optimizeWithShipping,
  optimizeFewestShops,
  optimizeAnchoredByMerchant,
  coverageReport,
};
