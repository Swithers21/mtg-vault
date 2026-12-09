// Master sets: a set's every card in every printing (borderless, showcase, extended art...), its tokens, and, if you
// like, each card's foil too and the sets that belong with it (its Commander decks, Promo Pack, Art Series), laid out
// as binder pages of nine pockets; and checklists of your own (every serialized card, say). What's missing is faded,
// with its price.
import {html, useState, useEffect, useMemo, Icon, Sleeve, money, moneyBig, plural, cleanName, labelOf, codeIn, toast, uid, fmtDate} from "../ui.js";
import {db, useDb, put, remove, setSetting} from "../store.js";
import {sets as allSets, setCards, products, named, search, priceOf, useDataInfo, useProducts, ruleCards} from "../data.js";
import {TEMPLATES, hasRules, rulesSummary, RulesEditor, RulesPreview, RulesSheet} from "./rules.js";
import {back, go} from "../nav.js";
import {arrange, moved, saveLayout, copy, copied, pasted, newPack, newGap, newCopy, newHold, newCenter, centerName, CenterPicker, fitOf, filled, perOf, colsOf, pageMinOf, pocketName, BinderSheet, PackPicker, ArrangeBar, PackArt, PackHold, FitSheet, HoldSheet, dragPocket, holdScroll, FlipBinder, ZoomCard, lookOf} from "./binder.js";

// Which of your copies fill a pocket: any copy of the printing; with foils counted apart, a card's foil pocket wants a
// foil copy (p.foil) and its other pocket a non-foil one (p.foilTwin). ownedKeys: how many copies fill each kind of pocket.
export const ownKey = p => p.foil ? "f" + p.id : p.foilTwin ? "n" + p.id : p.id;
export function ownedKeys(items) {
  const m = new Map(), add = (k, q) => m.set(k, (m.get(k) || 0) + q);
  for (const x of items) if (!x.stock && x.qty > 0) { add(x.pid, x.qty); add((/foil|etched/i.test(x.ed || "") ? "f" : "n") + x.pid, x.qty); }
  return m;
}
const has = (owned, p) => (owned.get(ownKey(p)) || 0) > 0;
export const cheapest = p => { const pr = priceOf(p, p.foil ? "Foil" : p.foilTwin ? "Normal" : undefined); return pr ? (pr.low != null && pr.low < pr.m ? pr.low : pr.m) : null; };
// each card's foil after it, where it's printed in foil as well as not (a foil-only printing is one pocket, its foil)
const finishes = p => {
  const pr = p.prices || {}, fin = p.fin || "";
  return {foil: !!(pr.Foil || pr.Etched) || fin.includes("f") || fin.includes("e"), normal: !!pr.Normal || fin.includes("n") || (!fin && !pr.Foil && !pr.Etched)};
};
export function withFoils(cards) {
  const out = [];
  for (const p of cards) {
    const f = finishes(p);
    if (p.tag !== "token" && f.foil && f.normal) out.push(Object.assign({}, p, {foilTwin: true}), Object.assign({}, p, {foil: true}));
    else if (f.foil && !f.normal) out.push(Object.assign({}, p, {foil: true}));
    else out.push(p);
  }
  return out;
}
// a set's extras in a word: "Commander: Duskmourn: House of Horror" -> "Commander decks"; "Edge of Eternities: Stellar
// Sights" -> "Stellar Sights"
export function extraLabel(name, main) {
  const n = String(name || "");
  const m = /^(Commander|Promo Pack|Art Series|Archenemy|Jumpstart|Planechase)\s*:/i.exec(n);
  if (m) return /^commander/i.test(m[1]) ? "Commander decks" : m[1];
  const base = String(main || "").replace(/^Universes Beyond:\s*/i, "");
  const rest = n.replace(/^Universes Beyond:\s*/i, "");
  return rest.toLowerCase().startsWith(base.toLowerCase()) ? rest.slice(base.length).replace(/^[\s:\-]+/, "") || n : n;
}

