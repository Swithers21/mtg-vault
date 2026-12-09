// The hunt: is this a good price (at a show, online)? Your want list, cards apart from sealed product, each set by
// itself, each with the price you'd pay if you like; wants whose market price is down to yours, first. Everything still
// missing from your master sets, cheapest first, each with its TCGplayer page. Every set and master set folds open and
// shut, and stays as you left it (on this device).
import {html, useState, useEffect, useMemo, Icon, Sleeve, money, moneyBig, plural, cleanName, shortRarity, labelOf, toast, uid, round2, tcgplayerUrl} from "../ui.js";
import {db, useDb, put, remove} from "../store.js";
import {search, priceOf, products, productNow, useProducts, CONDITIONS, condFactor, editionsOf, bySet} from "../data.js";
import {useChecklist, ownedKeys, ownKey} from "./sets.js";

// a sealed product (a box, a pack, a bundle...), not a card
export const isSealed = p => !!p && p.kind === "sealed" && p.tag !== "center";
const worth = items => items.reduce((t, x) => t + (priceOf(x.p)?.m || 0), 0);

// which groups are open: {"want-card:Chaos Origins": 1, "miss:<list id>": 1}, kept on this device
const OPEN_KEY = "mtgv.huntOpen";
function useOpen() {
  const [open, setOpen] = useState(() => { try { return JSON.parse(localStorage.getItem(OPEN_KEY) || "{}") || {}; } catch (e) { return {}; } });
  const set = (keys, on) => setOpen(o => {
    const n = Object.assign({}, o);
    for (const k of [].concat(keys)) { if (on) n[k] = 1; else delete n[k]; }
    try { localStorage.setItem(OPEN_KEY, JSON.stringify(n)); } catch (e) { /* (storage off: for this visit) */ }
    return n;
  });
  return [open, set];
}
// a group that folds open and shut: its name, then how many and what they cost
function Group({k, title, sub, open, onToggle, children}) {
  return html`<details class="hunt-group" open=${!!open} onToggle=${e => { if (e.currentTarget.open !== !!open) onToggle(k, e.currentTarget.open); }}>
    <summary><span class="hunt-group-title">${title}</span><span class="hint">${sub}</span><${Icon} name="chevron"/></summary>
    ${open ? children : null}</details>`;
}
// a section's count, worth, and "Open all" / "Close all"
function SectionHead({title, n, word, total, keys, open, setOpen}) {
  const all = keys.length > 0 && keys.every(k => open[k]);
  return html`<section class="section-h hunt-head"><h2>${title}</h2>${n ? html`<span class="hint">${plural(n, word)}, about ${moneyBig(total)}${keys.length > 1
    ? html`<button class="link hunt-all" type="button" onClick=${() => setOpen(keys, !all)}>${all ? "Close all" : "Open all"}</button>` : null}</span>` : null}</section>`;
}

