// Spare copies: the copies in your collection beyond what you keep, to move into the shop's stock and sell. You keep
// one of each card (or two, or three: your choice), and one more for each master set or checklist it's in (each a
// binder of its own) and each extra copy of it in a binder layout; or, for a card, however many you say. Graded copies,
// and copies away being graded, are kept and never moved; of the rest, the best are kept (near mint first, then 1st
// Edition, then one with a place, then the one you've had longest) and the others are the spares. How many you keep
// is shared between your devices (store.js: "keep": {base, cards: {pid: n}}).
import {html, useState, useEffect, useMemo, useRef, Icon, Sleeve, money, moneyBig, plural, cleanName, shortRarity, toast, uid} from "../ui.js";
import {db, useDb, put, remove, setSetting} from "../store.js";
import {useProducts, useDataInfo, copyValue, CONDITIONS} from "../data.js";
import {checklistOf} from "./sets.js";
import {back} from "../nav.js";

const ED_RANK = ["1st Edition", "Limited", "Unlimited", "Normal"];
const rank = (list, v) => { const i = list.indexOf(v); return i < 0 ? list.length : i; };
const CONDS = CONDITIONS.map(c => c[0]);
// (which of your copies to keep first: the best condition, 1st Edition, one with a place, the one you've had longest)
const keepFirst = (a, b) => rank(CONDS, a.cond) - rank(CONDS, b.cond) || rank(ED_RANK, a.ed || "") - rank(ED_RANK, b.ed || "") ||
  (b.place ? 1 : 0) - (a.place ? 1 : 0) || String(a.added || "").localeCompare(String(b.added || ""));
const raw = x => !x.grade && !x.grading;

export const keepOf = settings => Object.assign({base: 1, cards: {}}, settings.keep || {});
// Every card in your collection: how many you have, keep (and why), and the spare copies: [{pid, have, keep, auto, own
// (you said how many), why (list names), spare, picks: [{item, qty}]}]. cardsOf: Map(list id -> Set of printings)
export function sparesOf(items, lists, cardsOf, keep) {
  const why = new Map(), pockets = new Map();
  for (const l of lists) {
    for (const pid of cardsOf.get(l.id) || []) { if (!why.has(pid)) why.set(pid, []); why.get(pid).push(l.name); }
    for (const k of l.layout || []) { const m = /^copy:(\d+):/.exec(String(k)); if (m) pockets.set(+m[1], (pockets.get(+m[1]) || 0) + 1); }
  }
  const byPid = new Map();
  for (const x of items) if (!x.stock && x.qty > 0) { if (!byPid.has(x.pid)) byPid.set(x.pid, []); byPid.get(x.pid).push(x); }
  const out = [];
  for (const [pid, its] of byPid) {
    const have = its.reduce((t, x) => t + x.qty, 0), names = why.get(pid) || [];
    const auto = Math.max(keep.base || 1, names.length + (pockets.get(pid) || 0));
    const own = keep.cards && keep.cards[pid] != null, n = own ? keep.cards[pid] : auto;
    const loose = its.filter(raw).sort(keepFirst), looseQty = loose.reduce((t, x) => t + x.qty, 0);
    const spare = Math.max(0, Math.min(have - n, looseQty));
    // (the spares: from the end of the keeping order)
    const picks = [];
    let left = spare;
    for (let i = loose.length - 1; i >= 0 && left > 0; i--) { const q = Math.min(left, loose[i].qty); picks.push({item: loose[i], qty: q}); left -= q; }
    out.push({pid, have, keep: n, auto, own, why: names, spare, picks});
  }
  return out;
}

// these copies into the shop's stock (put with a copy already there just like it): an undo
export function toShop(picks) {
  const undos = [];
  for (const {item, qty} of picks) {
    const cur = db.items.find(x => x.id === item.id);
    if (!cur || cur.stock) continue;
    const q = Math.min(qty, cur.qty);
    const same = db.items.find(x => x.stock && x.pid === cur.pid && (x.ed || "") === (cur.ed || "") && x.cond === cur.cond && (x.paid ?? null) === (cur.paid ?? null) &&
      raw(x) && (x.print || "") === (cur.print || ""));
    if (same) {
      undos.push(put("items", Object.assign({}, same, {qty: same.qty + q})));
      undos.push(q >= cur.qty ? remove("items", cur.id) : put("items", Object.assign({}, cur, {qty: cur.qty - q})));
    } else if (q >= cur.qty) undos.push(put("items", Object.assign({}, cur, {stock: true})));
    else {
      undos.push(put("items", Object.assign({}, cur, {qty: cur.qty - q})));
      undos.push(put("items", Object.assign({}, cur, {id: uid(), qty: q, stock: true})));
    }
  }
  return () => undos.reverse().forEach(u => u());
}

