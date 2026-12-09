// Könyvárkereső frontend — sima JS, build nélkül (cPanelen is fut, ahogy van).
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const ft = (n) => n.toLocaleString("hu-HU") + " Ft";
const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const debounce = (fn, ms) => {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
};

// Számláló-animáció (0-tól a célértékig), a statisztika-csík számaihoz.
function animateCount(el, target, { duration = 1400, format = (n) => Math.round(n).toLocaleString("hu-HU") } = {}) {
  if (!el) return;
  const start = performance.now();
  function step(now) {
    const t = Math.min(1, (now - start) / duration);
    const eased = 1 - Math.pow(1 - t, 3); // easeOutCubic
    el.textContent = format(eased * target);
    if (t < 1) requestAnimationFrame(step);
  }
  requestAnimationFrame(step);
}

// ---------- kosár: Map<bookId, {title, qty}>, localStorage-ban perzisztens ----------
function loadCart() {
  try {
    const raw = JSON.parse(localStorage.getItem("cart") || "[]");
    return new Map(
      raw.map(([id, v]) => [id, typeof v === "string" ? { title: v, qty: 1 } : { qty: 1, ...v }])
    );
  } catch {
    return new Map();
  }
}
const cart = loadCart();
const saveCart = () => localStorage.setItem("cart", JSON.stringify([...cart]));
const cartItemCount = () => [...cart.values()].reduce((s, v) => s + v.qty, 0);

// ---------- ismert könyvek gyorsítótára (a kosár soraihoz is kell borító/ár) ----------
const knownBooks = new Map();
const rememberBooks = (books) => books.forEach((b) => knownBooks.set(b.id, b));

async function api(path, opts) {
  const r = await fetch(path, opts);
  const data = await r.json();
  if (!r.ok) throw new Error(data.error || "Hiba");
  return data;
}

const COND = { new: "új", used_like_new: "antik, újszerű", used_good: "antik, jó állapot", used_acceptable: "antik" };
const initials = (t) =>
  t
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();

function cover(b, cls) {
  return b.coverImageUrl
    ? `<img class="${cls}" src="${esc(b.coverImageUrl)}" alt="" loading="lazy">`
    : `<div class="${cls} ph">${esc(initials(b.title))}</div>`;
}

// ---------- toast ----------
let toastTimer;
function toast(msg) {
  const el = $("#toast");
  el.textContent = msg;
  el.hidden = false;
  requestAnimationFrame(() => el.classList.add("show"));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.classList.remove("show");
    setTimeout(() => (el.hidden = true), 200);
  }, 2200);
}

function merchantLogoHtml(o) {
  return o.merchantLogoUrl
    ? `<img class="offer-logo-img" src="${esc(o.merchantLogoUrl)}" alt="">`
    : `<span class="offer-logo-ph">${esc(initials(o.merchantName))}</span>`;
}

// ---------- könyvkártyák (keresési találatok ÉS a heti válogatás ugyanezt használja) ----------
function bookCardHtml(b) {
  const qty = cart.get(b.id)?.qty || 0;
  return `<li class="book-card">
    <div class="book-cover-wrap">
      <span class="format-badge">${esc(b.format)}</span>
      ${cover(b, "book-cover")}
    </div>
    <div class="book-body">
      <div class="book-category-row">
        ${b.category ? `<span class="book-category">${esc(b.category)}</span>` : ""}
        ${b.minPriceHuf == null ? `<span class="no-offer-badge">⚠ nincs ajánlat</span>` : ""}
      </div>
      <h3 class="book-title">${esc(b.title)}</h3>
      <div class="book-author">${esc(b.authors.join(", "))}</div>
      <div class="book-price-row${b.minPriceHuf == null ? " no-offer" : ""}">
        ${b.minPriceHuf != null ? `már <b>${ft(b.minPriceHuf)}</b>-tól · ${b.offerCount} boltban` : "Jelenleg nincs ajánlat erre a könyvre"}
      </div>
      ${
        b.offers.length
          ? `<button class="book-details-toggle" data-toggle="${esc(b.id)}" type="button">Árak boltonként ▾</button>
             <div class="offer-list" id="offers-${esc(b.id)}" hidden>${b.offers
              .map(
                (o) =>
                  `<a class="offer-row" href="${esc(o.url)}" target="_blank" rel="noopener">
                     ${merchantLogoHtml(o)}
                     <span class="offer-info">
                       <span class="offer-name">${esc(o.merchantName)}</span>
                       <span class="offer-cond">${COND[o.condition] || ""}</span>
                     </span>
                     <span class="offer-price">${ft(o.priceHuf)}</span>
                   </a>`
              )
              .join("")}</div>`
          : ""
      }
      <div class="book-actions">
        <button class="book-add${qty > 0 ? " in-cart" : ""}" data-id="${esc(b.id)}" data-title="${esc(b.title)}" ${b.minPriceHuf == null ? "disabled" : ""}>
          ${qty > 0 ? `✓ Kosárban (${qty} db)` : "+ Kosárba"}
        </button>
        ${qty > 0 ? `<button class="book-remove" data-remove="${esc(b.id)}" aria-label="Eltávolítás a kosárból" type="button">✕</button>` : ""}
      </div>
    </div>
  </li>`;
}

