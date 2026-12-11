// Valódi árfeed-import: Booksi (booksi.hu), Pepita feed 1.0 (XML).
//
// Letölti a teljes termékfeedet (leírás, szerző, borító, kategória) és az
// ár/készlet-feedet (friss ár + raktárkészlet), majd data/catalog.json-ba
// írja: felveszi/frissíti a "booksi" boltot, és a hozzá tartozó könyveket
// + ajánlatokat. Újrafuttatva (pl. friss árak miatt) a korábbi Booksi
// könyveket/ajánlatokat lecseréli — nem halmozza egymásra.
//
// Csak olyan terméket vesz fel könyvként, aminek van ISBN-je
// (StructuredId) — a könyvcsomagoknak nincs, azok nem illenek bele az
// "egy könyv — több bolt" összehasonlítás modelljébe.
//
// Futtatás: npm run import:booksi

const fs = require("fs");
const path = require("path");
const { parsePepitaCatalog, parsePepitaStock, effectivePrice, fetchText } = require("./lib/pepita-feed");

const CATALOG_PATH = path.join(__dirname, "..", "public", "data", "catalog.json");

const PRODUCTS_URL = "https://booksi.hu/?booksi_pepita=products";
const STOCK_URL = "https://booksi.hu/?booksi_pepita=stock";
const LOGO_URL = "https://booksi.hu/wp-content/uploads/2026/01/Booksi-logo_.svg";
const LOGO_PATH = path.join(__dirname, "..", "public", "logos", "booksi.svg");

const MERCHANT = {
  id: "booksi",
  name: "Booksi",
  type: "new",
  homepageUrl: "https://booksi.hu",
  // A bolt saját, nyilvános logója — mivel ez a mi egyetlen valódi
  // (feedből importált) partnerünk, az ő saját logóját jelenítjük meg;
  // a demó boltoknál (nincs valódi adatuk) szándékosan nem valódi
  // márkalogó szerepel, csak egy semleges, színes monogram.
  // A fájl helyben, a public/logos/ alatt van (lásd lent downloadLogo) —
  // közvetlen hotlink a booksi.hu-ra nem működött megbízhatóan (feltehetően
  // hotlink-védelem miatt <img>-ként más oldalról betöltve nem jelent meg).
  logoUrl: "/logos/booksi.svg",
  // Legolcsóbb belföldi szállítási mód az ÁSZF szerint (FOXPOST / MPL
  // csomagautomata / PostaPont / postán maradó): 1490 Ft. Nincs
  // nyilvánosan rögzített, mindig érvényes ingyenes szállítási
  // értékhatár — az ÁSZF szerint ez mindenkori akciótól függ, ezért
  // itt nem állítunk be kitalált küszöböt.
  shippingFeeHuf: 1490,
  freeShippingThresholdHuf: null,
  dataSource: "real",
  feedSource: { type: "pepita-1.0", productsUrl: PRODUCTS_URL, stockUrl: STOCK_URL },
};

// A feedben minden valódi könyv kategóriája "Könyv" — ez nem elég
// specifikus a szűréshez, ezért ISBN alapján saját kategóriát adunk.
const CATEGORY_BY_ISBN = {
  "9786155669750": "Önfejlesztés", // Gyorsítósáv a milliókhoz
  "9786155669743": "Gazdaság", // A befektetés művészete
  "9786155669644": "Gazdaság", // Kedvenc történeteim a pénzről
  "9786150240251": "Sport", // MotoGP Illusztrált Történelem
  "9786157005020": "Önfejlesztés", // A kamatos kamat hatás
  "9786157005044": "Társadalom", // Szirének csábítása
  "9786155669781": "Gazdaság", // Tőzsdepszichológia
  "9786157005068": "Sport", // Marc Márquez - Több mint visszatérés
  "9786157005082": "Gazdaság", // A Teljes pénzügyi megújulás
  "9786157005099": "Önfejlesztés", // Fish!
};

function slugify(s) {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

// A logót helyben tároljuk (nem hotlinkeljük) — ld. a MERCHANT.logoUrl
// kommentjét. Hiba esetén nem állítja le az importot, csak jelzi.
async function downloadLogo() {
  try {
    const svg = await fetchText(LOGO_URL);
    fs.mkdirSync(path.dirname(LOGO_PATH), { recursive: true });
    fs.writeFileSync(LOGO_PATH, svg);
    console.log("Booksi logó frissítve.");
  } catch (err) {
    console.warn("Nem sikerült frissíteni a Booksi logót (nem kritikus):", err.message);
  }
}

async function main() {
  console.log("Booksi feed letöltése...");
  const [productsXml, stockXml] = await Promise.all([fetchText(PRODUCTS_URL), fetchText(STOCK_URL)]);
  await downloadLogo();

  const products = parsePepitaCatalog(productsXml);
  const stockById = new Map(parsePepitaStock(stockXml).map((s) => [s.id, s]));

  const withIsbn = products.filter((p) => p.structuredId);
  const skipped = products.length - withIsbn.length;
  console.log(`${products.length} termék a feedben, ebből ${withIsbn.length} valódi könyv (van ISBN), ${skipped} kihagyva (pl. könyvcsomag).`);

  const books = [];
  const offers = [];
  for (const p of withIsbn) {
    const stock = stockById.get(p.id);
    const price = effectivePrice(stock || p);
    const inStock = (stock ? stock.available : p.available) && (stock ? stock.quantity : p.quantity) > 0;

    const bookId = slugify(p.name);
    books.push({
      id: bookId,
      title: p.name,
      authors: p.author ? p.author.split(",").map((a) => a.trim()) : [],
      isbn13: p.structuredId,
      coverImageUrl: p.primaryPhotoUrl,
      category: CATEGORY_BY_ISBN[p.structuredId] || "Könyv",
      language: "hu",
    });
    offers.push({
      bookId,
      merchantId: MERCHANT.id,
      priceHuf: price,
      inStock: !!inStock,
      url: p.productUrl,
    });
  }

  const catalog = JSON.parse(fs.readFileSync(CATALOG_PATH, "utf8"));

  catalog.merchants = catalog.merchants.filter((m) => m.id !== MERCHANT.id);
  catalog.merchants.push({ ...MERCHANT, lastImportedAt: new Date().toISOString() });

  const newBookIds = new Set(books.map((b) => b.id));
  catalog.books = catalog.books.filter((b) => !newBookIds.has(b.id)).concat(books);
  catalog.offers = catalog.offers.filter((o) => o.merchantId !== MERCHANT.id).concat(offers);

  catalog._note =
    "A Booksi (booksi.hu) ajánlatai valódi, a Pepita feed 1.0-n keresztül importált adatok (lásd scripts/import-booksi.js). A többi bolt és könyv DEMÓ adat — az árak illusztratívak, nem valós bolti árak.";

  fs.writeFileSync(CATALOG_PATH, JSON.stringify(catalog, null, 1) + "\n");
  console.log(`Kész: ${books.length} Booksi könyv + ajánlat elmentve ide: ${CATALOG_PATH}`);
}

main().catch((err) => {
  console.error("Az import hibával leállt:", err);
  process.exit(1);
});