// a checklist's printings: [products] (a master set's also says what else the set has: .extras {tokens, sets})
export async function checklistOf(list) {
  let out = [], extras = null;
  if (list.kind === "set") {
    const s = (await allSets()).find(x => x.id === list.setId);
    const more = s ? (list.extras || []).filter(id => s.extras.includes(id)) : [];
    const all = s ? (await setCards(s.i, more)).filter(p => p.kind !== "sealed") : [];
    extras = {tokens: all.filter(p => p.tag === "token").length, sets: s ? s.extras : [], foils: all.some(p => finishes(p).foil)};
    // (tokens, unless they're turned off)
    out = all.filter(p => p.tag === "token" ? !!list.tokens : true);
    if (list.extra && list.extra.length) {
      const seen = new Set(all.map(p => p.id));
      out = out.concat((await products(list.extra)).filter(p => p && !seen.has(p.id) && seen.add(p.id)));
    }
  } else {
    // (what the rules find, oldest set first; then cards added one at a time, by name)
    const ruled = hasRules(list.rules) ? (await ruleCards(list.rules)).items : [];
    const every = list.every && list.every.length ? await named(list.every) : [];
    const one = list.pids && list.pids.length ? (await products(list.pids)).filter(Boolean) : [];
    const seen = new Set(ruled.map(p => p.id));
    out = ruled.concat(every.concat(one).filter(p => !seen.has(p.id) && seen.add(p.id))
      .sort((a, b) => cleanName(a.name).localeCompare(cleanName(b.name)) || a.set - b.set || String(a.number).localeCompare(String(b.number))));
  }
  const skip = new Set(list.skip || []);
  out = out.filter(p => !skip.has(p.id));
  if (list.foils) out = withFoils(out);
  if (extras) out.extras = extras;
  return out;
}
export function useChecklist(list) {
  const [cards, setCards_] = useState(null);
  const info = useDataInfo();
  const key = list ? JSON.stringify([list.setId, list.tokens, list.foils, list.extras, list.extra, list.skip, list.pids, list.every, list.rules]) : "";
  useEffect(() => {
    if (!list || !info.ready) return;
    let live = true;
    checklistOf(list).then(out => { if (live) setCards_(out); });
    return () => { live = false; };
  }, [key, info.ready]);
  return cards;
}
export function progressOf(cards, owned) {
  let have = 0, toGo = 0;
  for (const p of cards) { if (has(owned, p)) have++; else toGo += cheapest(p) || 0; }
  return {have, total: cards.length, toGo};
}

// ---------- new sets: the ones TCGplayer has added since you last looked (shared between your devices) ----------
// setsSeen: {upTo: the newest set's number when you first looked, seen: [newer ones you've looked at since]}
// (new English sets: TCGplayer numbers its sets in the order it adds them. The Japanese sets' numbers aren't in that
// order, so they're left out of it)
const english = s => !s.lang || s.lang === "English";
export const newSets = (all, seen) => !seen ? [] : all.filter(s => english(s) && s.id > seen.upTo && !(seen.seen || []).includes(s.id))
  .sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")) || b.id - a.id);
export function useNewSets() {
  const store = useDb();
  const info = useDataInfo();
  const [all, setAll] = useState([]);
  useEffect(() => { allSets().then(setAll); }, [info.ready]);
  // (the first time: every set there is counts as seen)
  useEffect(() => { if (all.length && !store.settings.setsSeen) setSetting("setsSeen", {upTo: Math.max(...all.filter(english).map(s => s.id)), seen: []}); }, [all.length]);
  return newSets(all, store.settings.setsSeen);
}
const seeSets = (ids, all) => {
  const was = db.settings.setsSeen || {upTo: 0, seen: []};
  setSetting("setsSeen", all ? {upTo: Math.max(was.upTo, ...ids), seen: []} : Object.assign({}, was, {seen: [...new Set((was.seen || []).concat(ids))]}));
};
// a master set of a set (or the one you have already)
export function startMasterSet(s) {
  const have = db.lists.find(l => l.kind === "set" && l.setId === s.id);
  if (have) { go("set/" + have.id); return; }
  const id = uid();
  put("lists", {id, kind: "set", setId: s.id, code: s.code, name: s.name, tokens: true, foils: false, extras: [], extra: [], skip: [], added: new Date().toISOString()});
  go("set/" + id);
}
function NewSets() {
  const fresh = useNewSets();
  if (!fresh.length) return null;
  const today = new Date().toISOString().slice(0, 10);
  return html`<section class="new-sets" aria-label="New sets">
    <div class="section-h" style="margin-top:0"><h2>${fresh.length === 1 ? "A new set" : "New sets"}</h2>${fresh.length > 1
      ? html`<button class="link" type="button" onClick=${() => seeSets(fresh.map(s => s.id), true)}>Dismiss all</button>` : null}</div>
    <div class="rows">${fresh.slice(0, 6).map(s => html`<div class="row new-set" key=${s.id}>
      <span class="code">${s.code || "New"}</span>
      <span><div class="row-title">${s.name}</div><div class="row-sub">${[s.date ? (s.date.slice(0, 10) > today ? "Comes out " : "Out ") + fmtDate(s.date) : "", s.cards ? plural(s.cards, "printing") + " so far" : "No cards listed yet"].filter(Boolean).join(" · ")}</div>
        <div class="btn-row" style="margin:8px 0 0"><button class="btn btn-ink" type="button" onClick=${() => { seeSets([s.id]); startMasterSet(s); }}><${Icon} name="binder"/>Start its master set</button>
          <a class="btn btn-quiet" href=${"#/market/" + s.id} onClick=${() => seeSets([s.id])}>Its market</a>
          <button class="btn btn-quiet" type="button" onClick=${() => seeSets([s.id])}>Dismiss</button></div></span></div>`)}</div></section>`;
}