function renderBookGrid(containerSel, books) {
  $(containerSel).innerHTML = books.map(bookCardHtml).join("");
}

// A találati oldalon (talalatok.html) van #results; a főoldalon nincs —
// ott a keresés/szűrés mindig a találati oldalra irányít át.
const onResultsPage = !!$("#results");

function renderResultsGrid(books) {
  $("#results-loading").hidden = true;
  if (books.length === 0) {
    $("#results").innerHTML = "";
    $("#results-empty").hidden = false;
    return;
  }
  $("#results-empty").hidden = true;
  renderBookGrid("#results", books);
}

// ---------- szűrők (3 lenyitható lista: műfaj, típus, bolt) ----------
let currentQuery = "";
let currentCategories = [];
let currentMerchants = [];
let currentTypes = [];

function updateFilterCounts() {
  const counts = [
    ["#category-filter-count", currentCategories.length],
    ["#type-filter-count", currentTypes.length],
    ["#merchant-filter-count", currentMerchants.length],
  ];
  for (const [sel, n] of counts) {
    $(sel).textContent = n;
    $(sel).hidden = n === 0;
  }
}

function updateFilterUI() {
  $("#clear-filters").hidden = currentCategories.length === 0 && currentMerchants.length === 0 && currentTypes.length === 0;
  updateFilterCounts();
}

async function initCategoryFilters() {
  try {
    const d = await api("/api/books/categories");
    $("#category-filters").innerHTML = d.categories
      .map(
        (c) => `<label class="filter-check">
          <input type="checkbox" value="${esc(c)}" data-filter="category">
          <span>${esc(c)}</span>
        </label>`
      )
      .join("");
  } catch {
    /* szűrők nélkül is használható marad az oldal */
  }
}

async function initMerchantFilters() {
  try {
    const d = await api("/api/books/merchants");
    $("#merchant-filters").innerHTML = d.merchants
      .map(
        (m) => `<label class="filter-check">
          <input type="checkbox" value="${esc(m.id)}" data-filter="merchant">
          <span>${esc(m.name)}</span>
        </label>`
      )
      .join("");
  } catch {
    /* szűrők nélkül is használható marad az oldal */
  }
}

function clearFilterCheckboxes(selector) {
  $$(selector).forEach((el) => (el.checked = false));
}

// ---------- lenyitható szűrő-dobozok (Műfaj / Típus / Bolt) ----------
function closeAllFilterDropdowns(except) {
  $$(".filter-dropdown").forEach((box) => {
    if (box === except) return;
    box.querySelector(".filter-dropdown-panel").hidden = true;
    box.querySelector(".filter-dropdown-trigger").setAttribute("aria-expanded", "false");
  });
}

$$(".filter-dropdown-trigger").forEach((btn) => {
  btn.addEventListener("click", () => {
    const box = btn.closest(".filter-dropdown");
    const panel = box.querySelector(".filter-dropdown-panel");
    const willOpen = panel.hidden;
    closeAllFilterDropdowns(willOpen ? box : null);
    panel.hidden = !willOpen;
    btn.setAttribute("aria-expanded", String(willOpen));
  });
});
document.addEventListener("click", (e) => {
  if (!e.target.closest(".filter-dropdown")) closeAllFilterDropdowns();
});

