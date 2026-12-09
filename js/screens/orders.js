// The shop's sales, brought in from a file: SortSwift's orders (Orders, then export them as a CSV) or a TCGplayer order
// export. Each line is matched to its printing (TCGplayer product, card number and rarity, or name and set); the copies
// come out of the shop's stock (the same condition first) and each sale is logged with its price, fees and what the
// copies cost you. Fees come from the file when it has them, else from Settings (the percent on each line, the per-order
// amount once an order). A line already brought in is never brought in twice, so an export that overlaps the last one
// is fine. Cancelled and refunded orders stay out. Buyers' names and addresses aren't read.
import {html, useState, Icon, money, plural, cleanName, toast, uid, round2, today, fmtDate} from "../ui.js";
import {afterSelling} from "./listing.js";
import {db, put, remove} from "../store.js";
import {matchRows, products, condFactor, CONDITIONS} from "../data.js";

// a CSV file's rows (quotes, commas and line breaks inside quotes; Excel's byte-order mark)
export function parseCSV(text) {
  const rows = [];
  let row = [], cell = "", q = false;
  text = String(text || "").replace(/^﻿/, "");
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(c => String(c).trim() !== ""));
}

// the columns, by the names files give them (SortSwift lets you choose its export's columns)
const COLS = {
  order: ["ordernumber", "orderno", "ordernum", "orderid", "order"],
  date: ["orderdate", "solddate", "saledate", "datesold", "dateordered", "orderedat", "placedat", "orderplaced", "paiddate", "createdat", "created", "date"],
  pid: ["tcgplayerproductid", "tcgplayerid", "productid", "tcgproductid"],
  name: ["productname", "cardname", "name", "title", "item", "product"],
  number: ["cardnumber", "number", "collectornumber", "cardno", "setnumber"],
  set: ["setname", "set", "expansion", "group"],
  rarity: ["rarity"],
  cond: ["condition", "cond"],
  ed: ["printing", "edition", "finish", "variant"],
  qty: ["quantity", "qty", "quantitysold", "qtysold", "units", "count"],
  price: ["price", "saleprice", "soldprice", "unitprice", "itemprice", "priceeach", "soldfor", "sellprice", "sellingprice"],
  total: ["linetotal", "itemtotal", "extendedprice", "producttotal", "subtotal", "total", "amount"],
  fees: ["fees", "fee", "totalfees", "sellingfees", "sellerfees", "sellerfee", "marketplacefees", "marketplacefee", "platformfees", "commission"],
  channel: ["channel", "saleschannel", "salechannel", "marketplace", "platform", "source", "store"],
  status: ["status", "orderstatus"]
};
const NOT_SOLD = /cancel|refund|void|return/i;
function columns(headers) {
  const norm = headers.map(h => String(h || "").toLowerCase().replace(/[^a-z0-9]/g, ""));
  const at = {};
  for (const k in COLS) { at[k] = -1; for (const a of COLS[k]) { const i = norm.indexOf(a); if (i >= 0) { at[k] = i; break; } } }
  return at;
}
const amount = v => { const n = parseFloat(String(v || "").replace(/[^0-9.\-]/g, "")); return isFinite(n) ? round2(Math.abs(n)) : null; };
// "2026-10-14", "10/14/2026 3:22 PM", "2026-10-14T19:22:00Z", "Oct 14, 2026" -> "2026-10-14" (your own day)
export function dayOf(raw) {
  const s = String(raw || "").trim();
  const iso = d => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  let m = /^(\d{4})-(\d{2})-(\d{2})(?:$|[ T])/.exec(s);
  if (m && !/(?:[zZ]|[+-]\d\d:?\d\d)$/.test(s)) return m[1] + "-" + m[2] + "-" + m[3];
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})\b/.exec(s);
  if (m) return iso(new Date(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[1] - 1, +m[2]));
  const d = new Date(s);
  return isNaN(d) ? "" : iso(d);
}
const condOf = v => {
  const s = String(v || "").toLowerCase();
  for (const [k, l] of CONDITIONS) if (s === k.toLowerCase() || s.startsWith(l.toLowerCase())) return k;
  return /damage/.test(s) ? "DMG" : /heav/.test(s) ? "HP" : /moder/.test(s) ? "MP" : /light/.test(s) ? "LP" : "NM";
};
const edOf = (v, cond) => { const s = String(v || "") + " " + String(cond || ""); return /1st/i.test(s) ? "1st Edition" : /unlimited/i.test(s) ? "Unlimited" : /limited/i.test(s) ? "Limited" : ""; };