export function SetsScreen() {
  const store = useDb();
  const lists = store.lists.slice().sort((a, b) => String(b.added).localeCompare(String(a.added)));
  return html`<header class="top"><h1>Master sets</h1><a class="icon-btn" href="#/new-set/set" aria-label="Start a master set"><${Icon} name="plus"/></a></header>
    <${NewSets}/>
    ${lists.length ? html`<div class="rows">${lists.map(l => html`<${ListRow} key=${l.id} list=${l}/>`)}</div>
      <div class="btn-row"><a class="btn" href="#/new-set/set"><${Icon} name="binder"/>Start a master set</a><a class="btn btn-quiet" href="#/new-set/custom"><${Icon} name="list"/>Make a checklist</a></div>`
    : html`<div class="empty"><h2>Your master sets</h2><p>Pick a set and MTG Vault lays out every card in every printing as binder pages (foils too, if you like), with what you still need and what it costs. Or make a checklist of your own, like every serialized card.</p>
      <div class="btn-row" style="justify-content:center"><a class="btn btn-ink" href="#/new-set/set"><${Icon} name="binder"/>Start a master set</a><a class="btn" href="#/new-set/custom"><${Icon} name="list"/>Make a checklist</a></div></div>`}`;
}
function ListRow({list}) {
  const store = useDb();
  const cards = useChecklist(list);
  const owned = useMemo(() => ownedKeys(store.items), [store.items]);
  const pr = cards ? progressOf(cards, owned) : null;
  const done = pr && pr.total && pr.have === pr.total;
  return html`<a class="row" href=${"#/set/" + list.id} style="grid-template-columns:auto minmax(0,1fr)">
    <span class="code">${list.kind === "set" ? list.code || "Set" : html`<${Icon} name="list"/>`}</span>
    <span style="display:grid;gap:6px"><span style="display:flex;justify-content:space-between;gap:10px"><span class="row-title">${list.name}</span>
      <span class="num">${pr ? pr.have + " of " + pr.total : ""}</span></span>
      <div class=${"bar" + (done ? " done" : "")}><i style=${"width:" + (pr && pr.total ? 100 * pr.have / pr.total : 0) + "%"}></i></div>
      <span class="row-sub">${!pr ? "…" : done ? "Finished" : plural(pr.total - pr.have, "card") + " to go, about " + moneyBig(pr.toGo)}</span></span></a>`;
}