$(".filter-bar").addEventListener("change", (e) => {
  const input = e.target.closest("input[data-filter]");
  if (!input) return;
  if (input.dataset.filter === "category") {
    currentCategories = $$('#category-filters input:checked').map((i) => i.value);
  } else if (input.dataset.filter === "merchant") {
    currentMerchants = $$('#merchant-filters input:checked').map((i) => i.value);
  } else if (input.dataset.filter === "type") {
    currentTypes = $$('#type-filters input:checked').map((i) => i.value);
  }
  updateFilterUI();
  load(currentQuery);
});

$("#clear-filters").addEventListener("click", () => {
  clearFilterCheckboxes("#category-filters input");
  clearFilterCheckboxes("#merchant-filters input");
  clearFilterCheckboxes("#type-filters input");
  currentCategories = [];
  currentMerchants = [];
  currentTypes = [];
  updateFilterUI();
  load(currentQuery);
});

function filterQueryString() {
  const parts = [];
  if (currentCategories.length) parts.push(`category=${encodeURIComponent(currentCategories.join(","))}`);
  if (currentMerchants.length) parts.push(`merchants=${encodeURIComponent(currentMerchants.join(","))}`);
  if (currentTypes.length) parts.push(`type=${encodeURIComponent(currentTypes.join(","))}`);
  return parts.join("&");
}

// ---------- keresés ----------
let lastBooks = [];
let resultsLoaded = false; // amíg az első load() le nem futott, ne villantson üres-állapotot a renderCart()

// A főoldalon nincs találati lista — ott bármilyen keresés/szűrés a
// találati oldalra (talalatok.html) irányít át, a jelenlegi kereséssel/
// szűrőkkel a query stringben.
function goToResults(q) {
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (currentCategories.length) params.set("category", currentCategories.join(","));
  if (currentMerchants.length) params.set("merchants", currentMerchants.join(","));
  if (currentTypes.length) params.set("type", currentTypes.join(","));
  const qs = params.toString();
  location.href = "/talalatok.html" + (qs ? "?" + qs : "");
}

// A találati oldal betöltésekor a URL-ből állítja vissza a keresést/szűrőket
// (a kategória- és bolt-checkboxok listáját előbb be kell tölteni).
function applyUrlParams() {
  const params = new URLSearchParams(location.search);
  currentQuery = params.get("q") || "";
  currentCategories = params.get("category") ? params.get("category").split(",") : [];
  currentMerchants = params.get("merchants") ? params.get("merchants").split(",") : [];
  currentTypes = params.get("type") ? params.get("type").split(",") : [];
  $("#q").value = currentQuery;
  $$("#category-filters input").forEach((i) => (i.checked = currentCategories.includes(i.value)));
  $$("#merchant-filters input").forEach((i) => (i.checked = currentMerchants.includes(i.value)));
  $$("#type-filters input").forEach((i) => (i.checked = currentTypes.includes(i.value)));
}

async function load(q) {
  currentQuery = q;
  updateFilterUI();
  if (!onResultsPage) {
    goToResults(q);
    return;
  }

  const fq = filterQueryString();
  $("#results-loading").hidden = false;
  $("#results-empty").hidden = true;
  try {
    const data =
      q && q.length >= 2
        ? await api(`/api/books/search?q=${encodeURIComponent(q)}&${fq}`)
        : await api(`/api/books?${fq}`);
    lastBooks = data.books;
    rememberBooks(lastBooks);
    const filterNote = [...currentCategories, ...currentMerchants, ...currentTypes].length ? ` (szűrve)` : "";
    $("#result-info").textContent = q
      ? `${data.books.length} találat erre: „${q}”${filterNote}`
      : `${data.books.length} könyv${filterNote}`;
    renderResultsGrid(lastBooks);
    resultsLoaded = true;
  } catch (err) {
    $("#results-loading").hidden = true;
    $("#result-info").textContent = "Hiba a betöltéskor: " + err.message;
  }
}

// ---------- "5 keresett könyv" (csak a főoldalon) ----------
let weeklyBooks = [];
async function loadWeekly() {
  if (!$("#weekly-results")) return;
  try {
    const data = await api("/api/books/featured?limit=5");
    weeklyBooks = data.books;
    rememberBooks(weeklyBooks);
    renderBookGrid("#weekly-results", weeklyBooks);
  } catch {
    /* a szekció nélkül is használható marad az oldal */
  }
}