// ---------- your price: a want's market price down to what you'd pay ----------
// {market, target} when it's there, else null
export const dealOf = (w, p) => {
  const pr = p && priceOf(p);
  return w.target != null && pr && pr.m != null && pr.m <= w.target ? {market: pr.m, target: w.target, low: pr.low} : null;
};
// the wants at your price (for the Hunt tab's count too): [{w, p, deal}], the biggest saving first
export function useDeals() {
  const store = useDb();
  const priced = store.wants.filter(w => w.target != null);
  const prods = useProducts(priced.map(w => w.pid));
  return priced.map(w => { const p = prods.get(w.pid); return {w, p, deal: dealOf(w, p)}; }).filter(x => x.deal)
    .sort((a, b) => (b.deal.target - b.deal.market) - (a.deal.target - a.deal.market));
}
function Deals() {
  const deals = useDeals();
  if (!deals.length) return null;
  return html`<section class="section-h hunt-head"><h2>At your price</h2><span class="hint">${plural(deals.length, "want")}</span></section>
    <div class="rows deals">${deals.map(({w, p, deal}) => html`<div class="row" key=${w.id}>
      <a href=${"#/card/" + w.pid} style="width:44px;display:block"><${Sleeve} p=${p}/></a>
      <a href=${"#/card/" + w.pid} style="text-decoration:none;min-width:0"><div class="row-title">${cleanName(p.name)}</div>
        <div class="row-sub">Market <b class="gain">${money(deal.market)}</b> · your price ${money(deal.target)}${deal.low != null ? " · lowest listing " + money(deal.low) : ""}</div></a>
      <span class="row-end"><a class="btn" href=${tcgplayerUrl(p)} target="_blank" rel="noopener">Buy</a></span></div>`)}</div>`;
}
// what you'd pay for a want: a price, or a share of the market price; or none
function TargetSheet({w, p, onClose}) {
  const pr = p && priceOf(p);
  const [v, setV] = useState(w.target != null ? String(w.target) : "");
  const save = t => { toast(t == null ? "Your price taken off" : "Your price: " + money(t), put("wants", Object.assign({}, w, {target: t}))); onClose(); };
  return html`<div class="scrim" onClick=${onClose}></div>
    <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="targetTitle">
      <div class="grabber"></div>
      <div class="sheet-head"><h2 id="targetTitle">Your price</h2><button class="icon-btn" type="button" onClick=${onClose} aria-label="Close"><${Icon} name="close"/></button></div>
      <p class="hint" style="margin-top:0">${p ? cleanName(p.name) + (p.number ? " · " + p.number : "") : ""}. Market ${money(pr && pr.m)}${pr && pr.low != null ? ", lowest listing " + money(pr.low) : ""}.
        When the market price is down to your price, it's at the top of the hunt.</p>
      <label class="field"><span>You'd pay</span><input class="input" type="number" min="0" step="0.01" inputmode="decimal" placeholder="$" value=${v} onInput=${e => setV(e.target.value)} style="max-width:12rem" autofocus/></label>
      ${pr && pr.m != null ? html`<div class="seg" style="margin:-4px 0 14px">${[90, 80, 70].map(n => html`<button type="button" class="chip" onClick=${() => setV(String(round2(pr.m * n / 100)))}>${n}% · ${money(pr.m * n / 100)}</button>`)}</div>` : null}
      <div class="btn-row"><button class="btn btn-ink" type="button" disabled=${!(+v > 0)} onClick=${() => save(round2(+v))}>Save</button>
        ${w.target != null ? html`<button class="btn btn-quiet" type="button" onClick=${() => save(null)}>No price</button>` : null}</div>
    </div>`;
}

// how an asking price compares: under 85% of the market price is good, up to 105% fair, more is high
export function verdict(ask, market, low) {
  if (!(ask > 0)) return null;
  if (market == null) return {k: "none", t: "TCGplayer has no market price to compare with" + (low != null ? "; its lowest listing is " + money(low) : "") + "."};
  const r = ask / market, pct = Math.round(Math.abs(1 - r) * 100);
  const k = r <= .85 ? "good" : r <= 1.05 ? "fair" : "high";
  const t = (k === "good" ? "Good deal: " : k === "fair" ? "Fair: " : "High: ") + (pct === 0 ? "right at" : pct + "% " + (r < 1 ? "under" : "over")) + " the market price of " + money(market) + "." +
    (low != null && ask < low ? " That's less than any TCGplayer listing." : "");
  return {k, t};
}

export function HuntScreen() {
  const store = useDb();
  const [checking, setChecking] = useState(null);
  const [text, setText] = useState("");
  const [res, setRes] = useState([]);
  useEffect(() => { const t = text.trim(); if (!t) { setRes([]); return; } let live = true; const k = setTimeout(() => search(t, {limit: 24}).then(r => live && setRes(r.items)), 120); return () => { live = false; clearTimeout(k); }; }, [text]);
  const [open, setOpen] = useOpen();
  const wants = store.wants, ids = wants.map(w => w.pid), key = ids.join(",");
  const [ready, setReady] = useState(null);
  useEffect(() => { let live = true; products(ids).then(() => live && setReady(key), () => {}); return () => { live = false; }; }, [key]);
  const found = wants.map(w => ({w, p: productNow(w.pid)})).filter(x => x.p);
  // (wanted printings that aren't in the card list any more: only once it's been asked)
  const lost = ready === key ? wants.filter(w => !productNow(w.pid)) : [];
  return html`<header class="top"><h1>The hunt</h1></header>
    <section class="section-h" style="margin-top:4px"><h2>Is this a good price?</h2></section>
    <div class="search" style="margin:0 0 12px"><${Icon} name="search"/><input class="input" type="search" placeholder="Card name or code at the show" value=${text} onInput=${e => setText(e.target.value)} aria-label="Card to price-check"/></div>
    ${res.length ? html`<div class="rows" style="margin-bottom:8px">${res.map(p => html`<button type="button" class="row" key=${p.id} onClick=${() => { setChecking(p); }}>
      <span style="width:40px"><${Sleeve} p=${p}/></span><span><div class="row-title">${cleanName(p.name)}</div><div class="row-sub">${p.number || p.setCode} · ${shortRarity(p.rarity)}</div></span>
      <span class="row-end num">${money(priceOf(p)?.m)}</span></button>`)}</div>` : null}
    <${Deals}/>
    <${WantSection} kind="card" title="Cards you want" word="card" items=${found.filter(x => !isSealed(x.p))} lost=${lost} open=${open} setOpen=${setOpen}
      empty="Add cards from their page with “Want it”."/>
    <${WantSection} kind="sealed" title="Sealed product you want" word="product" items=${found.filter(x => isSealed(x.p))} open=${open} setOpen=${setOpen}
      empty="Add boxes, packs and tins from their page with “Want it”."/>
    <${MissingFromSets} open=${open} setOpen=${setOpen}/>
    ${checking ? html`<${DealSheet} p=${checking} onClose=${() => setChecking(null)}/>` : null}`;
}

