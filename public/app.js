// Könyvárkereső frontend — sima JS, build nélkül (cPanelen is fut, ahogy van).
const $ = (s) => document.querySelector(s);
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

const SHOP_PALETTE = ["#244c3b", "#b08a3e", "#3e6b8a", "#8a4b3e", "#5c6b3e", "#6b5c3e", "#4b5e8a", "#8a3e6b"];
function shopColor(merchantId) {
  let h = 0;
  for (const ch of String(merchantId)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return SHOP_PALETTE[h % SHOP_PALETTE.length];
}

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

// ---------- könyvkártyák ----------
function renderBooks(books) {
  const list = $("#results");
  $("#results-loading").hidden = true;
  if (books.length === 0) {
    list.innerHTML = "";
    $("#results-empty").hidden = false;
    return;
  }
  $("#results-empty").hidden = true;
  list.innerHTML = books
    .map((b) => {
      const qty = cart.get(b.id)?.qty || 0;
      const hasReal = b.offers.some((o) => o.real);
      return `<li class="book-card">
        ${cover(b, "book-cover")}
        <div class="book-body">
          <div class="book-category-row">
            ${b.category ? `<span class="book-category">${esc(b.category)}</span>` : ""}
            ${hasReal ? `<span class="real-badge">✓ valós ár</span>` : ""}
          </div>
          <h3 class="book-title">${esc(b.title)}</h3>
          <div class="book-author">${esc(b.authors.join(", "))}</div>
          <div class="book-price-row${b.minPriceHuf == null ? " no-offer" : ""}">
            ${b.minPriceHuf != null ? `már <b>${ft(b.minPriceHuf)}</b>-tól · ${b.offerCount} boltban` : "Jelenleg nincs ajánlat erre a könyvre"}
          </div>
          ${
            b.offers.length
              ? `<button class="book-details-toggle" data-toggle="${esc(b.id)}" type="button">Árak boltonként ▾</button>
                 <table class="offer-table" id="offers-${esc(b.id)}" hidden>${b.offers
                  .map(
                    (o) =>
                      `<tr><td><a href="${esc(o.url)}" target="_blank" rel="noopener">${esc(o.merchantName)}</a> <span class="offer-cond">${COND[o.condition] || ""}</span>${o.real ? ` <span class="real-badge inline">valós</span>` : ""}</td><td class="r">${ft(o.priceHuf)}</td></tr>`
                  )
                  .join("")}</table>`
              : ""
          }
          <div class="book-actions">
            <button class="book-add${qty > 0 ? " in-cart" : ""}" data-id="${esc(b.id)}" data-title="${esc(b.title)}" ${b.minPriceHuf == null ? "disabled" : ""}>
              ${qty > 0 ? `✓ Kosárban (${qty} db)` : "+ Kosárba"}
            </button>
          </div>
        </div>
      </li>`;
    })
    .join("");
}

let lastBooks = [];
let currentQuery = "";
let currentCategory = "";

async function load(q) {
  currentQuery = q;
  const cq = currentCategory ? `category=${encodeURIComponent(currentCategory)}` : "";
  $("#results-loading").hidden = false;
  $("#results-empty").hidden = true;
  try {
    const data =
      q && q.length >= 2
        ? await api(`/api/books/search?q=${encodeURIComponent(q)}&${cq}`)
        : await api(`/api/books?${cq}`);
    lastBooks = data.books;
    rememberBooks(lastBooks);
    $("#result-info").textContent = q
      ? `${data.books.length} találat erre: „${q}”${currentCategory ? ` · ${currentCategory}` : ""}`
      : `${data.books.length} könyv${currentCategory ? ` · ${currentCategory}` : " a katalógusban"}`;
    // renderCart() is used (not renderBooks() directly) so that any cart items whose
    // metadata (ár, borító) just became known from this fetch show up correctly too.
    renderCart();
  } catch (err) {
    $("#results-loading").hidden = true;
    $("#result-info").textContent = "Hiba a betöltéskor: " + err.message;
  }
}

// ---------- élő javaslatok (gépelés közben) ----------
const suggestBox = $("#suggestions");
function renderSuggestions(books, q) {
  if (books.length === 0) {
    suggestBox.innerHTML = `<div class="suggestion-footer">Nincs találat erre: „${esc(q)}”</div>`;
    suggestBox.hidden = false;
    return;
  }
  const top = books.slice(0, 6);
  suggestBox.innerHTML =
    top
      .map(
        (b) => `<div class="suggestion-row" data-id="${esc(b.id)}" role="option">
          ${cover(b, "suggestion-cover")}
          <div class="suggestion-info">
            <div class="suggestion-title">${esc(b.title)}</div>
            <div class="suggestion-meta">${esc(b.authors.join(", "))}</div>
          </div>
          <div class="suggestion-price">${b.minPriceHuf != null ? ft(b.minPriceHuf) : "—"}</div>
          <button class="suggestion-add" data-add="${esc(b.id)}" data-title="${esc(b.title)}" type="button" aria-label="Hozzáadás a kosárhoz" ${b.minPriceHuf == null ? "disabled" : ""}>+</button>
        </div>`
      )
      .join("") +
    (books.length > top.length
      ? `<div class="suggestion-footer">+${books.length - top.length} további találat — nyomj Entert az összes megtekintéséhez</div>`
      : "");
  suggestBox.hidden = false;
}

const fetchSuggestions = debounce(async (q) => {
  if (q.length < 2) {
    suggestBox.hidden = true;
    return;
  }
  try {
    const cq = currentCategory ? `&category=${encodeURIComponent(currentCategory)}` : "";
    const data = await api(`/api/books/search?q=${encodeURIComponent(q)}${cq}`);
    rememberBooks(data.books);
    renderSuggestions(data.books, q);
  } catch {
    suggestBox.hidden = true;
  }
}, 220);

// ---------- kategória chip-ek ----------
async function initCategories() {
  const el = $("#categories");
  const render = (cats) => {
    el.innerHTML =
      `<button class="chip active" data-cat="" type="button">Minden kategória</button>` +
      cats.map((c) => `<button class="chip" data-cat="${esc(c)}" type="button">${esc(c)}</button>`).join("");
  };
  render([]);
  try {
    const d = await api("/api/books/categories");
    render(d.categories);
  } catch {
    /* kategóriák nélkül is használható marad az oldal */
  }
  el.addEventListener("click", (e) => {
    const b = e.target.closest(".chip");
    if (!b) return;
    currentCategory = b.dataset.cat;
    [...el.querySelectorAll(".chip")].forEach((c) => c.classList.toggle("active", c === b));
    load(currentQuery);
  });
}

// ---------- kosár renderelése ----------
function cartBookMeta(id) {
  return knownBooks.get(id) || { title: cart.get(id)?.title || id, authors: [], coverImageUrl: null, minPriceHuf: null };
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
          <div class="cart-row-price">${meta.minPriceHuf != null ? `már ${ft(meta.minPriceHuf)}-tól` : "ár alatt nézd meg"}</div>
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

  renderBooks(lastBooks);
}

function addToCart(id, title) {
  const cur = cart.get(id);
  cart.set(id, { title, qty: (cur?.qty || 0) + 1 });
  saveCart();
  renderCart();
  toast(`Hozzáadva a kosárhoz: ${title}`);
}

// ---------- összehasonlítási eredmények (overlay) ----------
const PLAN_LABELS = {
  cheapest: "Legolcsóbb teljes összeállítás",
  fewest_shops: "Legkevesebb webshopból",
  single_shop: "Egyetlen webshopból",
};

let lastCompare = null;
let activePlanKind = null;

function planShopRows(result, plan) {
  const byShop = {};
  for (const [vid, m] of Object.entries(plan.assignment)) (byShop[m] = byShop[m] || []).push(vid);

  return Object.entries(byShop)
    .map(([m, vids]) => {
      const info = result.merchants[m] || { name: m, homepageUrl: "#" };
      const rows = vids
        .map((vid) => {
          const realId = result.virtualToBook[vid] || vid;
          const title = result.bookTitles[realId] || realId;
          const offer = result.offers.find((o) => o.bookId === realId && o.merchantId === m);
          return `<tr><td>${esc(title)}</td><td class="r">${offer ? ft(offer.priceHuf) : "—"}</td></tr>`;
        })
        .join("");
      const shipping = plan.perMerchantShipping[m] || 0;
      const subtotal = plan.perMerchantSubtotal[m] || 0;
      const total = subtotal + shipping;
      return `<div class="shop-block">
        <div class="shop-block-head">
          <div class="shop-badge" style="--shop-c:${shopColor(m)}">${esc(initials(info.name))}</div>
          <div class="shop-block-title"><strong>${esc(info.name)}${info.real ? ` <span class="real-badge inline">✓ valós</span>` : ""}</strong><span class="muted">${vids.length} könyv</span></div>
        </div>
        <table>${rows}</table>
        <div class="shop-block-foot"><span>Részösszeg</span><span>${ft(subtotal)}</span></div>
        <div class="shop-block-foot"><span>Szállítás</span><span>${shipping ? ft(shipping) : "ingyenes"}</span></div>
        <div class="shop-block-foot total"><span>Összesen</span><span>${ft(total)}</span></div>
        <div class="shop-block-cta">
          <a class="btn btn-ghost btn-sm" href="${esc(info.homepageUrl)}" target="_blank" rel="noopener">Tovább a(z) ${esc(info.name)} oldalára →</a>
        </div>
      </div>`;
    })
    .join("");
}

function renderCompareResult(result) {
  lastCompare = result;
  const box = $("#overlay-content");

  if (!result.plans || result.plans.length === 0) {
    box.innerHTML = `<h2 class="overlay-title">Nincs elérhető ajánlat</h2>
      <p class="result-error">Erre a kosárra most egyetlen boltban sincs ajánlat.</p>`;
    return;
  }

  const best = result.plans[0];
  activePlanKind = activePlanKind && result.plans.some((p) => p.kind === activePlanKind) ? activePlanKind : best.kind;
  const saving = result.simpleWithShippingHuf != null ? result.simpleWithShippingHuf - best.totalCostHuf : 0;

  const tabsHtml = result.plans
    .map(
      (p) => `<button class="plan-tab${p.kind === activePlanKind ? " active" : ""}" data-plan="${p.kind}" type="button">
        <span class="plan-tab-label">${esc(PLAN_LABELS[p.kind] || p.label)}</span>
        <span class="plan-tab-amount">${ft(p.totalCostHuf)}</span>
        <span class="plan-tab-diff${p.differenceFromBestHuf === 0 ? " best" : ""}">${
        p.differenceFromBestHuf === 0 ? "legolcsóbb" : `+${ft(p.differenceFromBestHuf)}`
      } · ${p.merchantsUsed.length} bolt</span>
      </button>`
    )
    .join("");

  box.innerHTML = `
    <h2 class="overlay-title">A legolcsóbb vásárlási összeállítás</h2>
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
      ${
        // Ezt a sort csak akkor mutatjuk, ha NINCS más, ténylegesen választható
        // alternatíva a képernyőn (lásd lent a fülek) — különben két, egymáshoz
        // hasonlónak tűnő, de eltérő dologhoz tartozó szám zavaró lenne (az egyik
        // egy valódi alternatíva, a másik egy nem választható, elméleti alap).
        result.plans.length === 1 && saving > 0
          ? `<div class="best-plan-savings">💡 Ha minden könyvet külön, optimalizálás nélkül a könyvenként legolcsóbb boltból rendelnél, ${ft(result.simpleWithShippingHuf)}-ot fizetnél szállítással együtt — ezzel az összeállítással ${ft(saving)}-tal kevesebbet.</div>`
          : ""
      }
    </div>

    ${
      result.plans.length > 1
        ? `<h3 class="plan-tabs-heading">Hogyan alakulna másképp?</h3><div class="plan-tabs" role="tablist">${tabsHtml}</div>`
        : ""
    }

    <div id="plan-detail">${planShopRows(result, result.plans.find((p) => p.kind === activePlanKind))}</div>

    ${result.missingBookIds.length ? `<div class="missing-note">⚠️ ${result.missingBookIds.length} könyvre jelenleg nincs elérhető ajánlat, ezért nem szerepel az összeállításban.</div>` : ""}
  `;
}

function openOverlay() {
  $("#results-overlay").hidden = false;
  document.body.style.overflow = "hidden";
}
function closeOverlay() {
  $("#results-overlay").hidden = true;
  document.body.style.overflow = "";
}

async function compare() {
  openOverlay();
  $("#overlay-content").innerHTML = `<div class="result-loading"><div class="spinner"></div><p>A legjobb árösszeállítás keresése…</p></div>`;
  try {
    const bookIds = [];
    for (const [id, v] of cart) for (let i = 0; i < v.qty; i++) bookIds.push(id);
    const res = await api("/api/cart/compare", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ bookIds }),
    });
    renderCompareResult(res);
  } catch (e) {
    $("#overlay-content").innerHTML = `<h2 class="overlay-title">Hiba történt</h2><p class="result-error">${esc(e.message)}</p>`;
  }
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
}