export function SetScreen({id}) {
  const store = useDb();
  const list = store.lists.find(l => l.id === id);
  const cards = useChecklist(list);
  const owned = useMemo(() => ownedKeys(store.items), [store.items]);
  const [show, setShow] = useState("all");
  const [adding, setAdding] = useState(false);
  const [sheet, setSheet] = useState(null);          // "binder", "pack" (adding pack art), "fit" (cutting it to fit), "hold" (a stand-in's name)
  const [arranging, setArranging] = useState(false);
  const [picked, setPicked] = useState(null);        // the pocket being moved (its key)
  const [placing, setPlacing] = useState(null);      // a new empty spot or pack art waiting for its pocket: {key, what, label};
                                                     // or a copy being pasted, in each pocket tapped: {paste, what, n}
  const [clip, setClip] = useState(copied);          // what's copied to paste (from this binder or another)
  const [zoomAt, setZoomAt] = useState(null);        // flipping: the card up close (its place among the pockets)
  const [undo, setUndo] = useState(null);
  const layout = list && list.layout;
  const slots = useMemo(() => arrange(cards, layout), [cards, layout]);
  const prods = useProducts(slots.filter(s => s.pack || s.center).map(s => s.pack || s.center));
  // (how many of each you have: a card's extra copies need one each)
  const counts = owned;
  const full = useMemo(() => filled(slots, counts), [slots, counts]);
  useEffect(() => arranging ? holdScroll() : undefined, [arranging]);
  if (!list) return html`<header class="top"><button class="icon-btn back" type="button" onClick=${() => back("sets")} aria-label="Back"><${Icon} name="back"/></button><h1>Master set</h1></header><p class="hint">This checklist was removed.</p>`;
  const pr = cards ? progressOf(cards, owned) : null;
  const ex = cards && cards.extras, also = ex ? alsoIn(ex, list) : "";
  // (still need, have: just the cards, filling the pages in order)
  const shown = show === "all" ? slots : slots.filter(x => x.card && !x.copy && (show === "need" ? !has(owned, x.card) : has(owned, x.card)));
  const per = perOf(list), cols = colsOf(per), pages = [];
  for (let i = 0; i < shown.length; i += per) pages.push(shown.slice(i, i + per));
  const stop = () => { toast("Stopped tracking " + list.name, remove("lists", list.id)); go("sets"); };
  // arranging: drag a pocket where it goes, or tap it, then the pocket it goes in
  const keys = slots.map(x => x.key), keyOf = new Map(keys.map(k => [String(k), k]));
  const commit = (next, labels, fits) => { const u = saveLayout(list, next, undefined, labels, fits); setUndo(() => u); };
  const drop = (a, b) => { if (keyOf.has(a) && keyOf.has(b)) commit(moved(keys, keyOf.get(a), keyOf.get(b))); setPicked(null); };
  const tap = slot => {
    // (a new empty spot or pack art goes in the pocket tapped; what was there shifts along)
    if (placing && placing.paste) { const c = pasted(list, keys, slot.key, placing.paste); commit(c.keys, c.labels, c.fits); setPlacing(Object.assign({}, placing, {n: placing.n + 1})); return; }
    if (placing) { const next = keys.slice(); next.splice(next.indexOf(slot.key), 0, placing.key); commit(next, placing.label != null ? {[placing.key]: placing.label} : null); setPlacing(null); return; }
    if (picked == null) { setPicked(slot.key); return; }
    if (picked !== slot.key) commit(moved(keys, picked, slot.key));
    setPicked(null);
  };
  const place = (key, what, label) => { setPicked(null); setSheet(null); setPlacing({key, what, label}); };
  // copying a pack art (a stand-in, a field center), then pasting it in each pocket tapped
  const paste = c => { if (!c) return; setPicked(null); setPlacing({paste: c, what: c.what, n: 0}); };
  const copyPicked = () => { const c = copy(list, slots.find(x => x.key === picked)); setClip(c); paste(c); };
  // an extra copy: next to the one picked, then picked itself, to go where it's tapped
  const addCopy = () => {
    const slot = slots.find(x => x.key === picked);
    if (!slot || !slot.card) return;
    const k = newCopy(slot.card.id), next = keys.slice();
    next.splice(next.indexOf(picked) + 1, 0, k);
    commit(next);
    setPicked(k);
  };
  const withProduct = slot => slot && slot.center ? Object.assign({}, slot, {p: prods.get(slot.center) || null}) : slot;
  const endArranging = () => { setArranging(false); setPicked(null); setPlacing(null); setUndo(null); };
  const flipView = list.view === "flip" && !arranging;   // (arranging: the pages down the screen, to drag between)
  // (flipping: a tap on a card shows it up close, then the next pocket and the next)
  const zoomable = flipView ? shown.filter(x => x.card || x.pack || (x.center && prods.get(x.center))) : [];
  const pocket = (slot, bare) => {
    // (a field center to decorate with: its card, had if you've a copy; not one of the set's to collect)
    const own = slot;
    if (slot.center) slot = Object.assign({}, slot, {p: prods.get(slot.center) || null});
    const have = slot.card ? full.get(slot.key) : slot.center ? (counts.get(slot.center) || 0) > 0 : false, on = picked === slot.key;
    const cls = "pocket" + ((slot.card || slot.center) && !have ? " missing" : "") + (slot.center ? " pocket-center" : "") + (slot.pack ? " pocket-pack" : "") + (slot.hold ? " pocket-hold" : "") + (slot.gap ? " pocket-gap" : "") + (on ? " picked" : "");
    const p = slot.card;
    const inner = slot.gap ? html`<div class="sleeve"></div><div class="pocket-tag"><span>Empty spot</span></div>`
      : slot.pack ? html`<${PackArt} p=${prods.get(slot.pack) || null} fit=${fitOf(list, slot.key)}/><div class="pocket-tag"><span>Pack art</span></div>`
      : slot.hold ? html`<${PackHold} label=${(list.labels || {})[slot.key]}/><div class="pocket-tag"><span>Pack art (stand-in)</span></div>`
      : slot.center ? html`<${Sleeve} p=${slot.p}/><div class="pocket-tag"><span>Field center${slot.p ? html`<br/><small>${centerName(slot.p)}</small>` : null}</span>${have || !slot.p ? null : html`<b class="num">${money(cheapest(slot.p))}</b>`}</div>`
      : html`<${Sleeve} p=${p}/><div class="pocket-tag"><span>${list.kind === "set" && !p.linked ? codeIn(p) : p.number || ""} ${p.foil ? "Foil" : labelOf(p)}${slot.copy ? " (extra)" : ""}</span>${have ? null : html`<b class="num">${money(cheapest(p))}</b>`}</div>`;
    if (arranging) return html`<button type="button" class=${cls} key=${slot.key} data-key=${String(slot.key)} aria-pressed=${on} aria-label=${pocketName(slot)}
      onPointerDown=${placing ? null : e => dragPocket(e, drop)} onClick=${() => tap(slot)}>${inner}</button>`;
    if (slot.gap || slot.hold) return html`<div class=${cls} key=${slot.key}>${inner}</div>`;
    if (bare) return html`<button type="button" class=${cls} key=${slot.key} title=${pocketName(slot)} aria-label=${"Up close: " + pocketName(slot)} onClick=${() => setZoomAt(zoomable.indexOf(own))}>${inner}</button>`;
    return html`<a class=${cls} key=${slot.key} href=${"#/card/" + (slot.pack || slot.center || p.id)} title=${bare ? pocketName(slot) : null}>${inner}</a>`;
  };
  return html`<header class="top"><button class="icon-btn back" type="button" onClick=${() => back("sets")} aria-label="Back"><${Icon} name="back"/></button><h1>${list.name}</h1>
      <button class="icon-btn" type="button" aria-label="Binder layout" onClick=${() => setSheet("binder")}><${Icon} name="binder"/></button>
      <button class="icon-btn" type="button" aria-label="Add cards to this checklist" onClick=${() => setAdding(true)}><${Icon} name="plus"/></button></header>
    ${pr && flipView ? html`<p class="flip-progress"><b>${pr.have} of ${pr.total}</b> ${pr.have === pr.total && pr.total ? "Finished." : plural(pr.total - pr.have, "card") + " to go"}</p>`
    : pr ? html`<section class="worth" style="grid-template-columns:minmax(0,1fr)">
      <div class="worth-value">${pr.have}<span style="font-size:.45em;font-weight:700;color:var(--ink-3)"> of ${pr.total}</span></div>
      <div class=${"bar" + (pr.total && pr.have === pr.total ? " done" : "")} style="height:10px;margin:6px 0 4px"><i style=${"width:" + (pr.total ? 100 * pr.have / pr.total : 0) + "%"}></i></div>
      <div class="worth-sub">${pr.have === pr.total && pr.total ? "Finished. Every card is in." : plural(pr.total - pr.have, "card") + " to go, about " + moneyBig(pr.toGo) + " at today's prices"}</div></section>` : html`<p class="hint">Laying out the binder…</p>`}
    <div class="seg" role="group" aria-label="Show" style="margin:0 0 18px">
      ${[["all", "Every card"], ["need", "Still need"], ["have", "Have"]].map(([k, l]) => html`<button type="button" class="chip" aria-pressed=${show === k} onClick=${() => { setShow(k); if (k !== "all") endArranging(); }}>${l}</button>`)}
      ${ex && ex.foils ? html`<button type="button" class="chip" aria-pressed=${!!list.foils} onClick=${() => put("lists", Object.assign({}, list, {foils: !list.foils}))}>Foils too</button>` : null}
      ${ex && ex.tokens ? html`<button type="button" class="chip" aria-pressed=${!!list.tokens} onClick=${() => put("lists", Object.assign({}, list, {tokens: !list.tokens}))}>Tokens</button>` : null}
      ${ex && ex.sets && ex.sets.length ? html`<${ExtraChips} list=${list} ids=${ex.sets}/>` : null}
    </div>
    ${also ? html`<p class="hint" style="margin:-8px 0 18px">${also}</p>` : null}
    ${list.kind === "custom" ? html`<p class="hint rules-line">${hasRules(list.rules) ? rulesSummary(list.rules) : "Add cards with +, or build it from card numbers, names and rarities."}
      <button type="button" class="link" onClick=${() => setSheet("rules")}>${hasRules(list.rules) ? "Change" : "Build it from rules"}</button></p>` : null}
    ${flipView ? html`<${FlipBinder} key=${list.id + ":" + per} pages=${pages} per=${per} cols=${cols} pocket=${x => pocket(x, true)} look=${lookOf(list)}/>`
    : html`<div class=${"binder" + (arranging ? " arranging" : "") + (placing ? " placing" : "")} style=${"--cols:" + cols + ";--page-min:" + pageMinOf(per) + "px"}>${pages.map((pg, n) => html`<section class="page" key=${n} aria-label=${"Page " + (n + 1)}>
      <div class="page-n">Page ${n + 1}</div>
      <div class=${"pockets" + (cols >= 4 ? " dense" : "")}>${pg.map(x => pocket(x))}</div>
    </section>`)}</div>`}
    ${cards && !shown.length ? html`<p class="hint">${show === "need" ? "Nothing missing." : "None yet."}</p>` : null}
    <div class="btn-row" style="margin-top:28px"><button class="btn btn-quiet" type="button" onClick=${stop}><${Icon} name="trash"/>Stop tracking</button></div>
    ${adding ? html`<${PickCards} list=${list} onClose=${() => setAdding(false)}/>` : null}
    ${zoomAt != null && zoomable[zoomAt] ? html`<${ZoomCard} at=${zoomAt} onAt=${setZoomAt} onClose=${() => setZoomAt(null)}
      items=${zoomable.map(x => ({key: x.key, p: x.card || prods.get(x.pack || x.center) || null, pack: !!x.pack, fit: fitOf(list, x.key),
        have: x.card ? full.get(x.key) : x.center ? (counts.get(x.center) || 0) > 0 : true}))}/>` : null}
    ${sheet === "binder" ? html`<${BinderSheet} list=${list} onClose=${() => setSheet(null)} onArrange=${() => { setShow("all"); setArranging(true); setSheet(null); }}/>` : null}
    ${sheet === "rules" ? html`<${RulesSheet} list=${list} onClose=${() => setSheet(null)}/>` : null}
    ${sheet === "pack" ? html`<${PackPicker} list=${list} onPick=${p => place(newPack(p.id), "pack art")} onHold=${label => place(newHold(), "stand-in", label)} onClose=${() => setSheet(null)}/>` : null}
    ${sheet === "center" ? html`<${CenterPicker} list=${list} onPick=${p => place(newCenter(p.id), "field center")} onClose=${() => setSheet(null)}/>` : null}
    ${sheet === "hold" && picked != null && String(picked).startsWith("hold:") ? html`<${HoldSheet} list=${list} slotKey=${picked} onClose=${() => { setSheet(null); setPicked(null); }}/>` : null}
    ${sheet === "fit" && picked != null && String(picked).startsWith("pack:") ? html`<${FitSheet} list=${list} slotKey=${picked} p=${prods.get(+String(picked).split(":")[1]) || null}
      onClose=${() => { setSheet(null); setPicked(null); }}/>` : null}
    ${arranging && !sheet ? html`<${ArrangeBar} picked=${picked == null ? null : withProduct(slots.find(x => x.key === picked))} placing=${placing} clip=${clip} onCancel=${() => setPlacing(null)}
      onCopy=${copyPicked} onPaste=${() => paste(clip)}
      onAddPack=${() => setSheet("pack")} onAddCenter=${() => setSheet("center")} onAddGap=${() => place(newGap(), "empty spot")} onAdjust=${() => setSheet("fit")} onRename=${() => setSheet("hold")}
      onRemove=${() => { const u = saveLayout(list, keys, picked); setUndo(() => u); setPicked(null); }} onAddCopy=${addCopy} onLeaveOut=${() => { const slot = slots.find(x => x.key === picked); if (slot && slot.card) toast("Left out " + cleanName(slot.card.name), put("lists", Object.assign({}, list, {skip: (list.skip || []).concat(slot.card.id)}))); setPicked(null); }} onLeave=${() => setPicked(null)}
      onUndo=${undo ? () => { undo(); setUndo(null); setPicked(null); if (placing && placing.paste) setPlacing(Object.assign({}, placing, {n: Math.max(0, placing.n - 1)})); } : null} onDone=${endArranging}/>` : null}`;
}