// your want list, cards or sealed product: each set a group, the newest set first
function WantSection({kind, title, word, items, lost, open, setOpen, empty}) {
  const groups = bySet(items), keys = groups.map(g => "want-" + kind + ":" + g.name);
  lost = lost || [];
  return html`<${SectionHead} title=${title} n=${items.length} word=${word} total=${worth(items)} keys=${keys} open=${open} setOpen=${setOpen}/>
    ${groups.map((g, i) => html`<${Group} key=${keys[i]} k=${keys[i]} open=${open[keys[i]]} onToggle=${setOpen} title=${g.name || "Other"} sub=${plural(g.items.length, word) + " · " + moneyBig(worth(g.items))}>
      <div class="rows">${g.items.map(x => html`<${WantRow} key=${x.w.id} w=${x.w} p=${x.p}/>`)}</div></${Group}>`)}
    ${lost.length ? html`<div class="rows" style="margin-top:8px">${lost.map(w => html`<${WantRow} key=${w.id} w=${w} p=${null}/>`)}</div>` : null}
    ${!items.length && !lost.length ? html`<p class="hint">${empty}</p>` : null}`;
}
function WantRow({w, p}) {
  const pr = p && priceOf(p);
  const [pricing, setPricing] = useState(false);
  const sub = !p ? "Not in TCGplayer's card list any more" : isSealed(p) ? (pr && pr.low != null ? "Lowest listing " + money(pr.low) : "") : [p.number, labelOf(p)].filter(Boolean).join(" · ");
  const deal = dealOf(w, p);
  return html`<div class="row">
    <a href=${"#/card/" + w.pid} style="width:44px;display:block"><${Sleeve} p=${p}/></a>
    <span style="min-width:0"><a href=${"#/card/" + w.pid} style="text-decoration:none"><div class="row-title">${p ? cleanName(p.name) : "A printing you wanted"}</div><div class="row-sub">${sub}</div></a>
      ${p ? html`<button class="link want-price" type="button" onClick=${() => setPricing(true)}>${w.target != null ? html`Your price ${money(w.target)}${deal ? html` <b class="gain">· at it now</b>` : null}` : "Set your price"}</button>` : null}</span>
    ${pricing ? html`<${TargetSheet} w=${w} p=${p} onClose=${() => setPricing(false)}/>` : null}
    <span class="row-end"><div class="num">${money(pr && pr.m)}</div>${p ? html`<a class="hint" href=${tcgplayerUrl(p)} target="_blank" rel="noopener">Buy</a>` : null}
      <button class="hint" type="button" style="border:0;background:none;padding:4px 0 0 10px;text-decoration:underline" onClick=${() => toast("Taken off your want list", remove("wants", w.id))}>Remove</button></span></div>`;
}

