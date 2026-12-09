// Card show mode: buying at a show, fast. Find a card by name or code (or by its photo, with the camera), see what it
// sells for and your offer at the percentage you buy at; build up a stack, each card's edition, condition and how many;
// the stack's market total and your offer for it all. Bought it: what you paid in all, shared out across the cards by
// their prices, and the lot into your collection or the shop's stock in one go. The stack is kept on this device
// until then (closing the app at the show loses nothing).
import {html, useState, useEffect, useRef, useMemo, Icon, Sleeve, money, moneyBig, plural, cleanName, labelOf, toast, uid, round2, today, fmtDate} from "../ui.js";
import {useDb, put, setSetting} from "../store.js";
import {search, useProducts, useDataInfo, priceOf, editionsOf, condFactor, CONDITIONS} from "../data.js";
import {PlacePicker} from "./add.js";
import {back} from "../nav.js";
import {CameraSheet} from "./camera.js";

const STACK_KEY = "mtgv.showStack", PCTS = [50, 60, 70, 80, 90];
const readStack = () => { try { const v = JSON.parse(localStorage.getItem(STACK_KEY) || "[]"); return Array.isArray(v) ? v.filter(l => l && l.pid) : []; } catch (e) { return []; } };
const keepStack = l => { try { localStorage.setItem(STACK_KEY, JSON.stringify(l)); } catch (e) { /* (storage off: this visit only) */ } };
// a line's market price each, for its edition and condition (null: no price)
export const marketOf = (p, l) => { const pr = p && priceOf(p, l.ed); return pr && pr.m != null ? round2(pr.m * condFactor(l.cond)) : null; };
// what you paid, shared across the stack by each line's market value (lines with no price share what's left evenly,
// when nothing has a price): [paid each, ...] in the stack's order, adding up to the total (to the cent)
export function shareOut(lines, total) {
  const vals = lines.map(l => (l.m || 0) * l.qty), sum = vals.reduce((a, b) => a + b, 0), copies = lines.reduce((a, l) => a + l.qty, 0);
  const each = lines.map((l, i) => sum > 0 ? round2(total * vals[i] / sum / l.qty) : round2(total / copies));
  // (the cents rounding left over: on the dearest line, so it all adds up)
  const off = round2(total - each.reduce((t, e, i) => t + e * lines[i].qty, 0));
  if (off && lines.length) { const i = vals.indexOf(Math.max(...vals)); each[i] = round2(each[i] + off / lines[i].qty); }
  return each;
}