// the sets that belong with this one, each to take in or leave out: "Commander decks", "Promo Pack", "Art Series"
function ExtraChips({list, ids}) {
  const [all, setAll] = useState([]);
  useEffect(() => { allSets().then(setAll); }, []);
  const main = all.find(s => s.id === list.setId);
  const on = new Set(list.extras || []);
  return ids.map(id => { const s = all.find(x => x.id === id); return s ? html`<button type="button" class="chip" key=${id} aria-pressed=${on.has(id)} title=${s.name}
    onClick=${() => put("lists", Object.assign({}, list, {extras: on.has(id) ? [...on].filter(x => x !== id) : [...on, id]}))}>${extraLabel(s.name, main && main.name)}</button>` : null; });
}
// "Every card in every printing, each in foil too, plus 50 tokens": what's counted besides the cards
function alsoIn(ex, list) {
  const parts = [ex.tokens && list.tokens ? plural(ex.tokens, "token") : "", list.extras && list.extras.length ? plural(list.extras.length, "set that goes", "sets that go") + " with it" : ""].filter(Boolean);
  const head = "Every card in every printing" + (list.foils ? ", each in foil too where there's one" : "");
  if (!parts.length) return list.foils ? head + "." : "";
  return head + ", plus " + (parts.length > 1 ? parts.slice(0, -1).join(", ") + " and " + parts[parts.length - 1] : parts[0]) + ".";
}

