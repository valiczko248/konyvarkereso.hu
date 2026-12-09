// Eredmény oldal — a "Legolcsóbb összeállítás keresése" gomb ide dob át.
// Sima JS, build nélkül (lásd app.js).
const $ = (s) => document.querySelector(s);
const ft = (n) => n.toLocaleString("hu-HU") + " Ft";
const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const initials = (t) =>
  String(t)
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();

function coverHtml(url, title, cls) {
  return url
    ? `<img class="${cls}" src="${esc(url)}" alt="" loading="lazy">`
    : `<div class="${cls} ph">${esc(initials(title || "?"))}</div>`;
}

const SHOP_PALETTE = ["#244c3b", "#b08a3e", "#3e6b8a", "#8a4b3e", "#5c6b3e", "#6b5c3e", "#4b5e8a", "#8a3e6b"];
function shopColor(merchantId) {
  let h = 0;
  for (const ch of String(merchantId)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return SHOP_PALETTE[h % SHOP_PALETTE.length];
}

// Csak egyes partnereinkhez van saját logó-assetünk — ahol nincs,
// egy semleges monogram jelenik meg helyette.
function shopLogoHtml(info, merchantId) {
  if (info.logoUrl) {
    return `<img class="shop-badge shop-badge-logo" src="${esc(info.logoUrl)}" alt="${esc(info.name)}" loading="lazy">`;
  }
  return `<div class="shop-badge" style="--shop-c:${shopColor(merchantId)}">${esc(initials(info.name))}</div>`;
}

function loadCart() {
  try {
    const raw = JSON.parse(localStorage.getItem("cart") || "[]");
    return new Map(raw.map(([id, v]) => [id, typeof v === "string" ? { title: v, qty: 1 } : { qty: 1, ...v }]));
  } catch {
    return new Map();
  }
}

async function api(path, opts) {
  const r = await fetch(path, opts);
  const data = await r.json();
  if (!r.ok) throw new Error(data.error || "Hiba");
  return data;
}

const PLAN_LABELS = { cheapest: "Legolcsóbb teljes összeállítás", fewest_shops: "Legkevesebb webshopból" };
const planLabel = (p) => PLAN_LABELS[p.kind] || p.label;

// ---------- "mire lenne elég ennyi" — tényleges katalógusárral és konkrét bolttal, nem kitalálva ----------
async function pickFunComparisonBook(savings) {
  if (savings <= 0) return null;
  try {
    const data = await api("/api/books");
    const candidates = data.books
      .filter((b) => b.minPriceHuf != null && b.minPriceHuf <= savings && b.minPriceHuf >= savings * 0.5)
      .sort((a, b) => b.minPriceHuf - a.minPriceHuf); // a megtakarításhoz legközelebb eső, alatta maradó ár
    const book = candidates[0];
    if (!book || !book.offers.length) return null;
    return { ...book, cheapestOffer: book.offers[0] }; // offers már ár szerint rendezve jön az API-ból
  } catch {
    return null;
  }
}

// ---------- boltonkénti részletek egy tervhez ----------
function shopBlockHtml(result, merchantId, vids) {
  const info = result.merchants[merchantId] || { name: merchantId, homepageUrl: "#" };
  const rows = vids
    .map((vid) => {
      const realId = result.virtualToBook[vid] || vid;
      const title = result.bookTitles[realId] || realId;
      const coverUrl = result.bookCovers[realId];
      const offer = result.offers.find((o) => o.bookId === realId && o.merchantId === merchantId);
      return `<tr><td><div class="row-book">${coverHtml(coverUrl, title, "row-cover")}<span>${esc(title)}</span></div></td><td class="r">${offer ? ft(offer.priceHuf) : "—"}</td></tr>`;
    })
    .join("");
  return { info, rows };
}

function droppedBooksNoteHtml(result, plan) {
  if (!plan.anchorMissingCount) return "";
  const titlesHtml = plan.anchorMissingBookIds
    .map((vid) => {
      const realId = result.virtualToBook[vid] || vid;
      const title = result.bookTitles[realId] || realId;
      const coverUrl = result.bookCovers[realId];
      return `<div class="dropped-book">${coverHtml(coverUrl, title, "row-cover")}<span>${esc(title)}</span></div>`;
    })
    .join("");
  const merchantName = result.merchants[plan.anchorMerchantId]?.name || plan.anchorMerchantId;
  const saveIfDropped = plan.totalCostHuf - plan.anchorOnlyTotalHuf;
  return `<div class="drop-note">
    <div class="drop-note-title">Ez a(z) ${esc(merchantName)} nem tartalmazza ezt a(z) ${plan.anchorMissingCount} könyvet:</div>
    <div class="dropped-books">${titlesHtml}</div>
    <div class="drop-note-text">Ha úgy döntesz, hogy ez(ek) most nem annyira fontos(ak), és csak a(z) ${esc(merchantName)}-nál maradsz, ${ft(plan.anchorOnlyTotalHuf)}-ot fizetnél — ${ft(saveIfDropped)}-tal kevesebbet, mint ha mindent megveszel.</div>
  </div>`;
}

function planDetailHtml(result, plan) {
  const byShop = {};
  for (const [vid, m] of Object.entries(plan.assignment)) (byShop[m] = byShop[m] || []).push(vid);

  const shopsHtml = Object.entries(byShop)
    .map(([m, vids]) => {
      const { info, rows } = shopBlockHtml(result, m, vids);
      const shipping = plan.perMerchantShipping[m] || 0;
      const subtotal = plan.perMerchantSubtotal[m] || 0;
      return `<div class="shop-block">
        <div class="shop-block-head">
          ${shopLogoHtml(info, m)}
          <div class="shop-block-title"><strong>${esc(info.name)}</strong><span class="muted">${vids.length} könyv</span></div>
        </div>
        <table>${rows}</table>
        <div class="shop-block-foot"><span>Részösszeg</span><span>${ft(subtotal)}</span></div>
        <div class="shop-block-foot"><span>Szállítás</span><span>${shipping ? ft(shipping) : "ingyenes"}</span></div>
        <div class="shop-block-foot total"><span>Összesen</span><span>${ft(subtotal + shipping)}</span></div>
        <div class="shop-block-cta">
          <a class="btn btn-ghost btn-sm" href="${esc(info.homepageUrl)}" target="_blank" rel="noopener">Tovább a(z) ${esc(info.name)} oldalára →</a>
        </div>
      </div>`;
    })
    .join("");

  return shopsHtml + droppedBooksNoteHtml(result, plan);
}

function rankedListHtml(result) {
  return result.plans
    .map((p, i) => {
      const best = i === 0;
      const sub = `${p.merchantsUsed.length} webshopból${p.anchorMissingCount ? ` · ${p.anchorMissingCount} könyv onnan hiányzik, máshonnan pótolva` : ""}`;
      return `<div class="ranked-item${best ? " best open" : ""}" data-kind="${esc(p.kind)}">
        <button class="ranked-item-head" type="button" aria-expanded="${best ? "true" : "false"}">
          <span class="ranked-rank">${i + 1}</span>
          <span class="ranked-main">
            <span class="ranked-title">${esc(planLabel(p))}</span>
            <span class="ranked-sub">${sub}</span>
          </span>
          <span class="ranked-amount">
            <span class="ranked-price">${ft(p.totalCostHuf)}</span>
            <span class="ranked-diff${best ? " best" : ""}">${best ? "legolcsóbb" : `${ft(p.differenceFromBestHuf)}-tal drágább`}</span>
          </span>
          <svg class="ranked-chevron" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m6 9 6 6 6-6"/></svg>
        </button>
        <div class="ranked-item-body" ${best ? "" : "hidden"}>${planDetailHtml(result, p)}</div>
      </div>`;
    })
    .join("");
}

async function renderResult(result) {
  const box = $("#result-content");

  if (!result.plans || result.plans.length === 0) {
    box.innerHTML = `<h1 class="result-page-title">Nincs elérhető ajánlat</h1>
      <p class="result-error">Erre a kosárra most egyetlen boltban sincs ajánlat.</p>`;
    return;
  }

  const best = result.plans[0];
  const worst = result.plans[result.plans.length - 1];
  // Ez a tényleges, a felsorolt alternatívák közül reálisan adódó
  // megtakarítás: mennyivel kevesebbet fizetsz, mint ha a legdrágább
  // felsorolt (de ugyanúgy valós) összeállításnál kötöttél volna ki.
  const savings = result.plans.length > 1 ? Math.max(0, worst.totalCostHuf - best.totalCostHuf) : 0;
  const funBook = await pickFunComparisonBook(savings);

  const funHtml =
    savings <= 0
      ? `<p class="muted">Ez a kosár már a lehető legjobb áron van összeállítva.</p>`
      : funBook
        ? `<div class="fun-comparison">
            ${coverHtml(funBook.coverImageUrl, funBook.title, "row-cover")}
            <div class="fun-comparison-text">Ennyiért meg is vehetnéd a(z) <b>${esc(funBook.cheapestOffer.merchantName)}</b> oldalán: <b>${esc(funBook.title)}</b> (${ft(funBook.cheapestOffer.priceHuf)})</div>
          </div>`
        : `<div class="fun-comparison"><div class="fun-comparison-text">Minden forint számít — ennyivel kevesebbet fizetsz, mint ha nem optimalizálnál.</div></div>`;

  const missingHtml = result.missingBookIds.length
    ? `<div class="missing-note">
        <div>⚠️ Ezekre a könyvekre jelenleg sehol nincs elérhető ajánlat, ezért nem szerepelnek az összeállításban:</div>
        <div class="dropped-books">${result.missingBookIds
          .map((id) => `<div class="dropped-book">${coverHtml(result.bookCovers[id], result.bookTitles[id], "row-cover")}<span>${esc(result.bookTitles[id] || id)}</span></div>`)
          .join("")}</div>
      </div>`
    : "";

  box.innerHTML = `
    <div class="savings-hero">
      <div class="savings-label">Ennyit spóroltál az optimalizálással</div>
      <div class="savings-amount">${ft(savings)}</div>
      ${funHtml}
    </div>

    <div class="best-plan-card">
      <div class="best-plan-top">
        <div>
          <div class="best-plan-label">Végösszeg</div>
          <div class="best-plan-amount">${ft(best.totalCostHuf)}</div>
        </div>
        <div class="best-plan-shops">${best.merchantsUsed.length} webshopból</div>
      </div>
      <div class="best-plan-breakdown">
        <div>Könyvek: <b>${ft(best.booksCostHuf)}</b></div>
        <div>Szállítás: <b>${best.shippingCostHuf ? ft(best.shippingCostHuf) : "0 Ft"}</b></div>
      </div>
    </div>

    <h2 class="ranked-list-heading">Minden lehetőség ár szerint (${result.plans.length})</h2>
    <div class="ranked-list" id="ranked-list">${rankedListHtml(result)}</div>

    ${missingHtml}
  `;

  $("#ranked-list").addEventListener("click", (e) => {
    const head = e.target.closest(".ranked-item-head");
    if (!head) return;
    const item = head.closest(".ranked-item");
    const body = item.querySelector(".ranked-item-body");
    const willOpen = body.hidden;
    body.hidden = !willOpen;
    item.classList.toggle("open", willOpen);
    head.setAttribute("aria-expanded", String(willOpen));
  });
}

// ---------- kosár mentése későbbre (fejléc gomb) — UI egyelőre bekötés nélkül ----------
function openSavePanel() {
  $("#save-panel").classList.add("open");
  $("#cart-scrim").hidden = false;
}
function closeSavePanel() {
  $("#save-panel").classList.remove("open");
  $("#cart-scrim").hidden = true;
}
$("#save-cart-open")?.addEventListener("click", openSavePanel);
$("#save-panel-close")?.addEventListener("click", closeSavePanel);
$("#cart-scrim")?.addEventListener("click", closeSavePanel);
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && $("#save-panel")?.classList.contains("open")) closeSavePanel();
});
$("#save-cart-form")?.addEventListener("submit", (e) => {
  e.preventDefault();
  const status = $("#save-cart-status");
  status.textContent = "Ez a funkció hamarosan elérhető lesz — egyelőre nem küldünk emailt.";
  status.hidden = false;
});