// everything your master sets still need: each master set a group, its cards cheapest first
function MissingFromSets({open, setOpen}) {
  const store = useDb();
  const lists = store.lists;
  const keys = lists.map(l => "miss:" + l.id), all = keys.length > 0 && keys.every(k => open[k]);
  return lists.length ? html`<section class="section-h hunt-head"><h2>Missing from your master sets</h2>${keys.length > 1
      ? html`<span class="hint"><button class="link hunt-all" type="button" onClick=${() => setOpen(keys, !all)}>${all ? "Close all" : "Open all"}</button></span>` : null}</section>
    ${lists.map((l, i) => html`<${MissingOne} key=${l.id} list=${l} k=${keys[i]} open=${open[keys[i]]} setOpen=${setOpen}/>`)}` : null;
}
function MissingOne({list, k, open, setOpen}) {
  const store = useDb();
  const cards = useChecklist(list);
  // (a foil pocket wants a foil copy: sets.js ownKey)
  const owned = useMemo(() => ownedKeys(store.items), [store.items]);
  if (!cards) return null;
  const need = cards.filter(p => !owned.has(ownKey(p))).map(p => ({p, pr: priceOf(p, p.foil ? "Foil" : p.foilTwin ? "Normal" : undefined)})).sort((a, b) => (a.pr?.m ?? 1e9) - (b.pr?.m ?? 1e9));
  if (!need.length) return null;
  return html`<${Group} k=${k} open=${open} onToggle=${setOpen} title=${list.name} sub=${plural(need.length, "card") + " · about " + moneyBig(worth(need))}>
    <div class="rows">${need.map(({p, pr}) => html`<div class="row" key=${(p.foil ? "f" : "") + p.id}>
      <a href=${"#/card/" + p.id} style="width:40px;display:block"><${Sleeve} p=${p}/></a>
      <a href=${"#/card/" + p.id} style="text-decoration:none;min-width:0"><div class="row-title">${cleanName(p.name)}</div><div class="row-sub">${[p.number, labelOf(p), p.foil ? "Foil" : ""].filter(Boolean).join(" · ")}</div></a>
      <span class="row-end"><div class="num">${money(pr && pr.m)}</div><a class="hint" href=${tcgplayerUrl(p)} target="_blank" rel="noopener">Buy</a></span></div>`)}</div></${Group}>`;
}

// at a show: their price against TCGplayer's, for the edition and condition in front of you; bought it? straight in
function DealSheet({p, onClose}) {
  const eds = editionsOf(p);
  const [ed, setEd] = useState(eds[0] || "");
  const [cond, setCond] = useState("NM");
  const [ask, setAsk] = useState("");
  const pr = priceOf(p, ed), f = condFactor(cond);
  const v = verdict(+ask, pr ? round2(pr.m * f) : null, pr && pr.low != null ? round2(pr.low * f) : null);
  const bought = () => {
    const undo = put("items", {id: uid(), pid: p.id, ed, cond, qty: 1, paid: +ask > 0 ? round2(+ask) : null, place: "", stock: false, note: "", added: new Date().toISOString()});
    const w = db.wants.find(x => x.pid === p.id);
    const undo2 = w ? remove("wants", w.id) : null;
    toast("Added " + cleanName(p.name) + (+ask > 0 ? " at " + money(+ask) : ""), () => { undo(); if (undo2) undo2(); });
    onClose();
  };
  return html`<div class="scrim" onClick=${onClose}></div>
    <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="dealTitle">
      <div class="grabber"></div>
      <div class="sheet-head"><h2 id="dealTitle">${cleanName(p.name)}</h2><button class="icon-btn" type="button" onClick=${onClose} aria-label="Close"><${Icon} name="close"/></button></div>
      <div style="display:grid;grid-template-columns:88px minmax(0,1fr);gap:16px;align-items:center;margin-bottom:16px">
        <${Sleeve} p=${p} eager/><div><div class="num">${p.number}</div><div class="hint">${p.rarity}</div>
        <div class="num" style="font:800 1.7rem/1 var(--cond);margin-top:8px">${money(pr ? pr.m * f : null)}</div><div class="hint">Market for ${cond === "NM" ? "near mint" : "this condition"}</div></div></div>
      ${eds.length > 1 ? html`<div class="field"><span>Finish</span><div class="seg">${eds.map(e => html`<button type="button" class="chip" aria-pressed=${ed === e} onClick=${() => setEd(e)}>${e}</button>`)}</div></div>` : null}
      <div class="field"><span>Condition</span><div class="seg">${CONDITIONS.map(([k, l]) => html`<button type="button" class="chip" title=${l} aria-pressed=${cond === k} onClick=${() => setCond(k)}>${k}</button>`)}</div></div>
      <label class="field"><span>Their price</span><input class="input" type="number" min="0" step="0.01" inputmode="decimal" placeholder="$" value=${ask} onInput=${e => setAsk(e.target.value)} autofocus/></label>
      ${v ? html`<p class=${"verdict verdict-" + v.k} role="status">${v.t}</p>` : null}
      <button class="btn btn-ink btn-block" type="button" onClick=${bought}>I bought it${+ask > 0 ? " for " + money(+ask) : ""}</button>
    </div>`;
}