// Starting one: pick a set (newest first), or name a checklist of your own
export function NewSetScreen({kind}) {
  const q = new URLSearchParams(location.hash.split("?")[1] || "");
  const [all, setAll] = useState([]);
  const [find, setFind] = useState(q.get("code") || "");
  const [lang, setLang] = useState(q.get("lang") || "English");
  const [name, setName] = useState("");
  const [rules, setRules] = useState({});
  const info = useDataInfo();
  useEffect(() => { allSets().then(setAll); }, [info.ready]);
  const head = html`<header class="top"><button class="icon-btn back" type="button" onClick=${() => back("sets")} aria-label="Back"><${Icon} name="back"/></button>
    <h1>${kind === "custom" ? "New checklist" : "Start a master set"}</h1></header>`;
  if (kind === "custom") {
    const make = () => {
      const id = uid(), rec = {id, kind: "custom", name: name.trim() || "My checklist", pids: [], every: [], added: new Date().toISOString()};
      if (hasRules(rules)) rec.rules = rules;
      put("lists", rec);
      go("set/" + id);
    };
    return html`${head}<label class="field"><span>Name it</span><input class="input" value=${name} onInput=${e => setName(e.target.value)} placeholder="Serialized cards" autofocus/></label>
      <div class="field"><span>Start from</span>
        <div class="seg" role="group" aria-label="Start from">${TEMPLATES.map(t => html`<button type="button" class="chip" key=${t.name} onClick=${() => { setName(t.name); setRules(t.rules); }}>${t.name}</button>`)}</div></div>
      <p class="hint" style="margin-bottom:18px">Or build your own from card numbers, names and rarities. It keeps itself up to date as new cards come out.</p>
      <${RulesEditor} rules=${rules} onChange=${setRules}/>
      <${RulesPreview} rules=${rules}/>
      <button class="btn btn-ink" type="button" onClick=${make}>Make the checklist</button>
      <p class="hint">You can add single cards with + afterwards, and change the rules any time.</p>`;
  }
  const t = find.trim().toLowerCase();
  const tracked = new Set(db.lists.filter(l => l.kind === "set").map(l => l.setId));
  // (each language's sets, newest first)
  const shown = all.filter(s => s.cards > 0 && (s.lang || "English") === lang && (!t || s.name.toLowerCase().includes(t) || String(s.code).toLowerCase().startsWith(t)))
    .sort((a, b) => String(b.date || "").localeCompare(String(a.date || ""))).slice(0, 80);
  const start = s => { if (english(s) && db.settings.setsSeen && s.id > db.settings.setsSeen.upTo) seeSets([s.id]); startMasterSet(s); };
  return html`${head}
    <div class="seg" role="group" aria-label="Language" style="margin:0 0 10px">${["English", "Japanese"].map(l => html`<button type="button" class="chip" key=${l} aria-pressed=${lang === l} onClick=${() => setLang(l)}>${l}</button>`)}</div>
    <div class="search" style="margin:4px 0 16px"><${Icon} name="search"/><input class="input" type="search" placeholder="Set name or code, like DSK" value=${find} onInput=${e => setFind(e.target.value)} autofocus aria-label="Find a set"/></div>
    <div class="rows">${shown.map(s => html`<button type="button" class="row" key=${s.id} onClick=${() => start(s)}>
      <span class="code">${s.code || "—"}</span><span><div class="row-title">${s.name}</div><div class="row-sub">${[s.date ? fmtDate(s.date) : "", plural(s.cards, "printing")].filter(Boolean).join(" · ")}</div></span>
      <span class="row-end hint">${tracked.has(s.id) ? "Tracking" : ""}</span></button>`)}</div>
    ${!all.length ? html`<p class="hint">${info.error ? "The set list couldn't load." : "Loading the sets…"}</p>` : null}`;
}