export function ShowScreen() {
  const store = useDb();
  const info = useDataInfo();
  const [stack, setStack] = useState(readStack);
  const [text, setText] = useState("");
  const [res, setRes] = useState([]);
  const [buying, setBuying] = useState(false);
  const [cam, setCam] = useState(false);
  const input = useRef(null);
  const pct = PCTS.includes(store.settings.showPct) ? store.settings.showPct : 70;
  const prods = useProducts(stack.map(l => l.pid));
  const save = l => { setStack(l); keepStack(l); };
  useEffect(() => {
    const t = text.trim();
    if (!t) { setRes([]); return; }
    let live = true;
    const k = setTimeout(() => search(t, {limit: 8}).then(r => { if (live) setRes(r.items); }), 120);
    return () => { live = false; clearTimeout(k); };
  }, [text, info.ready]);
  const add = (p, quiet) => {
    const eds = editionsOf(p), ed = eds[0] || "";
    const same = stack.find(l => l.pid === p.id && l.ed === ed && l.cond === "NM");
    save(same ? stack.map(l => l === same ? Object.assign({}, l, {qty: l.qty + 1}) : l) : stack.concat({k: uid(), pid: p.id, ed, cond: "NM", qty: 1}));
    if (quiet) return;                                  // (from the camera: it says so itself, and stays open)
    toast("In the stack: " + cleanName(p.name));
    setText("");
    if (input.current) input.current.focus();
  };
  const change = (k, ch) => save(stack.map(l => l.k === k ? Object.assign({}, l, ch) : l));
  const drop = k => save(stack.filter(l => l.k !== k));
  const lines = stack.map(l => { const p = prods.get(l.pid) || null, m = marketOf(p, l); return Object.assign({}, l, {p, m, offer: m == null ? null : round2(m * pct / 100)}); });
  const market = round2(lines.reduce((t, l) => t + (l.m || 0) * l.qty, 0)), offer = round2(lines.reduce((t, l) => t + (l.offer || 0) * l.qty, 0));
  const copies = lines.reduce((t, l) => t + l.qty, 0), unpriced = lines.filter(l => l.p && l.m == null).length;
  return html`<header class="top"><button class="icon-btn back" type="button" onClick=${() => back("shop")} aria-label="Back"><${Icon} name="back"/></button><h1>Card show</h1></header>
    <div class="field show-pct"><span>Offer at</span><div class="seg" role="group" aria-label="Offer at">${PCTS.map(n => html`<button type="button" class="chip" aria-pressed=${pct === n}
      onClick=${() => setSetting("showPct", n)}>${n}%</button>`)}</div></div>
    <div class="search search-with-cam show-search"><${Icon} name="search"/>
      <input ref=${input} class="input" type="search" enterkeyhint="search" autocomplete="off" autocapitalize="off" spellcheck="false"
        placeholder="Card name or code, like CORI-EN001" aria-label="Find a card" value=${text} onInput=${e => setText(e.target.value)}/>
      <button class="icon-btn search-cam" type="button" aria-label="Read a card's code with the camera" onClick=${() => setCam(true)}><${Icon} name="camera"/></button></div>
    ${text.trim() ? html`<div class="rows show-results">${res.length ? res.map(p => { const pr = priceOf(p); return html`<button type="button" class="row show-result" key=${p.id} onClick=${() => add(p)}>
        <span class="show-thumb"><${Sleeve} p=${p}/></span>
        <span><div class="row-title">${cleanName(p.name)}</div><div class="row-sub">${[p.number || p.setCode, labelOf(p)].filter(Boolean).join(" · ")}</div></span>
        <span class="row-end"><div class="num">${pr ? money(pr.m) : "–"}</div><div class="hint">${pr ? "offer " + money(round2(pr.m * pct / 100)) : "no price"}</div></span></button>`; })
      : html`<p class="hint" style="padding:12px 14px">${info.ready ? "Nothing matches yet." : "Loading the card list…"}</p>`}</div>` : null}
    <section class="section-h"><h2>The stack</h2><span class="hint">${copies ? plural(copies, "card") : "Empty"}</span></section>
    ${lines.length ? html`<div class="rows">${lines.map(l => html`<${StackLine} key=${l.k} l=${l} onChange=${ch => change(l.k, ch)} onDrop=${() => drop(l.k)}/>`)}</div>`
      : html`<p class="hint">Find each card they're selling and tap it: it goes in the stack with its price and your offer.</p>`}
    ${lines.length && !text.trim() ? html`<div class="show-total" aria-live="polite">
      <div><span class="hint">Market</span><b class="num">${moneyBig(market)}</b></div>
      <div><span class="hint">Your offer at ${pct}%</span><b class="num show-offer">${moneyBig(offer)}</b></div>
      ${unpriced ? html`<p class="hint show-unpriced">${plural(unpriced, "card")} with no price yet: not in the totals.</p>` : null}
      <div class="btn-row"><button class="btn btn-ink" type="button" onClick=${() => setBuying(true)}>Bought it</button>
        <button class="btn btn-quiet" type="button" onClick=${() => { const was = stack; save([]); toast("Stack cleared", () => save(was)); }}>Clear the stack</button></div></div>` : null}
    ${cam ? html`<${CameraSheet} title="Into the stack" keepOpen onPick=${p => add(p, true)} onClose=${() => setCam(false)}/>` : null}
    ${buying ? html`<${BoughtSheet} lines=${lines} offer=${offer} onClose=${() => setBuying(false)} onDone=${() => { save([]); setBuying(false); }}/>` : null}`;
}

// one card in the stack: its edition, condition and how many; its price and your offer
function StackLine({l, onChange, onDrop}) {
  const eds = l.p ? editionsOf(l.p) : [];
  return html`<div class="row show-line">
    <span class="show-thumb">${l.p ? html`<a href=${"#/card/" + l.p.id}><${Sleeve} p=${l.p}/></a>` : html`<div class="sleeve"></div>`}</span>
    <span class="show-line-main"><div class="row-title">${l.p ? cleanName(l.p.name) : "…"}</div>
      <div class="row-sub">${l.p ? [l.p.number || l.p.setCode, labelOf(l.p)].filter(Boolean).join(" · ") : ""}</div>
      <div class="show-line-controls">
        ${eds.length > 1 ? html`<select class="input input-s" aria-label="Edition" value=${l.ed} onChange=${e => onChange({ed: e.target.value})}>${eds.map(e => html`<option value=${e}>${e}</option>`)}</select>` : null}
        <select class="input input-s" aria-label="Condition" value=${l.cond} onChange=${e => onChange({cond: e.target.value})}>${CONDITIONS.map(([k, n]) => html`<option value=${k}>${k}</option>`)}</select>
        <div class="stepper stepper-s"><button type="button" aria-label="One fewer" onClick=${() => l.qty > 1 ? onChange({qty: l.qty - 1}) : onDrop()}>−</button><output aria-live="polite">${l.qty}</output>
          <button type="button" aria-label="One more" onClick=${() => onChange({qty: l.qty + 1})}>+</button></div></div></span>
    <span class="row-end"><div class="num">${l.m == null ? "–" : money(l.m * l.qty)}</div><div class="hint">${l.offer == null ? "No price" : "offer " + money(l.offer * l.qty)}</div>
      <button class="icon-btn show-drop" type="button" aria-label=${"Take " + (l.p ? cleanName(l.p.name) : "it") + " out of the stack"} onClick=${onDrop}><${Icon} name="close"/></button></span></div>`;
}

// bought: what you paid for it all, shared across the cards; into the collection or the shop's stock
function BoughtSheet({lines, offer, onClose, onDone}) {
  const store = useDb();
  const [paid, setPaid] = useState(String(Math.round(offer)));
  const [shop, setShop] = useState(!!store.settings.showToShop);
  const [place, setPlace] = useState("");
  useEffect(() => { const k = e => e.key === "Escape" && onClose(); addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, []);
  const total = Math.max(0, +paid || 0), ok = lines.filter(l => l.p), copies = ok.reduce((t, l) => t + l.qty, 0);
  const each = useMemo(() => shareOut(ok, round2(total)), [lines, total]);
  const add = () => {
    const now = new Date().toISOString(), note = "Card show, " + fmtDate(today());
    const recs = ok.map((l, i) => ({id: uid(), pid: l.pid, ed: l.ed, cond: l.cond, qty: l.qty, paid: each[i], place: place.trim(), stock: shop, note, added: now}));
    const undo = put("items", recs);
    setSetting("showToShop", shop);
    toast("Added " + plural(copies, "card") + (shop ? " to the shop" : " to your collection"), undo);
    onDone();
  };
  return html`<div class="scrim" onClick=${onClose}></div>
    <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="boughtTitle">
      <div class="grabber"></div>
      <div class="sheet-head"><h2 id="boughtTitle">Bought it</h2><button class="icon-btn" type="button" onClick=${onClose} aria-label="Close"><${Icon} name="close"/></button></div>
      <label class="field"><span>What you paid for all ${plural(copies, "card")}</span>
        <input class="input" type="number" min="0" step="0.01" inputmode="decimal" value=${paid} onInput=${e => setPaid(e.target.value)} aria-label="What you paid in all"/></label>
      <p class="hint" style="margin:-6px 0 14px">Shared across the cards by their prices, so each copy knows what it cost you.</p>
      <div class="field"><span>Into</span><div class="seg" role="group" aria-label="Into">
        <button type="button" class="chip" aria-pressed=${!shop} onClick=${() => setShop(false)}>Your collection</button>
        <button type="button" class="chip" aria-pressed=${shop} onClick=${() => setShop(true)}>The shop's stock</button></div></div>
      <${PlacePicker} value=${place} onChange=${setPlace} label="Where they're kept (optional)" placeholder=${shop ? "Like Shop box" : "Like Show pickups"}/>
      <div class="rows show-shares">${ok.map((l, i) => html`<div class="row" key=${l.k}><span><div class="row-title">${cleanName(l.p.name)}${l.qty > 1 ? " ×" + l.qty : ""}</div>
        <div class="row-sub">${[l.p.number, l.ed, l.cond].filter(Boolean).join(" · ")}</div></span><span class="row-end"><div class="num">${money(each[i])}</div><div class="hint">each</div></span></div>`)}</div>
      <button class="btn btn-ink btn-block" type="button" onClick=${add} disabled=${!copies}>Add ${plural(copies, "card")} ${shop ? "to the shop" : "to your collection"}</button>
    </div>`;
}