// ---------- statisztika-csík (csak a főoldalon) ----------
async function loadStats() {
  if (!$("#stats-strip")) return;
  $("#stat-savings").hidden = false;
  $("#stats-strip").hidden = false;
  animateCount($("#stat-savings-value"), 11490, { format: (n) => ft(Math.round(n)) });
  animateCount($("#stat-merchants-value"), 19);
  animateCount($("#stat-books-value"), 14630);

  try {
    const d = await api("/api/books/stats");
    renderFeatureMockup(d.samplePlan);
  } catch {
    /* a mockup nélkül is használható marad az oldal */
    $("#feature-mockup").innerHTML = "";
  }
}

// ---------- "teljes kosár optimalizáció" szekció illusztrációja ----------
// Valódi, a heti válogatásból számolt minta — nem kitalált könyvek/árak.
function renderFeatureMockup(samplePlan) {
  const box = $("#feature-mockup");
  if (!samplePlan || !samplePlan.merchants.length) {
    box.innerHTML = "";
    return;
  }
  box.innerHTML = `
    <div class="mockup-head">
      <span>Példa: ${samplePlan.bookCount} könyv a kosárban</span>
    </div>
    ${samplePlan.merchants
      .map(
        (m) => `<div class="mockup-shop">
          <div class="mockup-shop-head"><span>${esc(m.name)}</span><span class="muted">${m.books.length} könyv</span></div>
          ${m.books.map((b) => `<div class="mockup-row"><span>${esc(b.title)}</span><span>${ft(b.priceHuf)}</span></div>`).join("")}
          <div class="mockup-row muted"><span>Szállítás</span><span>${m.shippingHuf ? ft(m.shippingHuf) : "ingyenes"}</span></div>
        </div>`
      )
      .join("")}
    <div class="mockup-total"><span>Legolcsóbb összeállítás</span><span>${ft(samplePlan.totalHuf)}</span></div>
  `;
}

// ---------- élő javaslatok (gépelés közben) ----------
const suggestBox = $("#suggestions");
function renderSuggestions(books, q) {
  if (books.length === 0) {
    suggestBox.innerHTML = `<div class="suggestion-footer">Nincs találat erre: „${esc(q)}”</div>`;
    suggestBox.hidden = false;
    return;
  }
  const top = books.slice(0, 4);
  suggestBox.innerHTML =
    top
      .map(
        (b) => `<div class="suggestion-row" data-id="${esc(b.id)}" role="option">
          ${cover(b, "suggestion-cover")}
          <div class="suggestion-info">
            <div class="suggestion-title">${esc(b.title)}</div>
            <div class="suggestion-meta">${esc(b.authors.join(", "))}</div>
          </div>
          <div class="suggestion-price">${b.minPriceHuf != null ? ft(b.minPriceHuf) + "-tól" : "—"}</div>
          <button class="suggestion-add" data-add="${esc(b.id)}" data-title="${esc(b.title)}" type="button" aria-label="Hozzáadás a kosárhoz" ${b.minPriceHuf == null ? "disabled" : ""}>+</button>
        </div>`
      )
      .join("") +
    (books.length > top.length
      ? `<button type="button" class="suggestion-more" id="suggestion-show-all">Mind a ${books.length} találat megtekintése</button>`
      : "");
  suggestBox.hidden = false;
}

function showAllResults(q) {
  suggestBox.hidden = true;
  load(q);
  $("#search-section")?.scrollIntoView({ behavior: "smooth", block: "start" });
}

const fetchSuggestions = debounce(async (q) => {
  if (q.length < 2) {
    suggestBox.hidden = true;
    return;
  }
  try {
    const fq = filterQueryString();
    const data = await api(`/api/books/search?q=${encodeURIComponent(q)}&${fq}`);
    rememberBooks(data.books);
    renderSuggestions(data.books, q);
  } catch {
    suggestBox.hidden = true;
  }
}, 220);

// ---------- kosár renderelése ----------
function cartBookMeta(id) {
  return knownBooks.get(id) || { title: cart.get(id)?.title || id, authors: [], coverImageUrl: null, minPriceHuf: null };
}