// A végső összeállítás keresése mindig legalább ennyi ideig tartson, hogy a
// betöltő animáció ne villanjon el — ha a számítás ennél tovább tart, nem
// rövidítjük le, csak nem engedjük ennél gyorsabban lezárni.
const MIN_COMPARE_DELAY_MS = 4000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- vissza a tetejére gomb ----------
const scrollTopBtn = $("#scroll-top-btn");
if (scrollTopBtn) {
  window.addEventListener("scroll", () => {
    scrollTopBtn.classList.toggle("visible", window.scrollY > 500);
  });
  scrollTopBtn.addEventListener("click", () => window.scrollTo({ top: 0, behavior: "smooth" }));
}

async function main() {
  const cart = loadCart();
  if (cart.size === 0) {
    window.location.href = "/";
    return;
  }
  try {
    const bookIds = [];
    for (const [id, v] of cart) for (let i = 0; i < v.qty; i++) bookIds.push(id);
    const started = performance.now();
    const result = await api("/api/cart/compare", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ bookIds }),
    });
    const remaining = MIN_COMPARE_DELAY_MS - (performance.now() - started);
    if (remaining > 0) await sleep(remaining);
    await renderResult(result);
  } catch (e) {
    $("#result-content").innerHTML = `<h1 class="result-page-title">Hiba történt</h1><p class="result-error">${esc(e.message)}</p>`;
  }
}

main();
