// Kosár-összehasonlítás a böngészőben — a korábbi szerver-oldali
// src/routes/cart.js logikájának pontos megfelelője, HTTP POST helyett
// közvetlen függvényhívással.
(function () {
  const sameAssignment = (a, b) =>
    !!a &&
    !!b &&
    a.totalCostHuf === b.totalCostHuf &&
    a.merchantsUsed.length === b.merchantsUsed.length &&
    a.merchantsUsed.every((m, i) => m === b.merchantsUsed[i]);

  function compareCart(rawBookIds) {
    if (!Array.isArray(rawBookIds) || rawBookIds.length === 0) {
      throw new Error("bookIds (nem üres tömb) kötelező");
    }

    const uniqueBookIds = [...new Set(rawBookIds)];
    const books = Catalog.getBooks(uniqueBookIds);
    const bookTitles = Object.fromEntries(books.map((b) => [b.id, b.title]));
    const bookCovers = Object.fromEntries(books.map((b) => [b.id, b.coverImageUrl]));
    const offers = Catalog.getOffers(uniqueBookIds);
    const merchants = Catalog.getMerchants();

    const coveredBookIds = [...new Set(offers.map((o) => o.bookId))];
    const missingBookIds = uniqueBookIds.filter((b) => !coveredBookIds.includes(b));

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
      simple = Optimizer.optimizeSimple(usableVirtualIds, virtualOffers);
      optimized = Optimizer.optimizeWithShipping(usableVirtualIds, virtualOffers, merchants);
      fewestShops = Optimizer.optimizeFewestShops(usableVirtualIds, virtualOffers, merchants);
      simpleWithShipping = Optimizer.optimizeSimpleWithShipping(usableVirtualIds, virtualOffers, merchants);
      for (const merchantId of Object.keys(merchants)) {
        const anchored = Optimizer.optimizeAnchoredByMerchant(merchantId, usableVirtualIds, virtualOffers, merchants);
        if (anchored) anchoredPlans.push(anchored);
      }
    }
    const coverage = Optimizer.coverageReport(uniqueBookIds, offers, merchants);
    const simpleWithShippingHuf = simpleWithShipping ? simpleWithShipping.totalCostHuf : null;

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

    return {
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
    };
  }

  window.CartApi = { compareCart };
})();