// adding cards to a checklist: a printing, or (checklists of your own) a card in every rarity
function PickCards({list, onClose}) {
  const [text, setText] = useState("");
  const [res, setRes] = useState([]);
  useEffect(() => { const t = text.trim(); if (!t) { setRes([]); return; } let live = true; const k = setTimeout(() => search(t, {limit: 60, cards: true}).then(r => live && setRes(r.items)), 120); return () => { live = false; clearTimeout(k); }; }, [text]);
  const addOne = p => {
    const key = list.kind === "set" ? "extra" : "pids";
    if ((list[key] || []).includes(p.id)) { toast("Already on it"); return; }
    toast("Added " + cleanName(p.name) + " (" + p.number + ")", put("lists", Object.assign({}, list, {[key]: (list[key] || []).concat(p.id)})));
  };
  const addEvery = p => toast("Added " + cleanName(p.name) + " in every printing", put("lists", Object.assign({}, list, {every: (list.every || []).concat(p.id)})));
  return html`<div class="scrim" onClick=${onClose}></div>
    <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="pickTitle">
      <div class="grabber"></div>
      <div class="sheet-head"><h2 id="pickTitle">Add to ${list.name}</h2><button class="icon-btn" type="button" onClick=${onClose} aria-label="Close"><${Icon} name="close"/></button></div>
      <p class="hint" style="margin-top:0">${list.kind === "set" ? "Anything else you keep with this set: a prerelease promo, a Secret Lair card. Its tokens are already in, and its Commander decks and other extras are a tap away above the binder." : "Find a card, then add that printing or the card in every printing."}</p>
      <div class="search" style="margin:0 0 14px"><${Icon} name="search"/><input class="input" type="search" placeholder="Card name or code" value=${text} onInput=${e => setText(e.target.value)} autofocus aria-label="Card name or code"/></div>
      <div class="rows">${res.map(p => html`<div class="row" key=${p.id}>
        <span style="width:44px"><${Sleeve} p=${p}/></span>
        <span><div class="row-title">${cleanName(p.name)}</div><div class="row-sub">${[p.number, labelOf(p)].filter(Boolean).join(" · ")}</div></span>
        <span class="row-end" style="display:grid;gap:6px"><button class="btn btn-quiet" style="min-height:36px;padding:0 12px" type="button" onClick=${() => addOne(p)}>Add</button>
          ${list.kind === "custom" ? html`<button class="btn btn-quiet" style="min-height:36px;padding:0 12px" type="button" onClick=${() => addEvery(p)}>Every printing</button>` : null}</span></div>`)}</div>
    </div>`;
}