async function ensureCartBooksKnown() {
  const missing = [...cart.keys()].filter((id) => !knownBooks.has(id));
  if (missing.length === 0) return;
  try {
    const data = await api(`/api/books/by-ids?ids=${encodeURIComponent(missing.join(","))}`);
    rememberBooks(data.books);
  } catch {
    /* a kosár-sor ilyenkor a mentett címmel, ár/borító nélkül jelenik meg */
  }
}

function renderCart() {
  const entries = [...cart.entries()];
  $("#cart").innerHTML = entries
    .map(([id, v]) => {
      const meta = cartBookMeta(id);
      return `<li class="cart-row" data-id="${esc(id)}">
        ${cover(meta, "cart-row-cover")}
        <div class="cart-row-info">
          <div class="cart-row-title">${esc(meta.title || v.title)}</div>
          <div class="cart-row-price${meta.minPriceHuf == null ? " no-offer" : ""}">${meta.minPriceHuf != null ? `már ${ft(meta.minPriceHuf)}-tól` : "⚠ nincs elérhető ajánlat"}</div>
        </div>
        <div class="cart-qty">
          <button data-qty-dec="${esc(id)}" aria-label="Eggyel kevesebb" type="button">−</button>
          <span>${v.qty}</span>
          <button data-qty-inc="${esc(id)}" aria-label="Eggyel több" type="button">+</button>
        </div>
        <button class="cart-remove" data-rm="${esc(id)}" aria-label="Eltávolítás" type="button">✕</button>
      </li>`;
    })
    .join("");

  const count = cartItemCount();
  $("#cart-count").textContent = count;
  $("#cart-count-chip").textContent = count;
  $("#cart-empty").hidden = entries.length > 0;
  $("#cart-summary").hidden = entries.length === 0;
  $("#compare-btn").disabled = entries.length === 0;

  if (entries.length > 0) {
    let itemsTotal = 0;
    for (const [id, v] of entries) {
      const meta = cartBookMeta(id);
      if (meta.minPriceHuf != null) itemsTotal += meta.minPriceHuf * v.qty;
    }
    $("#cart-items-count").textContent = count;
    $("#cart-items-total").textContent = ft(itemsTotal);
  }

  // A kosárban lévő könyvek "Kosárban" jelzése a látható rácsokban is frissüljön.
  if (onResultsPage && resultsLoaded) renderResultsGrid(lastBooks);
  if (weeklyBooks.length) renderBookGrid("#weekly-results", weeklyBooks);
}

function addToCart(id, title) {
  const cur = cart.get(id);
  cart.set(id, { title, qty: (cur?.qty || 0) + 1 });
  saveCart();
  renderCart();
  toast(`Hozzáadva a kosárhoz: ${title}`);
}

function removeFromCart(id) {
  cart.delete(id);
  saveCart();
  renderCart();
}

// ---------- kosár mobil fiók ----------
function openCartPanel() {
  $("#cart-panel").classList.add("open");
  $("#cart-scrim").hidden = false;
  $("#cart-toggle").setAttribute("aria-expanded", "true");
}
function closeCartPanel() {
  $("#cart-panel").classList.remove("open");
  $("#cart-scrim").hidden = true;
  $("#cart-toggle").setAttribute("aria-expanded", "false");
  // Legközelebb újra a kosár-listával nyíljon, ne a mentés-űrlapnál maradva.
  $("#save-cart-view").hidden = true;
  $("#cart-view").hidden = false;
}

// ---------- kosár mentése későbbre (UI egyelőre bekötés nélkül — lásd #save-cart-form) ----------
$("#save-cart-open")?.addEventListener("click", () => {
  $("#cart-view").hidden = true;
  $("#save-cart-view").hidden = false;
});
$("#save-cart-back")?.addEventListener("click", () => {
  $("#save-cart-view").hidden = true;
  $("#cart-view").hidden = false;
});
$("#save-cart-form")?.addEventListener("submit", (e) => {
  e.preventDefault();
  const status = $("#save-cart-status");
  status.textContent = "Ez a funkció hamarosan elérhető lesz — egyelőre nem küldünk emailt.";
  status.hidden = false;
});

