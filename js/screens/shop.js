// The shop (Withering TCG): stock for sale, kept apart from your collection; recording a sale (the fees worked out from
// Settings); and the money, month by month: sold, fees, what the cards cost you, profit.
import {html, useState, useMemo, Icon, Sleeve, CardGrid, money, moneyBig, signed, plural, cleanName, shortRarity, toast, uid, round2, today, fmtDate} from "../ui.js";
import {db, useDb, put, remove, setSetting} from "../store.js";
import {useProducts, priceOf, condName} from "../data.js";
import {useOwned} from "./cards.js";
import {OrdersSheet} from "./orders.js";
import {SparesLink} from "./spares.js";
import {ListSheet, unlisted, afterSelling} from "./listing.js";

const CHANNELS = ["TCGplayer", "eBay", "In person", "Other"];
const feeFor = (total, channel) => {
  if (channel === "In person") return 0;
  const f = db.settings.fees || {pct: 13.25, flat: 0.3};
  return round2(total * (f.pct || 0) / 100 + (f.flat || 0));
};
const monthName = m => new Date(+m.slice(0, 4), +m.slice(5, 7) - 1, 1).toLocaleDateString("en-US", {month: "long", year: "numeric"});

export function ShopScreen() {
  const store = useDb();
  const stock = useOwned(x => x.stock);
  const [selling, setSelling] = useState(null);
  const [importing, setImporting] = useState(false);
  const [listing, setListing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const toList = stock.reduce((t, o) => t + unlisted(o.item), 0);
  const stockValue = stock.reduce((t, o) => t + o.total, 0), stockCount = stock.reduce((t, o) => t + o.item.qty, 0);
  const months = useMemo(() => {
    const m = new Map();
    for (const s of store.sales) {
      const k = String(s.date).slice(0, 7);
      const x = m.get(k) || {k, sold: 0, fees: 0, cost: 0, n: 0, noCost: 0};
      x.sold += s.price * s.qty; x.fees += s.fees || 0; x.n += s.qty;
      if (s.cost != null) x.cost += s.cost * s.qty; else x.noCost += s.qty;
      m.set(k, x);
    }
    return [...m.values()].sort((a, b) => b.k.localeCompare(a.k)).map(x => Object.assign(x, {profit: x.sold - x.fees - x.cost}));
  }, [store.sales]);
  const thisMonth = months.find(x => x.k === today().slice(0, 7));
  const recent = store.sales.slice().sort((a, b) => String(b.date).localeCompare(String(a.date)) || (b.mod || 0) - (a.mod || 0)).slice(0, 12);
  return html`<header class="top"><h1>Shop</h1><a class="icon-btn" href="#/add?to=shop" aria-label="Add stock"><${Icon} name="plus"/></a></header>
    <div class="facts" style="margin-top:4px">
      <div class="fact"><b>${moneyBig(stockValue)}</b><span>Stock, ${plural(stockCount, "card")}</span></div>
      <div class="fact"><b>${moneyBig(thisMonth ? thisMonth.sold : 0)}</b><span>Sold this month</span></div>
      <div class="fact"><b class=${thisMonth && thisMonth.profit < 0 ? "loss" : ""}>${moneyBig(thisMonth ? thisMonth.profit : 0)}</b><span>Profit this month</span></div>
    </div>
    <div class="btn-row" style="margin:0 0 6px"><a class="btn" href="#/show"><${Icon} name="tag"/>Card show</a>
      ${stock.length ? html`<button class="btn" type="button" onClick=${() => setListing(true)}><${Icon} name="down"/>List your stock</button>` : null}
      <button class="btn" type="button" onClick=${() => setImporting(true)}>Bring in SortSwift orders</button>
      ${store.sales.length ? html`<button class="btn btn-quiet" type="button" onClick=${() => setExporting(true)}>Export sales</button>` : null}</div>
    <${SparesLink}/>
    <section class="section-h"><h2>Stock</h2><span class="hint">${toList ? plural(toList, "card") + " not listed yet · " : ""}Tap a card to sell it</span></section>
    ${stock.length ? html`<${CardGrid} items=${stock.slice().sort((a, b) => (b.value ?? 0) - (a.value ?? 0))} keyOf=${o => o.item.id}
        renderItem=${o => html`<button type="button" class="tile" onClick=${() => setSelling(o)}><${Sleeve} p=${o.p} qty=${o.item.qty}/>
          <div class="tile-meta"><div class="tile-name">${o.p ? cleanName(o.p.name) : "…"}</div><div class="tile-sub">${o.item.cond} · ${o.p ? shortRarity(o.p.rarity) : ""}</div><div class="tile-price">${money(o.value)}</div></div></button>`}/>`
      : html`<div class="empty" style="padding:24px 8px"><p>Cards you're selling go here, apart from your own collection. Add them, then record each sale.</p><a class="btn btn-ink" href="#/add?to=shop"><${Icon} name="plus"/>Add stock</a></div>`}
    ${recent.length ? html`<section class="section-h"><h2>Recent sales</h2></section>
      <div class="rows">${recent.map(s => html`<div class="row" key=${s.id} style="grid-template-columns:minmax(0,1fr) auto">
        <span><div class="row-title">${s.name}${s.qty > 1 ? " ×" + s.qty : ""}</div><div class="row-sub">${[fmtDate(s.date), s.channel, s.order ? "order " + s.order : ""].filter(Boolean).join(" · ")}</div></span>
        <span class="row-end"><div class="num">${money(s.price * s.qty)}</div><button class="hint" type="button" style="border:0;background:none;padding:2px 0;text-decoration:underline" onClick=${() => toast("Sale removed", remove("sales", s.id))}>Remove</button></span></div>`)}</div>` : null}
    ${months.length ? html`<section class="section-h"><h2>Month by month</h2></section>
      <div class="rows">${months.map(m => html`<div class="row" key=${m.k} style="grid-template-columns:minmax(0,1fr) auto">
        <span><div class="row-title">${monthName(m.k)}</div><div class="row-sub">${plural(m.n, "card")} sold for ${money(m.sold)}, ${money(m.fees)} fees, ${money(m.cost)} cost${m.noCost ? " (" + m.noCost + " with no price paid)" : ""}</div></span>
        <span class="row-end num"><span class=${m.profit >= 0 ? "gain" : "loss"}>${signed(m.profit)}</span></span></div>`)}</div>` : null}
    ${selling ? html`<${SellSheet} o=${selling} onClose=${() => setSelling(null)}/>` : null}
    ${importing ? html`<${OrdersSheet} onClose=${() => setImporting(false)}/>` : null}
    ${listing ? html`<${ListSheet} onClose=${() => setListing(false)}/>` : null}
    ${exporting ? html`<${SalesSheet} onClose=${() => setExporting(false)}/>` : null}`;
}

// the sales as a spreadsheet file (for your records, or taxes): one year's, or every year's; each sale, then the totals
const yearsOf = sales => [...new Set(sales.map(s => String(s.date).slice(0, 4)).filter(y => /^\d{4}$/.test(y)))].sort().reverse();
export function salesTotals(sales) {
  const t = {sales: sales.length, cards: 0, sold: 0, fees: 0, cost: 0, noCost: 0};
  for (const s of sales) {
    t.cards += s.qty; t.sold += s.price * s.qty; t.fees += s.fees || 0;
    if (s.cost != null) t.cost += s.cost * s.qty; else t.noCost += s.qty;
  }
  for (const k of ["sold", "fees", "cost"]) t[k] = round2(t[k]);
  t.profit = round2(t.sold - t.fees - t.cost);
  return t;
}
export function salesFile(sales) {
  const cell = v => { const t = v == null ? "" : String(v); return /[",\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
  const head = ["Date", "Card", "Edition", "Condition", "Quantity", "Price each", "Total", "Fees", "Cost each", "Cost total", "Profit", "Sold on", "Order"];
  const rows = sales.slice().sort((a, b) => String(a.date).localeCompare(String(b.date))).map(s => {
    const total = round2(s.price * s.qty), cost = s.cost == null ? null : round2(s.cost * s.qty);
    return [s.date, s.name, s.ed || "", s.cond ? condName(s.cond) : "", s.qty, s.price.toFixed(2), total.toFixed(2), (s.fees || 0).toFixed(2),
      s.cost == null ? "" : s.cost.toFixed(2), cost == null ? "" : cost.toFixed(2), cost == null ? "" : round2(total - (s.fees || 0) - cost).toFixed(2), s.channel || "", s.order || ""];
  });
  const t = salesTotals(sales);
  // (the totals, under a blank line; with no price paid written down, a card counts as costing nothing)
  const foot = [[], ["Totals", plural(t.sales, "sale"), "", "", t.cards, "", t.sold.toFixed(2), t.fees.toFixed(2), "", t.cost.toFixed(2), t.profit.toFixed(2),
    t.noCost ? plural(t.noCost, "card") + " with no price paid" : "", ""]];
  return "\ufeff" + [head].concat(rows, foot).map(r => r.map(cell).join(",")).join("\r\n");
}
function SalesSheet({onClose}) {
  const store = useDb();
  const years = yearsOf(store.sales), thisYear = today().slice(0, 4);
  const [year, setYear] = useState(years.includes(thisYear) ? thisYear : years[0] || "all");
  const sales = store.sales.filter(s => year === "all" || String(s.date).startsWith(year)), t = salesTotals(sales);
  const save = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([salesFile(sales)], {type: "text/csv;charset=utf-8"}));
    a.download = "Withering TCG sales " + (year === "all" ? "to " + today() : year) + ".csv";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    toast("Exported " + plural(sales.length, "sale"));
    onClose();
  };
  return html`<div class="scrim" onClick=${onClose}></div>
    <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="salesTitle">
      <div class="grabber"></div>
      <div class="sheet-head"><h2 id="salesTitle">Export sales</h2><button class="icon-btn" type="button" onClick=${onClose} aria-label="Close"><${Icon} name="close"/></button></div>
      <div class="field"><span>Which sales</span><div class="seg" role="group" aria-label="Which sales">${years.map(y => html`<button type="button" class="chip" aria-pressed=${year === y} onClick=${() => setYear(y)}>${y}</button>`)}
        <button type="button" class="chip" aria-pressed=${year === "all"} onClick=${() => setYear("all")}>Every year</button></div></div>
      <div class="facts sales-totals">
        <div class="fact"><b>${money(t.sold)}</b><span>Sold, ${plural(t.cards, "card")}</span></div>
        <div class="fact"><b>${money(t.fees)}</b><span>Fees</span></div>
        <div class="fact"><b>${money(t.cost)}</b><span>What the cards cost you</span></div>
        <div class="fact"><b class=${t.profit < 0 ? "loss" : "gain"}>${signed(t.profit)}</b><span>Profit</span></div>
      </div>
      ${t.noCost ? html`<p class="hint">${plural(t.noCost, "card")} sold with no price paid written down: counted as costing nothing.</p>` : null}
      <p class="hint">Each sale on a line (date, card, edition, condition, price, fees, cost, profit, where it sold), with the totals at the bottom.</p>
      <button class="btn btn-ink btn-block" type="button" disabled=${!sales.length} onClick=${save}><${Icon} name="down"/>Download ${year === "all" ? "every year's" : year + "'s"} sales</button>
    </div>`;
}

// a sale: how many, for how much, where; the copies leave the stock and the sale is logged with what they cost you
function SellSheet({o, onClose}) {
  const {item, p} = o;
  const [qty, setQty] = useState(1);
  const [price, setPrice] = useState(o.value != null ? String(round2(o.value)) : "");
  const [channel, setChannel] = useState(db.settings.lastChannel || "TCGplayer");
  const [fees, setFees] = useState(null);
  const [order, setOrder] = useState("");
  const total = (+price || 0) * qty, autoFee = feeFor(total, channel), fee = fees == null ? autoFee : +fees || 0;
  const sell = () => {
    if (!(+price > 0)) return;
    const sale = {id: uid(), date: today(), pid: item.pid, name: p ? cleanName(p.name) + (p.number ? " (" + p.number + ")" : "") : "", qty, price: round2(+price),
      fees: round2(fee), cost: item.paid, channel, order: order.trim(), ed: item.ed, cond: item.cond};
    const u1 = put("sales", sale);
    const u2 = qty >= item.qty ? remove("items", item.id) : put("items", afterSelling(item, qty));
    setSetting("lastChannel", channel);
    toast("Sold " + sale.name + " for " + money(total), () => { u2(); u1(); });
    onClose();
  };
  return html`<div class="scrim" onClick=${onClose}></div>
    <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="sellTitle">
      <div class="grabber"></div>
      <div class="sheet-head"><h2 id="sellTitle">Sell ${p ? cleanName(p.name) : ""}</h2><button class="icon-btn" type="button" onClick=${onClose} aria-label="Close"><${Icon} name="close"/></button></div>
      <p class="hint" style="margin-top:0">${p ? p.number + " · " + p.rarity + " · " : ""}${condName(item.cond)}, ${item.qty} in stock${item.paid != null ? ", paid " + money(item.paid) + " each" : ""}. Market ${money(o.value)}.</p>
      <div class="field"><span>Sold on</span><div class="seg">${CHANNELS.map(c => html`<button type="button" class="chip" aria-pressed=${channel === c} onClick=${() => { setChannel(c); setFees(null); }}>${c}</button>`)}</div></div>
      <div style="display:grid;grid-template-columns:auto minmax(0,1fr);gap:16px;align-items:end">
        <div class="field"><span>How many</span><div class="stepper"><button type="button" aria-label="One fewer" onClick=${() => setQty(Math.max(1, qty - 1))}>−</button><output>${qty}</output><button type="button" aria-label="One more" onClick=${() => setQty(Math.min(item.qty, qty + 1))}>+</button></div></div>
        <label class="field"><span>Price each</span><input class="input" type="number" min="0" step="0.01" inputmode="decimal" value=${price} onInput=${e => setPrice(e.target.value)}/></label>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px">
        <label class="field"><span>Fees</span><input class="input" type="number" min="0" step="0.01" inputmode="decimal" value=${fees == null ? autoFee : fees} onInput=${e => setFees(e.target.value)}/></label>
        <label class="field"><span>Order number (optional)</span><input class="input" value=${order} onInput=${e => setOrder(e.target.value)}/></label>
      </div>
      <p class="hint">You keep ${money(total - fee)}${item.paid != null ? ", " + signed(total - fee - item.paid * qty) + " profit" : ""}.</p>
      <button class="btn btn-ink btn-block" type="button" disabled=${!(+price > 0)} onClick=${sell}>Record the sale</button>
    </div>`;
}