// What a file would do: {lines: [{n, order, date, channel, pid, p, name, cond, ed, qty, price, fees, ref, state ("new", "done":
// brought in before, "off": cancelled or refunded, "bad": not read), why, takes: [{id, n, cost}], short}], fileFees} or {error}
export async function planOrders(text) {
  const rows = parseCSV(text);
  if (rows.length < 2) return {error: "That file has no order lines."};
  const head = rows[0], at = columns(head), list = head.map(h => "“" + String(h).trim() + "”").join(", ");
  if (at.pid < 0 && at.name < 0 && at.number < 0) return {error: "There's no card name, card number or product ID column in it. Its columns are " + list + "."};
  if (at.price < 0 && at.total < 0) return {error: "There's no price the cards sold for (a Price or Total column) in it. Its columns are " + list + "."};
  const get = (r, k) => at[k] >= 0 && r[at[k]] != null ? String(r[at[k]]).trim() : "";
  const body = rows.slice(1);
  const ids = await matchRows(body.map(r => ({pid: get(r, "pid"), number: get(r, "number"), rarity: get(r, "rarity"), name: get(r, "name"), set: get(r, "set")})));
  const ps = await products(ids.filter(Boolean));
  const pOf = new Map(ps.filter(Boolean).map(p => [p.id, p]));
  const done = new Set(db.sales.map(s => s.ref).filter(Boolean));
  const left = new Map(db.items.filter(x => x.stock).map(x => [x.id, x.qty]));
  const seen = new Map(), orders = new Set(), f = db.settings.fees || {pct: 13.25, flat: 0.3};
  const lines = body.map((r, i) => {
    const cond = condOf(get(r, "cond")), ed = edOf(get(r, "ed"), get(r, "cond"));
    const qty = Math.max(1, parseInt(get(r, "qty"), 10) || 1);
    const unit = amount(get(r, "price")), total = amount(get(r, "total"));
    const line = {n: i + 2, order: get(r, "order"), date: dayOf(get(r, "date")) || today(), channel: get(r, "channel") || "SortSwift", pid: ids[i], p: pOf.get(ids[i]) || null,
      name: ids[i] && pOf.get(ids[i]) ? cleanName(pOf.get(ids[i]).name) : get(r, "name"), cond, ed, qty, takes: [], short: 0};
    line.price = unit != null ? unit : total != null ? round2(total / qty) : null;
    if (line.price == null) return Object.assign(line, {state: "bad", why: "no price"});
    if (!line.name && !line.pid) return Object.assign(line, {state: "bad", why: "no card"});
    const fee = amount(get(r, "fees"));
    if (fee != null) line.fees = fee;
    else {
      const first = line.order ? !orders.has(line.order) : true;     // (the per-order amount once an order)
      if (line.order) orders.add(line.order);
      line.fees = line.channel === "In person" ? 0 : round2(line.price * qty * (f.pct || 0) / 100 + (first ? f.flat || 0 : 0));
    }
    const key = ["ss", line.order || line.date, line.pid || line.name.toLowerCase(), cond, ed, qty, line.price].join("|");
    const k = (seen.get(key) || 0) + 1;
    seen.set(key, k);
    line.ref = key + "|" + k;
    if (NOT_SOLD.test(get(r, "status"))) return Object.assign(line, {state: "off", why: get(r, "status").toLowerCase()});
    if (done.has(line.ref)) return Object.assign(line, {state: "done"});
    line.state = "new";
    // the shop's copies of it: the same condition first, then the same edition
    let need = qty;
    const cands = db.items.filter(x => x.stock && x.pid === line.pid && (!ed || !x.ed || x.ed === ed))
      .sort((a, b) => (+(b.cond === cond) - +(a.cond === cond)) || (+(b.ed === ed) - +(a.ed === ed)));
    for (const x of cands) {
      const have = left.get(x.id) || 0;
      if (!need || !have) continue;
      const n = Math.min(need, have);
      left.set(x.id, have - n);
      need -= n;
      line.takes.push({id: x.id, n, cost: x.paid});
    }
    line.short = need;
    return line;
  });
  return {lines, fileFees: at.fees >= 0};
}
// Brings it in: the copies leave the stock, the sales are logged; an Undo puts it all back
export function recordOrders(plan) {
  const sales = [], changes = new Map(), out = {sales: 0, copies: 0, gross: 0};
  for (const line of plan.lines) {
    if (line.state !== "new") continue;
    const base = {date: line.date, pid: line.pid, name: line.name + (line.p && line.p.number ? " (" + line.p.number + ")" : ""), price: line.price, channel: line.channel,
      order: line.order, ref: line.ref, cond: line.cond, ed: line.ed};
    // (a line taken from two of the shop's copies with different costs: a sale for each, the fees shared out)
    const parts = line.takes.map(t => ({n: t.n, cost: t.cost})).concat(line.short ? [{n: line.short, cost: null}] : []);
    for (const part of parts) {
      sales.push(Object.assign({id: uid(), qty: part.n, cost: part.cost == null ? null : part.cost, fees: round2(line.fees * part.n / line.qty)}, base));
      out.sales++; out.copies += part.n; out.gross += part.n * line.price;
    }
    for (const t of line.takes) changes.set(t.id, (changes.get(t.id) || 0) + t.n);
  }
  if (!sales.length) return out;
  const undos = [put("sales", sales)];
  const keepNow = [], goNow = [];
  for (const [id, n] of changes) {
    const x = db.items.find(i => i.id === id);
    if (!x) continue;
    if (x.qty - n > 0) keepNow.push(afterSelling(x, n)); else goNow.push(id);
  }
  if (keepNow.length) undos.push(put("items", keepNow));
  if (goNow.length) undos.push(remove("items", goNow));
  out.gross = round2(out.gross);
  out.undo = () => undos.reverse().forEach(u => u());
  return out;
}