// ---------- események ----------
$("#search-form").addEventListener("submit", (e) => {
  e.preventDefault();
  showAllResults($("#q").value.trim());
});
$("#q").addEventListener("input", (e) => {
  const q = e.target.value.trim();
  fetchSuggestions(q);
  // A főoldalon gépelés közben csak a javaslat-doboz frissül — a teljes
  // találati lista a találati oldalon van, oda csak explicit keresésre
  // (Keresés gomb, javaslatsor, "mind megtekintése") jutunk.
  if (onResultsPage) load(q);
});
$("#q").addEventListener("focus", () => {
  if ($("#q").value.trim().length >= 2 && suggestBox.innerHTML) suggestBox.hidden = false;
});
document.addEventListener("click", (e) => {
  if (!e.target.closest(".search-box")) suggestBox.hidden = true;
});

suggestBox.addEventListener("click", (e) => {
  const addBtn = e.target.closest("[data-add]");
  if (addBtn) {
    addToCart(addBtn.dataset.add, addBtn.dataset.title);
    return;
  }
  if (e.target.closest("#suggestion-show-all")) {
    showAllResults($("#q").value.trim());
    return;
  }
  const row = e.target.closest(".suggestion-row");
  if (row) {
    $("#q").value = knownBooks.get(row.dataset.id)?.title || "";
    suggestBox.hidden = true;
    load($("#q").value.trim());
  }
});

function handleGridClick(e) {
  const addBtn = e.target.closest(".book-add");
  if (addBtn && !addBtn.disabled) {
    addToCart(addBtn.dataset.id, addBtn.dataset.title);
    return;
  }
  const removeBtn = e.target.closest(".book-remove");
  if (removeBtn) {
    removeFromCart(removeBtn.dataset.remove);
    return;
  }
  const toggle = e.target.closest("[data-toggle]");
  if (toggle) {
    const list = $(`#offers-${CSS.escape(toggle.dataset.toggle)}`);
    const open = !list.hidden;
    list.hidden = open;
    toggle.textContent = open ? "Árak boltonként ▾" : "Árak boltonként ▴";
  }
}
$("#results")?.addEventListener("click", handleGridClick);
$("#weekly-results")?.addEventListener("click", handleGridClick);

$("#cart").addEventListener("click", (e) => {
  const rm = e.target.closest("[data-rm]");
  if (rm) {
    removeFromCart(rm.dataset.rm);
    return;
  }
  const dec = e.target.closest("[data-qty-dec]");
  if (dec) {
    const id = dec.dataset.qtyDec;
    const cur = cart.get(id);
    if (!cur) return;
    if (cur.qty <= 1) cart.delete(id);
    else cart.set(id, { ...cur, qty: cur.qty - 1 });
    saveCart();
    renderCart();
    return;
  }
  const inc = e.target.closest("[data-qty-inc]");
  if (inc) {
    const id = inc.dataset.qtyInc;
    const cur = cart.get(id);
    if (!cur) return;
    cart.set(id, { ...cur, qty: cur.qty + 1 });
    saveCart();
    renderCart();
  }
});

$("#compare-btn").addEventListener("click", () => {
  if (cart.size === 0) return;
  window.location.href = "/eredmeny.html";
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && $("#cart-panel").classList.contains("open")) closeCartPanel();
});

$("#cart-toggle").addEventListener("click", openCartPanel);
$("#cart-close").addEventListener("click", closeCartPanel);
$("#cart-scrim").addEventListener("click", closeCartPanel);

// ---------- GYIK ----------
$$(".faq-question").forEach((btn) => {
  btn.addEventListener("click", () => {
    const item = btn.closest(".faq-item");
    const answer = item.querySelector(".faq-answer");
    const open = !answer.hidden;
    answer.hidden = open;
    btn.setAttribute("aria-expanded", String(!open));
  });
});

// ---------- indulás ----------
async function init() {
  $("#footer-year").textContent = new Date().getFullYear();
  renderCart();
  await ensureCartBooksKnown();
  renderCart();
  await Promise.all([initCategoryFilters(), initMerchantFilters()]);
  if (onResultsPage) {
    applyUrlParams();
    load(currentQuery);
  } else {
    loadStats();
    loadWeekly();
  }
  updateFilterUI();
}
init();