// your lists' printings: Map(list id -> Set of printings), or null while it's being worked out
function useListCards(lists) {
  const info = useDataInfo();
  const [cards, setCards] = useState(null);
  const key = JSON.stringify(lists.map(l => [l.id, l.kind, l.setId, l.tokens, l.centers, l.extra, l.skip, l.pids, l.every, l.rules]));
  useEffect(() => {
    if (!info.ready) return;
    let live = true;
    Promise.all(lists.map(l => checklistOf(l).then(c => [l.id, new Set(c.map(p => p.id))]))).then(all => { if (live) setCards(new Map(all)); });
    return () => { live = false; };
  }, [key, info.ready]);
  return cards;
}
// the spare copies, with what they're worth: {rows, count, value} (null while working out)
export function useSpares() {
  const store = useDb();
  const cards = useListCards(store.lists);
  const keep = keepOf(store.settings);
  const rows = useMemo(() => cards ? sparesOf(store.items, store.lists, cards, keep) : null, [store.items, store.lists, cards, store.settings.keep]);
  const prods = useProducts(rows ? rows.map(r => r.pid) : []);
  if (!rows) return null;
  const valued = rows.map(r => { const p = prods.get(r.pid); return Object.assign({}, r, {p, value: p ? r.picks.reduce((t, x) => t + (copyValue(x.item, p) || 0) * x.qty, 0) : 0}); });
  const spare = valued.filter(r => r.spare > 0);
  return {rows: valued, count: spare.reduce((t, r) => t + r.spare, 0), value: spare.reduce((t, r) => t + r.value, 0)};
}

export function SparesScreen() {
  const store = useDb();
  const s = useSpares();
  const keep = keepOf(store.settings);
  // (a card shown here stays shown while you're here, spares or not: moving them, or keeping more, doesn't make it jump away)
  const shown = useRef(new Set());
  const setKeep = changes => setSetting("keep", Object.assign({}, keep, changes));
  const keepCard = (r, n) => {
    const cards = Object.assign({}, keep.cards);
    if (n === r.auto) delete cards[r.pid]; else cards[r.pid] = n;
    setKeep({cards});
  };
  const move = list => {
    const picks = list.flatMap(r => r.picks), n = list.reduce((t, r) => t + r.spare, 0);
    toast("Moved " + plural(n, "card") + " to shop stock", toShop(picks));
  };
  const head = html`<header class="top"><button class="icon-btn back" type="button" onClick=${() => back("shop")} aria-label="Back"><${Icon} name="back"/></button><h1>Spare copies</h1></header>`;
  if (!s) return html`${head}<p class="hint">Working out what you keep…</p>`;
  for (const r of s.rows) if (r.spare > 0) shown.current.add(r.pid);
  const rows = s.rows.filter(r => shown.current.has(r.pid)).sort((a, b) => b.value - a.value || (b.p && a.p ? cleanName(a.p.name).localeCompare(cleanName(b.p.name)) : 0));
  const waiting = rows.filter(r => r.spare > 0);
  return html`${head}
    <p class="hint" style="margin-top:0">Copies in your collection beyond the ones you keep. Move them into your shop stock to sell.</p>
    <div class="field"><span>Keep of every card</span><div class="seg" role="group" aria-label="Keep of every card">${[1, 2, 3].map(n => html`<button type="button" class="chip"
      aria-pressed=${(keep.base || 1) === n} onClick=${() => setKeep({base: n})}>${n === 3 ? "3 (a playset)" : n}</button>`)}</div>
      <span class="hint">And one more for each master set or checklist it's in, and each extra copy in a binder layout. Graded copies are always kept.</span></div>
    <section class="worth" aria-label="Your spare copies">
      <div class="worth-value">${moneyBig(s.value)}</div>
      <div class="worth-sub">${s.count ? plural(s.count, "spare copy", "spare copies") + ", at market price" : "No spare copies right now"}</div>
    </section>
    ${waiting.length ? html`<div class="btn-row" style="margin:0 0 6px"><button class="btn btn-ink" type="button" onClick=${() => move(waiting)}><${Icon} name="shop"/>Move all ${s.count} to shop stock</button></div>` : null}
    ${rows.length ? html`<div class="rows spares">${rows.map(r => html`<div class="row spare-row" key=${r.pid}>
        <a class="pull-pic" href=${"#/card/" + r.pid}>${r.p ? html`<${Sleeve} p=${r.p}/>` : null}</a>
        <span><div class="row-title">${r.p ? cleanName(r.p.name) : "…"}</div>
          <div class="row-sub">${r.p ? r.p.number + " · " + shortRarity(r.p.rarity) : ""}</div>
          <div class="row-sub">You have ${r.have}, keeping ${r.keep}${r.own ? " (your choice)" : r.why.length ? " for " + r.why.join(", ") : ""}</div>
          <div class="spare-keep"><span class="hint">Keep</span><div class="stepper stepper-s"><button type="button" aria-label=${"Keep one fewer " + (r.p ? cleanName(r.p.name) : "")} disabled=${r.keep <= 0}
            onClick=${() => keepCard(r, r.keep - 1)}>−</button><output>${r.keep}</output><button type="button" aria-label=${"Keep one more " + (r.p ? cleanName(r.p.name) : "")} onClick=${() => keepCard(r, r.keep + 1)}>+</button></div></div></span>
        <span class="row-end">${r.spare > 0 ? html`<div class="num">${money(r.value)}</div><button class="btn" type="button" onClick=${() => move([r])}>Move ${r.spare}</button>`
          : html`<span class="hint">No spares</span>`}</span></div>`)}</div>`
      : html`<div class="empty" style="padding:24px 8px"><p>Any copies beyond the ones you keep show up here, ready to move into your shop stock: after opening a box, say.</p></div>`}`;
}

// on the shop's page: how many spares there are
export function SparesLink() {
  const s = useSpares();
  if (!s || !s.count) return null;
  return html`<div class="rows spares-link"><a class="row" href="#/spares"><span class="code">${s.count}</span>
    <span><div class="row-title">Spare copies</div><div class="row-sub">In your collection, beyond the ones you keep: ready to sell</div></span>
    <span class="row-end num">${money(s.value)}<${Icon} name="chevron"/></span></a></div>`;
}
