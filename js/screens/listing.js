// Listing the shop's stock: a file of it to bring into SortSwift (its inventory import: TCGplayer's product number,
// condition, language, printing, quantity, price and cost), or a plain spreadsheet (to list on eBay, or by hand).
// Priced at a share of the market price. Each stock copy remembers how many of it have gone out in a file ("listed"),
// so the next file has only what's new; a sale (here or brought in from orders) takes that down again.
import {html, useState, Icon, money, plural, cleanName, toast, round2, today} from "../ui.js";
import {db, useDb, put, setSetting} from "../store.js";
import {useProducts, copyValue, condName} from "../data.js";

const TWIN = 1000000000;   // (above this, not TCGplayer's products: Japanese printings from Scryfall. Not in SortSwift's file)
// how many of a stock copy haven't gone out in a file yet
export const unlisted = x => Math.max(0, x.qty - Math.min(x.qty, x.listed || 0));
// a stock copy after n of it are sold (or taken out): fewer of it out in files too
export const afterSelling = (x, n) => Object.assign({}, x, {qty: x.qty - n}, x.listed ? {listed: Math.max(0, x.listed - n)} : {});
// (in SortSwift's file: a TCGplayer product, not graded)
const forSortSwift = x => x.pid < TWIN && !x.grade && !x.grading;

const cell = v => { const t = v == null ? "" : String(v); return /[",\n\r]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
const csv = rows => rows.map(r => r.map(cell).join(",")).join("\r\n");
function download(name, text) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], {type: "text/csv;charset=utf-8"}));
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
// the price to ask: a share of the market price, to the cent (none: no market price known)
const askFor = (x, p, pct) => { const v = p ? copyValue(x, p) : null; return v == null ? null : Math.max(0.01, round2(v * pct / 100)); };

// the file's lines: [{x, p, qty, ask}] → its text
export function sortSwiftFile(lines) {
  return csv([["productId", "condition", "language", "printing", "quantity", "price", "cost"]].concat(lines.map(l =>
    [l.x.pid, l.x.cond || "NM", l.p && l.p.lang === "Japanese" ? "JP" : "EN", l.x.ed || "Normal", l.qty, l.ask == null ? "" : l.ask.toFixed(2), l.x.paid == null ? "" : (+l.x.paid).toFixed(2)])));
}
export function spreadsheetFile(lines) {
  return "﻿" + csv([["Card", "Number", "Set", "Rarity", "Finish", "Condition", "Graded", "Quantity", "Market price each", "Your price each", "Paid each", "TCGplayer page"]].concat(lines.map(l => {
    const p = l.p, v = p ? copyValue(l.x, p) : null, g = l.x.grade;
    return [p ? cleanName(p.name) : "", p ? p.number || "" : "", p ? p.setName || "" : "", p ? p.rarity || "" : "", l.x.ed || "", condName(l.x.cond), g ? g.co + " " + g.g : "",
      l.qty, v == null ? "" : v.toFixed(2), l.ask == null ? "" : l.ask.toFixed(2), l.x.paid == null ? "" : (+l.x.paid).toFixed(2), l.x.pid < TWIN ? "https://www.tcgplayer.com/product/" + l.x.pid : ""];
  })));
}

export function ListSheet({onClose}) {
  const store = useDb();
  const stock = store.items.filter(x => x.stock && x.qty > 0);
  const prods = useProducts(stock.map(x => x.pid));
  const [which, setWhich] = useState("new");
  const [kind, setKind] = useState(store.settings.listKind === "sheet" ? "sheet" : "sortswift");
  const [pct, setPct] = useState(String(store.settings.listPct || 100));
  const [mark, setMark] = useState(true);
  const share = Math.max(1, Math.min(1000, +pct || 100));
  const lines = stock.filter(x => kind === "sheet" || forSortSwift(x)).map(x => ({x, p: prods.get(x.pid), qty: which === "new" ? unlisted(x) : x.qty}))
    .filter(l => l.qty > 0).map(l => Object.assign(l, {ask: askFor(l.x, l.p, share)}));
  const copies = lines.reduce((t, l) => t + l.qty, 0), worth = lines.reduce((t, l) => t + (l.ask || 0) * l.qty, 0);
  const left = kind === "sortswift" ? stock.filter(x => !forSortSwift(x)).length : 0;
  const newCount = stock.filter(x => kind === "sheet" || forSortSwift(x)).reduce((t, x) => t + unlisted(x), 0);
  const make = () => {
    if (!lines.length) return;
    download((kind === "sortswift" ? "Withering TCG stock for SortSwift " : "Withering TCG stock ") + today() + ".csv", kind === "sortswift" ? sortSwiftFile(lines) : spreadsheetFile(lines));
    setSetting("listKind", kind);
    setSetting("listPct", share);
    // (what went out in the file: not in the next one)
    const u = mark ? put("items", lines.map(l => Object.assign({}, l.x, {listed: Math.min(l.x.qty, (which === "new" ? l.x.listed || 0 : 0) + l.qty)}))) : null;
    toast("Made a file of " + plural(copies, "card"), u || undefined);
    onClose();
  };
  return html`<div class="scrim" onClick=${onClose}></div>
    <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="listTitle">
      <div class="grabber"></div>
      <div class="sheet-head"><h2 id="listTitle">List your stock</h2><button class="icon-btn" type="button" onClick=${onClose} aria-label="Close"><${Icon} name="close"/></button></div>
      <div class="field"><span>A file for</span><div class="seg" role="group" aria-label="A file for">
        <button type="button" class="chip" aria-pressed=${kind === "sortswift"} onClick=${() => setKind("sortswift")}>SortSwift</button>
        <button type="button" class="chip" aria-pressed=${kind === "sheet"} onClick=${() => setKind("sheet")}>A spreadsheet</button></div>
        <span class="hint">${kind === "sortswift" ? "Bring it into SortSwift's inventory (Import). Try a small one first, to check it comes in right." : "Every detail of each card, to list on eBay or by hand."}</span></div>
      <div class="field"><span>Which cards</span><div class="seg" role="group" aria-label="Which cards">
        <button type="button" class="chip" aria-pressed=${which === "new"} onClick=${() => setWhich("new")}>Not listed yet (${newCount})</button>
        <button type="button" class="chip" aria-pressed=${which === "all"} onClick=${() => setWhich("all")}>All your stock</button></div></div>
      <label class="field"><span>Price at</span><span class="pct-in"><input class="input" type="number" min="1" max="1000" step="1" inputmode="numeric" value=${pct}
        onInput=${e => setPct(e.target.value)} aria-label="Price, percent of market price"/>% of the market price</span></label>
      <label class="check"><input type="checkbox" checked=${mark} onChange=${e => setMark(e.target.checked)}/><span>Mark these as listed, so the next file has only new stock</span></label>
      <p class="hint">${lines.length ? plural(copies, "card") + " in the file, asking " + money(worth) + " in all." : which === "new" ? "Everything in your stock is listed already." : "Nothing in your stock yet."}
        ${left ? " Graded copies and European prints aren't in SortSwift's file (it takes TCGplayer's cards); they're in the spreadsheet." : ""}</p>
      <button class="btn btn-ink btn-block" type="button" disabled=${!lines.length} onClick=${make}><${Icon} name="down"/>Make the file</button>
    </div>`;
}
