// Közös beolvasó a "Pepita feed 1.0" XML-formátumhoz, amit több magyar
// webáruház (pl. Booksi) is használ termék- és ár/készlet-feedként.
// Egy shop-specifikus import script (pl. scripts/import-booksi.js) ezt
// hívja meg, és alakítja át a saját data/catalog.json-beli könyv/ajánlat
// formára — ez a fájl csak a feed-formátum beolvasását végzi.

const { XMLParser } = require("fast-xml-parser");

const parser = new XMLParser({
  ignoreAttributes: true,
  parseTagValue: false, // mindent stringként kapunk, mi alakítjuk számmá/boolean-ná
  isArray: (name) => ["Product", "Photo", "Category", "Attribute"].includes(name),
});

function toNumberOrNull(s) {
  if (s == null || s === "") return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** @param {string} xml nyers XML szöveg */
function parsePepitaCatalog(xml) {
  const doc = parser.parse(xml);
  const products = doc?.Catalog?.Product || [];
  return products.map((p) => {
    const d = p.Descriptions || {};
    const prices = p.Prices || {};
    const avail = p.Availability || {};
    const photos = (p.Photos?.Photo || []).map((ph) => ({ url: ph.Url, primary: ph.IsPrimary === "true" }));
    const categories = (p.Categories?.Category || []).map((c) => c.Name).filter(Boolean);
    return {
      id: p.Id,
      structuredId: p.StructuredId || null, // jellemzően ISBN-13
      name: d.Name || null,
      description: d.Description || null,
      author: d.Author || null,
      publisher: d.Publisher || null,
      priceHuf: toNumberOrNull(prices.Price),
      discountedPriceHuf: toNumberOrNull(prices.DiscountedPrice),
      categories,
      photos,
      primaryPhotoUrl: photos.find((ph) => ph.primary)?.url || photos[0]?.url || null,
      productUrl: p.ProductUrl || null,
      available: avail.Available === "true",
      quantity: toNumberOrNull(avail.Quantity) || 0,
    };
  });
}

/** Az ár/készlet-feed ugyanazt a <Product> elemet használja, csak kevesebb mezővel. */
function parsePepitaStock(xml) {
  return parsePepitaCatalog(xml).map((p) => ({
    id: p.id,
    priceHuf: p.priceHuf,
    discountedPriceHuf: p.discountedPriceHuf,
    available: p.available,
    quantity: p.quantity,
  }));
}

/** A ténylegesen fizetendő ár: az akciós ár, ha van, különben a listaár. */
function effectivePrice(p) {
  return p.discountedPriceHuf != null ? p.discountedPriceHuf : p.priceHuf;
}

async function fetchText(url) {
  const res = await fetch(url, { headers: { "User-Agent": "konyvarkereso-hu-import/1.0" } });
  if (!res.ok) throw new Error(`${url} -> HTTP ${res.status}`);
  return res.text();
}

module.exports = { parsePepitaCatalog, parsePepitaStock, effectivePrice, fetchText };