// ---------- események ----------
$("#search-form").addEventListener("submit", (e) => {
  e.preventDefault();
  suggestBox.hidden = true;
  load($("#q").value.trim());
});
$("#q").addEventListener("input", (e) => {
  const q = e.target.value.trim();
  fetchSuggestions(q);
  load(q);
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
  const row = e.target.closest(".suggestion-row");
  if (row) {
    $("#q").value = knownBooks.get(row.dataset.id)?.title || "";
    suggestBox.hidden = true;
    load($("#q").value.trim());
  }
});

$("#results").addEventListener("click", (e) => {
  const addBtn = e.target.closest(".book-add");
  if (addBtn && !addBtn.disabled) {
    addToCart(addBtn.dataset.id, addBtn.dataset.title);
    return;
  }
  const toggle = e.target.closest("[data-toggle]");
  if (toggle) {
    const table = $(`#offers-${CSS.escape(toggle.dataset.toggle)}`);
    const open = !table.hidden;
    table.hidden = open;
    toggle.textContent = open ? "Árak boltonként ▾" : "Árak boltonként ▴";
  }
});

$("#cart").addEventListener("click", (e) => {
  const rm = e.target.closest("[data-rm]");
  if (rm) {
    cart.delete(rm.dataset.rm);
    saveCart();
    renderCart();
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

$("#compare-btn").addEventListener("click", compare);
$("#overlay-close").addEventListener("click", closeOverlay);
$("#results-overlay").addEventListener("click", (e) => {
  if (e.target.id === "results-overlay") closeOverlay();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    if (!$("#results-overlay").hidden) closeOverlay();
    if ($("#cart-panel").classList.contains("open")) closeCartPanel();
  }
});
$("#overlay-content").addEventListener("click", (e) => {
  const tab = e.target.closest(".plan-tab");
  if (tab && lastCompare) {
    activePlanKind = tab.dataset.plan;
    renderCompareResult(lastCompare);
  }
});

$("#cart-toggle").addEventListener("click", openCartPanel);
$("#cart-close").addEventListener("click", closeCartPanel);
$("#cart-scrim").addEventListener("click", closeCartPanel);

// ---------- indulás ----------
initCategories();
renderCart();
load("");