// the sheet in the Shop
export function OrdersSheet({onClose}) {
  const [plan, setPlan] = useState(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const pick = async e => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    setBusy(true); setName(file.name);
    setPlan(await planOrders(await file.text()));
    setBusy(false);
  };
  const go = () => {
    const r = recordOrders(plan);
    toast("Recorded " + plural(r.sales, "sale") + ", " + money(r.gross), r.undo);
    onClose();
  };
  const L = plan && plan.lines ? plan.lines : [];
  const fresh = L.filter(x => x.state === "new"), done = L.filter(x => x.state === "done"), off = L.filter(x => x.state === "off"), bad = L.filter(x => x.state === "bad");
  const copies = fresh.reduce((t, x) => t + x.qty, 0), gross = fresh.reduce((t, x) => t + x.qty * x.price, 0);
  const fromStock = fresh.reduce((t, x) => t + x.takes.reduce((a, b) => a + b.n, 0), 0), short = fresh.reduce((t, x) => t + x.short, 0);
  return html`<div class="scrim" onClick=${onClose}></div>
    <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="ordTitle">
      <div class="grabber"></div>
      <div class="sheet-head"><h2 id="ordTitle">Bring in orders</h2><button class="icon-btn" type="button" onClick=${onClose} aria-label="Close"><${Icon} name="close"/></button></div>
      <p class="hint" style="margin-top:0">In SortSwift, open Orders, choose the dates and export them as a CSV, then choose that file here. A TCGplayer order export works too. The cards sold come out of your shop stock and each sale is logged with its fees. A sale already here isn't added again, and buyers' names aren't read.</p>
      <label class="btn" style="position:relative;overflow:hidden">${plan ? "Choose another file" : "Choose the orders file"}
        <input type="file" accept=".csv,text/csv" onChange=${pick} style="position:absolute;inset:0;opacity:0;cursor:pointer" aria-label="Orders file"/></label>
      ${name ? html` <span class="hint">${name}</span>` : null}
      ${busy ? html`<p class="hint">Reading it…</p>` : null}
      ${plan && plan.error ? html`<p class="verdict verdict-high" role="alert">${plan.error}</p>` : null}
      ${plan && plan.lines ? html`<div role="status" style="margin:16px 0">
        <p style="margin:0 0 6px;font-weight:600">${fresh.length ? plural(copies, "card") + " sold for " + money(gross) : "Nothing new in this file."}</p>
        ${fromStock ? html`<p class="hint" style="margin:0">${plural(fromStock, "card comes", "cards come")} out of your shop stock.</p>` : null}
        ${short ? html`<p class="hint" style="margin:0">${plural(short, "card wasn't", "cards weren't")} in your stock: just the sale is logged.</p>` : null}
        ${done.length ? html`<p class="hint" style="margin:0">${plural(done.length, "line was", "lines were")} brought in before.</p>` : null}
        ${off.length ? html`<p class="hint" style="margin:0">${plural(off.length, "cancelled or refunded line")} left out.</p>` : null}
        ${bad.length ? html`<p class="hint" style="margin:0">${plural(bad.length, "line")} couldn't be read.</p>` : null}
        ${!plan.fileFees && fresh.length ? html`<p class="hint" style="margin:0">The file has no fees, so they're worked out from Settings.</p>` : null}</div>
        <div class="rows" style="margin-bottom:16px">${L.slice(0, 120).map(x => html`<div class="row" key=${x.n} style=${"grid-template-columns:minmax(0,1fr) auto" + (x.state === "new" ? "" : ";opacity:.6")}>
          <span><div class="row-title">${x.name || "Line " + x.n}${x.qty > 1 ? " ×" + x.qty : ""}</div>
            <div class="row-sub">${x.state === "done" ? "Already in your sales" : x.state === "off" ? "Left out: " + x.why : x.state === "bad" ? "Left out: " + x.why
              : [fmtDate(x.date), x.cond, x.takes.length ? "from stock" : "", x.short ? x.short + " not in stock" : ""].filter(Boolean).join(" · ")}</div></span>
          <span class="row-end num">${x.price != null ? money(x.price * x.qty) : ""}</span></div>`)}</div>
        <button class="btn btn-ink btn-block" type="button" disabled=${!fresh.length} onClick=${go}>Record ${fresh.length ? plural(fresh.length, "sale") : "the sales"}</button>` : null}
    </div>`;
}
