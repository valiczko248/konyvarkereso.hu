// Könyvárkereső frontend — sima JS, build nélkül (cPanelen is fut, ahogy van).
const $ = (s) => document.querySelector(s);
const ft = (n) => n.toLocaleString("hu-HU") + " Ft";
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const cart = new Map(JSON.parse(localStorage.getItem("cart") || "[]"));
const saveCart = () => localStorage.setItem("cart", JSON.stringify([...cart]));

async function api(path, opts) {
  const r = await fetch(path, opts);
  const data = await r.json();
  if (!r.ok) throw new Error(data.error || "Hiba");
  return data;
}

const COND = { new: "új", used_like_new: "antik, újszerű", used_good: "antik, jó állapot", used_acceptable: "antik" };
const initials = (t) => t.split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase();

function cover(b) {
  return b.coverImageUrl
    ? `<img class="cover" src="${esc(b.coverImageUrl)}" alt="" loading="lazy">`
    : `<div class="cover ph">${esc(initials(b.title))}</div>`;
}

function renderBooks(books) {
  $("#results").innerHTML = books
    .map(
      (b) => `<li class="book">
        ${cover(b)}
        <div class="info">
          ${b.category ? `<span class="chip">${esc(b.category)}</span>` : ""}
          <h3>${esc(b.title)}</h3>
          <div class="au">${esc(b.authors.join(", "))}</div>
          <div class="pr">${b.minPriceHuf != null ? `már <b>${ft(b.minPriceHuf)}</b>-tól · ${b.offerCount} boltban` : "Nincs ajánlat"}</div>
          ${b.offers.length ? `<details><summary>Árak boltonként</summary><table>${b.offers
            .map((o) => `<tr><td><a href="${esc(o.url)}" target="_blank" rel="noopener">${esc(o.merchantName)}</a> <span class="muted">${COND[o.condition] || ""}</span></td><td class="r">${ft(o.priceHuf)}</td></tr>`)
            .join("")}</table></details>` : ""}
        </div>
        <button data-id="${esc(b.id)}" data-title="${esc(b.title)}" ${cart.has(b.id) ? "disabled" : ""}>
          ${cart.has(b.id) ? "Kosárban" : "Kosárba"}
        </button>
      </li>`
    )
    .join("");
}

let lastBooks = [];
async function load(q) {
  const cat = $("#cat").value;
  const cq = cat ? `category=${encodeURIComponent(cat)}` : "";
  const data =
    q && q.length >= 2
      ? await api(`/api/books/search?q=${encodeURIComponent(q)}&${cq}`)
      : await api(`/api/books?${cq}`);
  lastBooks = data.books;
  $("#result-info").textContent = q
    ? `${data.books.length} találat erre: „${q}”${cat ? ` (${cat})` : ""}`
    : `${data.books.length} könyv${cat ? ` – ${cat}` : " a katalógusban"}`;
  renderBooks(lastBooks);
}

function renderCart() {
  $("#cart").innerHTML = [...cart]
    .map(([id, title]) => `<li><span>${esc(title)}</span><button data-rm="${esc(id)}">✕</button></li>`)
    .join("");
  $("#cart-count").textContent = cart.size;
  $("#cart-empty").hidden = cart.size > 0;
  $("#compare-btn").disabled = cart.size === 0;
  $("#compare").hidden = true;
  renderBooks(lastBooks);
}

function renderPlan(res, plan) {
  const byShop = {};
  for (const [bookId, m] of Object.entries(plan.assignment)) (byShop[m] = byShop[m] || []).push(bookId);
  const priceOf = (bookId, m) => res.offers.find((o) => o.bookId === bookId && o.merchantId === m);
  return Object.entries(byShop)
    .map(([m, ids]) => {
      const name = (res.coverage[m] && res.coverage[m].name) || m;
      const rows = ids
        .map((id) => {
          const o = priceOf(id, m);
          return `<tr><td><a href="${esc(o.url)}" target="_blank" rel="noopener">${esc(res.bookTitles[id])}</a></td><td class="r">${ft(o.priceHuf)}</td></tr>`;
        })
        .join("");
      const ship = plan.perMerchantShipping[m] || 0;
      return `<div class="shop">${esc(name)}</div><table>${rows}<tr><td class="muted">Szállítás</td><td class="r muted">${ship ? ft(ship) : "ingyenes"}</td></tr></table>`;
    })
    .join("");
}

async function compare() {
  const box = $("#compare");
  box.hidden = false;
  box.innerHTML = "<p class='muted'>Számolás…</p>";
  try {
    const res = await api("/api/cart/compare", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ bookIds: [...cart.keys()] }),
    });
    if (!res.optimized) {
      box.innerHTML = "<p>Ezekre a könyvekre most nincs ajánlat.</p>";
      return;
    }
    const opt = res.optimized;
    const saving = res.simpleWithShippingHuf != null ? res.simpleWithShippingHuf - opt.totalCostHuf : 0;
    box.innerHTML = `
      <h2>Legolcsóbb összeállítás</h2>
      <div class="total">${ft(opt.totalCostHuf)}</div>
      <div class="muted">könyvek ${ft(opt.booksCostHuf)} + szállítás ${opt.shippingCostHuf ? ft(opt.shippingCostHuf) : "0 Ft"}</div>
      ${saving > 0 ? `<div class="save">${ft(saving)}-tal olcsóbb, mint könyvenként a legolcsóbb boltot választani.</div>` : ""}
      ${renderPlan(res, opt)}
      ${res.missingBookIds.length ? `<p class="muted">Nincs ajánlat: ${res.missingBookIds.length} könyvre.</p>` : ""}`;
  } catch (e) {
    box.innerHTML = `<p>Hiba: ${esc(e.message)}</p>`;
  }
}

$("#search-form").addEventListener("submit", (e) => {
  e.preventDefault();
  load($("#q").value.trim()).catch((err) => ($("#result-info").textContent = "Hiba: " + err.message));
});
$("#cat").addEventListener("change", () => load($("#q").value.trim()));
api("/api/books/categories").then((d) => {
  $("#cat").insertAdjacentHTML("beforeend", d.categories.map((c) => `<option>${esc(c)}</option>`).join(""));
});

$("#results").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-id]");
  if (!b) return;
  cart.set(b.dataset.id, b.dataset.title);
  saveCart();
  renderCart();
});
$("#cart").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-rm]");
  if (!b) return;
  cart.delete(b.dataset.rm);
  saveCart();
  renderCart();
});
$("#compare-btn").addEventListener("click", compare);

renderCart();
load("").catch((err) => ($("#result-info").textContent = "Hiba: " + err.message));
