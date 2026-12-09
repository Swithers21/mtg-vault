// A master set's binder the way it is in real life: pages of 4, 9, 12 or 16 pockets, the pockets in your own order,
// and pack art or an empty spot wherever you keep one. Kept on the checklist (and synced with it):
//   per     pockets on a page (9 unless chosen)
//   layout  the pockets in order: a card's product id, "copy:<product id>:<k>" an extra copy of it (decoration: a
//           second field center, say), "pack:<product id>:<k>" a pack's art, "hold:<k>" a stand-in for a pack's art
//           (a pack with no photo, or none to be had), "center:<product id>:<k>" a field center card (any set's: to
//           decorate with), "gap:<k>" an empty spot
//   fit     how a pack art is cut to fill its pocket, if cut its own way: {"pack:...": {z, x, y}}
//   packFit how every other pack art is cut (one cut for them all, set from any of them: {z, x, y})
//   packSame false: changing a pack art's cut changes just that one (otherwise, every pack art's)
//   labels  what a stand-in for a pack's art says: {"hold:...": "Chaos Origins"}
//   view    "flip": shown like a binder, two pages at a time (otherwise the pages go down the screen)
//   look    its colours when flipping: {binder, page, sleeve} (the cards you have shown in sleeves of that colour)
import {html, useState, useEffect, useRef, Icon, Sleeve, cleanName, labelOf, codeIn, toast, uid, photosOf, plural} from "../ui.js";
import {put} from "../store.js";
import {sets as allSets, setMarket, search} from "../data.js";

export const PAGE_SIZES = [4, 9, 12, 16];
// (a binder's page: 2 x 2, 3 x 3, 4 across by 3 down, 4 x 4)
const COLS = {4: 2, 9: 3, 12: 4, 16: 4};
// (how wide a page needs to be before two fit side by side, like an open binder)
const PAGE_MIN = {4: 240, 9: 300, 12: 420, 16: 420};
export const perOf = list => PAGE_SIZES.includes(list && list.per) ? list.per : 9;
export const colsOf = per => COLS[per] || 3;
export const pageMinOf = per => PAGE_MIN[per] || 300;

const isPack = k => typeof k === "string" && k.startsWith("pack:");
const isGap = k => typeof k === "string" && k.startsWith("gap:");
const isHold = k => typeof k === "string" && k.startsWith("hold:");
const isCenter = k => typeof k === "string" && k.startsWith("center:");
const isCopy = k => typeof k === "string" && k.startsWith("copy:");
const isFoil = k => typeof k === "string" && k.startsWith("foil:");
// a card's pocket's key: its product id, or "foil:<product id>" for its foil (a master set with foils counted apart)
export const cardKey = p => p.foil ? "foil:" + p.id : p.id;

// the binder's pockets in order: [{key, card} | {key, card, copy: true} | {key, pack: product id} | {key, hold: true} |
// {key, center: product id} | {key, gap: true}]. An
// extra copy shows while its card does (a field center's, unless field centers are turned off). A card the layout doesn't
// place (new to the set, or turned back on) goes after the card before it in the set's order (the set's first card:
// before the first card, so pack art at the front stays at the front).
export function arrange(cards, layout) {
  if (!cards) return [];
  if (!layout || !layout.length) return cards.map(p => ({key: cardKey(p), card: p}));
  const byId = new Map(cards.map(p => [cardKey(p), p]));
  const out = [], placed = new Set();
  for (const k of layout) {
    if (typeof k === "number" || isFoil(k)) {
      const p = byId.get(k);
      if (p && !placed.has(k)) { out.push({key: k, card: p}); placed.add(k); }
    } else if (isCopy(k)) {
      const p = byId.get(+k.split(":")[1]);
      if (p) out.push({key: k, card: p, copy: true});
    } else if (isPack(k)) out.push({key: k, pack: +k.split(":")[1]});
    else if (isHold(k)) out.push({key: k, hold: true});
    else if (isCenter(k)) out.push({key: k, center: +k.split(":")[1]});
    else if (isGap(k)) out.push({key: k, gap: true});
  }
  let before = null;
  for (const p of cards) {
    const k = cardKey(p);
    if (!placed.has(k)) {
      const first = out.findIndex(s => s.card);
      out.splice(before == null ? (first < 0 ? out.length : first) : out.findIndex(s => s.key === before) + 1, 0, {key: k, card: p});
      placed.add(k);
    }
    before = k;
  }
  return out;
}

// a pocket moved to where another one is (the ones between shift along, as they would in the binder)
export function moved(keys, from, to) {
  const out = keys.slice(), i = out.indexOf(from), j = out.indexOf(to);
  if (i < 0 || j < 0 || i === j) return out;
  out.splice(i, 1);
  out.splice(j, 0, from);
  return out;
}

// the order to keep: the pockets shown, with the ones hidden for now (tokens turned off, say, and their extra copies)
// kept where they were
export function keepHidden(keys, old) {
  const shown = new Set(keys), after = new Map(), lead = [];
  let prev = null;
  for (const k of old || []) {
    if (shown.has(k)) { prev = k; continue; }
    if (prev == null) lead.push(k);
    else { if (!after.has(prev)) after.set(prev, []); after.get(prev).push(k); }
  }
  const out = lead.slice();
  for (const k of keys) { out.push(k); if (after.has(k)) out.push(...after.get(k)); }
  return out;
}
export const saveLayout = (list, keys, without, labels, fits) => {
  // (without: a pocket taken out, gone from the order whether shown or not; labels: stand-ins' words to add; fits: pack
  // arts' own cuts to add)
  const layout = keepHidden(keys.filter(k => k !== without), (list.layout || []).filter(k => k !== without)), fit = {}, words = {};
  const cuts = Object.assign({}, list.fit || {}, fits || {});
  for (const k of Object.keys(cuts)) if (layout.includes(k)) fit[k] = cuts[k];                  // (a pack art taken out: its cut too)
  const all = Object.assign({}, list.labels || {}, labels || {});
  for (const k of Object.keys(all)) if (layout.includes(k)) words[k] = all[k];                  // (a stand-in taken out: its words too)
  return put("lists", Object.assign({}, list, {layout, fit, labels: words}));
};
// how a pack art is cut: its own cut, or the binder's one for every pack art
export const fitOf = (list, key) => (list.fit && list.fit[key]) || list.packFit || undefined;
// (each pocket's own short name: the random end of an id, so two added at once never share one)
const tag = () => uid().slice(-8);
export const newPack = id => "pack:" + id + ":" + tag();
export const newGap = () => "gap:" + tag();
export const newHold = () => "hold:" + tag();
export const newCenter = id => "center:" + id + ":" + tag();
export const newCopy = id => "copy:" + id + ":" + tag();

// ---------- copying a pack art (or a stand-in for one, or a field center) to paste again: in this binder or another.
// Kept until something else is copied, or the app is closed. ----------
let clipboard = null;
export const copied = () => clipboard;
// (one cut for every pack art in the binder: a pack art pasted in is cut that way too)
const oneCut = list => list.packSame !== false && !!list.packFit;
// what's copied: {kind: "pack" | "hold" | "center", id, label, fit, what}. A pack art keeps how it's cut, a stand-in its words
export function copy(list, slot) {
  if (!slot || !(slot.pack || slot.hold || slot.center)) return clipboard;
  clipboard = slot.pack ? {kind: "pack", id: slot.pack, fit: fitOf(list, slot.key) || null, what: "pack art"}
    : slot.hold ? {kind: "hold", label: (list.labels || {})[slot.key] || "", what: "stand-in"}
    : {kind: "center", id: slot.center, what: "field center"};
  return clipboard;
}
// a copy pasted in the pocket `at` (what was there shifts along): {keys, key, labels, fits}, for saveLayout
export function pasted(list, keys, at, clip) {
  const key = clip.kind === "pack" ? newPack(clip.id) : clip.kind === "center" ? newCenter(clip.id) : newHold();
  const out = keys.slice(), i = out.indexOf(at);
  out.splice(i < 0 ? out.length : i, 0, key);
  return {keys: out, key, labels: clip.kind === "hold" && clip.label ? {[key]: clip.label} : null,
    fits: clip.kind === "pack" && clip.fit && !oneCut(list) ? {[key]: clip.fit} : null};
}
// which pockets are filled: a card's own pocket by your first copy (wherever its extra copies are), each extra copy by
// one more, in binder order. owned: product id -> how many you have
export function filled(slots, owned) {
  const copies = new Map(), out = new Map();
  // (owned: how many copies fill each kind of pocket, sets.js ownedKeys: any copy, a foil one, a non-foil one)
  const want = p => p.foil ? "f" + p.id : p.foilTwin ? "n" + p.id : p.id;
  for (const s of slots) {
    if (!s.card) continue;
    let need = 1;
    if (s.copy) { const n = (copies.get(s.card.id) || 0) + 1; copies.set(s.card.id, n); need = 1 + n; }
    out.set(s.key, (owned.get(want(s.card)) || 0) >= need);
  }
  return out;
}

// what a pocket holds, in words: "Red-Eyes Black Dragon Exceed (EN036 Ultra)", "the pack art", "the empty spot"
export function pocketName(slot) {
  if (!slot) return "";
  if (slot.gap) return "the empty spot";
  if (slot.pack) return "the pack art";
  if (slot.hold) return "the stand-in for pack art";
  if (slot.center) return slot.p ? "the field center " + centerName(slot.p) : "the field center";
  if (slot.copy) return "an extra copy of " + pocketName({card: slot.card});
  const p = slot.card, code = p.tag === "center" ? "" : codeIn(p);
  return cleanName(p.name) + " (" + [code, labelOf(p)].filter(Boolean).join(" ") + ")";
}

// ---------- pack art cut to fill a pocket, the way a pack is trimmed around a card ----------
const CARD = 63 / 88;        // a card, width over height
const PACK = 0.56;           // a booster pack: TCGplayer's photo shows it the photo's full height, in the middle
const CARD_OF_PACK = 0.84;   // a card is about 84% as wide as a pack
export const FIT_LIMITS = {z: [CARD_OF_PACK, 2.5]};
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
// where a pack's photo (W x H) sits in a pocket, as percentages of the pocket: {width, height, left, top}. fit: z zoom
// (1 a card-sized cut of the pack; less shows more of it), x and y from -1 to 1 (the cut moved left/right, up/down)
export function packCrop(W, H, fit) {
  fit = fit || {};
  const z = clamp(fit.z || 1, 0.5, 3), pw = Math.min(W, PACK * H);
  let cw = CARD_OF_PACK * pw / z, ch = cw / CARD;
  if (cw > W) { cw = W; ch = cw / CARD; }
  if (ch > H) { ch = H; cw = ch * CARD; }
  // (side to side within the pack, when the cut is narrower than it; up and down within the photo)
  const bx = cw <= pw ? (W - pw) / 2 : 0, bw = cw <= pw ? pw : W;
  const cx = bx + (bw - cw) * (1 + clamp(fit.x || 0, -1, 1)) / 2, cy = (H - ch) * (1 + clamp(fit.y || 0, -1, 1)) / 2;
  return {width: W / cw * 100, height: H / ch * 100, left: -cx / cw * 100, top: -cy / ch * 100};
}
export function PackArt({p, fit}) {
  const [dims, setDims] = useState(null);
  const [at, setAt] = useState({id: null, n: 0});
  const list = photosOf(p, "big"), tries = p && at.id === p.id ? at.n : 0, src = list[tries] ? list[tries][0] : null;
  const setTries = () => setAt({id: p.id, n: tries + 1});
  // (your own photo of the pack: already cut to a card's shape, so shown whole)
  const c = list[tries] && list[tries][2] ? {width: 100, height: 100, left: 0, top: 0} : packCrop(dims ? dims[0] : 1, dims ? dims[1] : 1, fit);
  const r = n => Math.round(n * 100) / 100;
  return html`<div class="sleeve pack-art">
    ${src ? html`<img key=${src} src=${src} alt="" loading="lazy" decoding="async" style=${"width:" + r(c.width) + "%;height:" + r(c.height) + "%;left:" + r(c.left) + "%;top:" + r(c.top) + "%"}
      onLoad=${e => setDims([e.target.naturalWidth || 1, e.target.naturalHeight || 1])} onError=${setTries}/>` : null}
    ${p && !src ? html`<span class="stand-in">${cleanName(p.name)}</span>` : null}</div>`;
}
// a stand-in for a pack's art (a pack with no photo, or none to be had): a pack's shape, with its words
export function PackHold({label}) {
  return html`<div class="sleeve pack-hold"><span class="pack-hold-crimp"></span><span class="pack-hold-words"><b>${label || "Pack art"}</b>${label ? html`<small>Pack art</small>` : null}</span><span class="pack-hold-crimp"></span></div>`;
}
// adjusting a pack art's cut to match the real one: zoom, side to side, up and down; for every pack art in the binder
// at once (one cut for them all: the pack art cut its own way goes back to it), or just this one
export function FitSheet({list, slotKey, p, onClose}) {
  const [f, setF] = useState(fitOf(list, slotKey) || {});
  const [same, setSame] = useState(list.packSame !== false);
  const packs = (list.layout || []).filter(isPack);
  const save = (next, all) => {
    if (all) {
      const fit = Object.assign({}, list.fit || {});
      for (const k of packs) delete fit[k];
      delete fit[slotKey];
      put("lists", Object.assign({}, list, {packFit: next, fit, packSame: true}));
    } else put("lists", Object.assign({}, list, {fit: Object.assign({}, list.fit || {}, {[slotKey]: next}), packSame: false}));
  };
  const both = (k, v) => { const next = Object.assign({}, f, {[k]: v}); setF(next); return next; };
  const slider = (k, label, lo, hi, dflt) => html`<label class="field"><span>${label}</span>
    <input type="range" min=${lo} max=${hi} step="0.01" value=${f[k] != null ? f[k] : dflt} aria-label=${label}
      onInput=${e => both(k, +e.target.value)} onChange=${e => save(both(k, +e.target.value), same)}/></label>`;
  return html`<div class="scrim" onClick=${onClose}></div>
    <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="fitTitle">
      <div class="grabber"></div>
      <div class="sheet-head"><h2 id="fitTitle">Fit the pack art</h2><button class="icon-btn" type="button" onClick=${onClose} aria-label="Close"><${Icon} name="close"/></button></div>
      <div class="fit-sheet"><div class="fit-preview"><${PackArt} p=${p} fit=${f}/></div>
        <div>${slider("z", "Zoom", FIT_LIMITS.z[0], FIT_LIMITS.z[1], 1)}${slider("x", "Left and right", -1, 1, 0)}${slider("y", "Up and down", -1, 1, 0)}
          <label class="check"><input type="checkbox" checked=${same} onChange=${e => { setSame(e.target.checked); save(f, e.target.checked); }}/>
            <span>The same cut for every pack art in this binder${packs.length > 1 ? " (all " + packs.length + ")" : ""}</span></label>
          <p class="hint">Starts as a card-sized cut from the middle of the pack. Move it to match how you cut yours.</p>
          <div class="btn-row"><button class="btn btn-quiet" type="button" onClick=${() => { setF({}); save({}, same); }}>Reset</button>
            <button class="btn btn-ink" type="button" onClick=${onClose}>Done</button></div></div></div>
    </div>`;
}

// renaming a stand-in for pack art
export function HoldSheet({list, slotKey, onClose}) {
  const [words, setWords] = useState((list.labels || {})[slotKey] || "");
  const save = () => { put("lists", Object.assign({}, list, {labels: Object.assign({}, list.labels || {}, {[slotKey]: words.trim().replace(/\s+/g, " ")})})); onClose(); };
  return html`<div class="scrim" onClick=${onClose}></div>
    <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="holdTitle">
      <div class="grabber"></div>
      <div class="sheet-head"><h2 id="holdTitle">The stand-in's name</h2><button class="icon-btn" type="button" onClick=${onClose} aria-label="Close"><${Icon} name="close"/></button></div>
      <div class="hold-add"><div class="hold-preview"><${PackHold} label=${words.trim()}/></div>
        <div><label class="field"><span>Name on it</span><input class="input" value=${words} maxlength="60" onInput=${e => setWords(e.target.value)} aria-label="Name on the stand-in"
          onKeyDown=${e => { if (e.key === "Enter") save(); }}/></label>
          <div class="btn-row"><button class="btn btn-ink" type="button" onClick=${save}>Save</button></div></div></div>
    </div>`;
}

// ---------- the binder's settings: pockets on a page, arranging, the set's own order again ----------
export function BinderSheet({list, onClose, onArrange}) {
  const per = perOf(list);
  const setPer = n => put("lists", Object.assign({}, list, {per: n}));
  const setView = v => put("lists", Object.assign({}, list, {view: v}));
  const look = lookOf(list), setLook = (k, v) => put("lists", Object.assign({}, list, {look: Object.assign({}, list.look || {}, {[k]: v})}));
  const swatches = (k, label, choices, chosen) => html`<div class="field"><span>${label}: ${chosen ? chosen[1] : "As the app"}</span>
    <div class="swatches" role="group" aria-label=${label}>${choices.map(([id, name, c]) => html`<button type="button" class=${"swatch" + (c ? "" : " swatch-none")} key=${id}
      style=${c ? "--c:" + c : ""} aria-pressed=${!!chosen && chosen[0] === id} aria-label=${name} title=${name} onClick=${() => setLook(k, id)}></button>`)}</div></div>`;
  const reset = () => {
    const o = Object.assign({}, list);
    delete o.layout;
    toast("Back in the set's order", put("lists", o));
    onClose();
  };
  return html`<div class="scrim" onClick=${onClose}></div>
    <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="binderTitle">
      <div class="grabber"></div>
      <div class="sheet-head"><h2 id="binderTitle">Binder</h2><button class="icon-btn" type="button" onClick=${onClose} aria-label="Close"><${Icon} name="close"/></button></div>
      <div class="field"><span>Pockets on a page</span>
        <div class="seg" role="group" aria-label="Pockets on a page">${PAGE_SIZES.map(n => html`<button type="button" class="chip" aria-pressed=${per === n} onClick=${() => setPer(n)}>${n}</button>`)}</div></div>
      <div class="field"><span>Show the pages</span>
        <div class="seg" role="group" aria-label="Show the pages">
          <button type="button" class="chip" aria-pressed=${list.view !== "flip"} onClick=${() => setView("scroll")}>Down the screen</button>
          <button type="button" class="chip" aria-pressed=${list.view === "flip"} onClick=${() => setView("flip")}>Flip like a binder</button></div></div>
      ${list.view === "flip" ? html`${swatches("binder", "Binder", BINDER_COLOURS, look.binder)}${swatches("page", "Pages", PAGE_COLOURS, look.page)}${swatches("sleeve", "Sleeves", SLEEVE_COLOURS, look.sleeve)}` : null}
      <button class="btn btn-ink" type="button" onClick=${onArrange}><${Icon} name="binder"/>Arrange the pockets</button>
      <a class="btn" href=${"#/print/" + list.id} onClick=${onClose}><${Icon} name="print"/>Print placeholders</a>
      <p class="hint">Put the cards in your binder's order, and add pack art, extra copies of a card or an empty spot anywhere. Drag a card where it goes (on a phone, hold it first), or tap it and then its pocket. Tap a pack art and Copy to paste it in more pockets. Print placeholders: card-sized stand-ins for the pockets, each card's photo with its rarity and number, in this order.</p>
      ${(list.skip || []).length ? html`<button class="btn btn-quiet" type="button" onClick=${() => { toast("Put back " + plural(list.skip.length, "card"), put("lists", Object.assign({}, list, {skip: []}))); onClose(); }}>Put back ${plural(list.skip.length, "left-out card")}</button>` : null}
      ${list.layout ? html`<button class="btn btn-quiet" type="button" onClick=${reset}>Back to the set's order</button>
        <p class="hint">Every card in number order again, without the pack art and empty spots.</p>` : null}
    </div>`;
}

// ---------- picking a pack's art: the set's packs (and sleeved packs, whose art can differ), or any pack ----------
export function PackPicker({list, onPick, onHold, onClose}) {
  const [own, setOwn] = useState(null);
  const [words, setWords] = useState(list.kind === "set" ? list.name : "");
  const [text, setText] = useState("");
  const [found, setFound] = useState([]);
  useEffect(() => {
    let live = true;
    (async () => {
      let packs = [];
      if (list.kind === "set") {
        const s = (await allSets()).find(x => x.id === list.setId);
        if (s) {
          const m = await setMarket(s.i);
          packs = m.sealed.filter(p => p.sealedKind === "pack" || p.sealedKind === "sleeved");
          if (!packs.length) packs = m.sealed;
        }
      }
      if (live) setOwn(packs);
    })();
    return () => { live = false; };
  }, [list.setId]);
  useEffect(() => {
    const t = text.trim();
    if (!t) { setFound([]); return; }
    let live = true;
    const k = setTimeout(() => search(t, {limit: 60}).then(r => live && setFound(r.items.filter(p => p.kind === "sealed" && /\bpack\b|booster/i.test(p.name)).slice(0, 18))), 150);
    return () => { live = false; clearTimeout(k); };
  }, [text]);
  const tiles = ps => html`<div class="pockets pack-pick">${ps.map(p => html`<button type="button" class="pocket" key=${p.id} onClick=${() => onPick(p)}>
    <${Sleeve} p=${p}/><div class="pocket-tag"><span>${cleanName(p.name)}</span></div></button>`)}</div>`;
  return html`<div class="scrim" onClick=${onClose}></div>
    <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="packTitle">
      <div class="grabber"></div>
      <div class="sheet-head"><h2 id="packTitle">Add pack art</h2><button class="icon-btn" type="button" onClick=${onClose} aria-label="Close"><${Icon} name="close"/></button></div>
      ${own === null ? html`<p class="hint">Finding the set's packs…</p>` : own.length ? tiles(own) : null}
      <div class="search" style="margin:16px 0 14px"><${Icon} name="search"/><input class="input" type="search" placeholder="Another set's pack" value=${text} onInput=${e => setText(e.target.value)} aria-label="Find a pack"/></div>
      ${found.length ? tiles(found) : text.trim() ? html`<p class="hint">No packs match “${text.trim()}”.</p>` : null}
      <div class="hold-add">
        <div class="hold-preview"><${PackHold} label=${words.trim()}/></div>
        <div><h3>No photo of the pack?</h3><p class="hint">Hold its pocket with a stand-in, with the pack's name on it.</p>
          <label class="field"><span>Name on it</span><input class="input" value=${words} maxlength="60" onInput=${e => setWords(e.target.value)} aria-label="Name on the stand-in"/></label>
          <button class="btn" type="button" onClick=${() => onHold(words.trim().replace(/\s+/g, " "))}>Add a stand-in</button></div>
      </div>
    </div>`;
}

// ---------- picking a field center card to decorate with: this set's first, then any set's (newest first) ----------
const CENTER_WORDS = /^Field Center (?:Token|Card)\s*:?\s*/i, CENTER = /^field center\b/i, SET_AFTER = /\s*\(([^()]+)\)\s*$/;
// "Field Center Token: Magician of Dark Chaos (Chaos Origins)": "Magician of Dark Chaos"; and its set, "Chaos Origins"
export const centerName = p => cleanName(p.name).replace(CENTER_WORDS, "").replace(SET_AFTER, "") || cleanName(p.name);
const centerSet = p => p.goesWith || ((SET_AFTER.exec(cleanName(p.name)) || [])[1]) || "";
export function CenterPicker({list, onPick, onClose}) {
  const [all, setAll] = useState(null);
  const [text, setText] = useState("");
  useEffect(() => {
    let live = true;
    search("field center", {limit: 600}).then(r => {
      if (!live) return;
      const date = p => p.goesWithDate || p.setDate || "";
      setAll(r.items.filter(p => p.tag === "center" || CENTER.test(p.name)).sort((a, b) => date(b).localeCompare(date(a)) || centerName(a).localeCompare(centerName(b))));
    });
    return () => { live = false; };
  }, []);
  const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches = p => words.every(w => (p.name + " " + centerSet(p) + " " + (p.number || "")).toLowerCase().includes(w));
  const mine = all ? all.filter(p => list.kind === "set" && p.goesWith === list.name && matches(p)) : [];
  const others = all ? all.filter(p => !mine.includes(p) && matches(p)) : [];
  const tiles = ps => html`<div class="pockets pack-pick">${ps.map(p => html`<button type="button" class="pocket" key=${p.id} onClick=${() => onPick(p)}>
    <${Sleeve} p=${p}/><div class="pocket-tag"><span>${centerName(p)}${centerSet(p) ? html`<br/><small>${centerSet(p)}</small>` : null}</span></div></button>`)}</div>`;
  return html`<div class="scrim" onClick=${onClose}></div>
    <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="centerTitle">
      <div class="grabber"></div>
      <div class="sheet-head"><h2 id="centerTitle">Add a field center</h2><button class="icon-btn" type="button" onClick=${onClose} aria-label="Close"><${Icon} name="close"/></button></div>
      <div class="search" style="margin:0 0 14px"><${Icon} name="search"/><input class="input" type="search" placeholder="A card on it, or its set" value=${text} onInput=${e => setText(e.target.value)} aria-label="Find a field center"/></div>
      ${all === null ? html`<p class="hint">Finding field center cards…</p>` : null}
      ${mine.length ? html`<h3 class="pick-h">This set's</h3>${tiles(mine)}` : null}
      ${others.length ? html`${mine.length ? html`<h3 class="pick-h">Every other set's</h3>` : null}${tiles(others.slice(0, 120))}` : null}
      ${all && !mine.length && !others.length ? html`<p class="hint">${text.trim() ? "No field center matches “" + text.trim() + "”." : "No field center cards in the card list yet."}</p>` : null}
    </div>`;
}

// ---------- arranging: tap a pocket, then tap the pocket it goes in ----------
export function ArrangeBar({picked, placing, clip, onAddPack, onAddCenter, onAddGap, onAddCopy, onCopy, onPaste, onLeaveOut, onAdjust, onRename, onRemove, onLeave, onCancel, onUndo, onDone}) {
  // (pasting: each pocket tapped gets a copy, until you're done)
  if (placing && placing.paste) return html`<div class="arrange-bar" role="status">
    <span>${placing.n ? "Pasted " + (placing.n === 1 ? "one copy" : placing.n + " copies") + ". Tap another pocket to paste one more."
      : "Copied the " + placing.what + ". Tap a pocket to paste it there."}</span>
    <span class="arrange-actions">${placing.n && onUndo ? html`<button type="button" onClick=${onUndo}>Undo</button>` : null}
      <button type="button" class="arrange-done" onClick=${onCancel}>Done pasting</button></span></div>`;
  if (placing) return html`<div class="arrange-bar" role="status">
    <span>Tap the pocket where the ${placing.what} goes.</span>
    <span class="arrange-actions"><button type="button" onClick=${onCancel}>Cancel</button></span></div>`;
  if (picked) return html`<div class="arrange-bar" role="status">
    <span>Moving ${pocketName(picked)}. Tap the pocket it goes in.</span>
    <span class="arrange-actions">${picked.pack ? html`<button type="button" onClick=${onAdjust}>Adjust</button>` : null}
      ${picked.hold ? html`<button type="button" onClick=${onRename}>Rename</button>` : null}
      ${picked.pack || picked.hold || picked.center ? html`<button type="button" onClick=${onCopy}>Copy</button>` : null}
      ${picked.card ? html`<button type="button" onClick=${onAddCopy}>Add a copy</button>` : null}
      ${picked.card && !picked.copy ? html`<button type="button" onClick=${onLeaveOut}>Leave out</button>` : null}
      ${picked.pack || picked.hold || picked.center || picked.gap || picked.copy ? html`<button type="button" onClick=${onRemove}>Remove</button>` : null}
      <button type="button" onClick=${onLeave}>Leave it here</button></span></div>`;
  return html`<${IdleBar} clip=${clip} onPaste=${onPaste} onAddPack=${onAddPack} onAddCenter=${onAddCenter} onAddGap=${onAddGap} onUndo=${onUndo} onDone=${onDone}/>`;
}
// (what can be added, behind one button: the bar stays small on a phone, clear of the pockets. Something copied: pasted
// from there too)
function IdleBar({clip, onPaste, onAddPack, onAddCenter, onAddGap, onUndo, onDone}) {
  const [adding, setAdding] = useState(false);
  const pick = f => () => { setAdding(false); f(); };
  if (adding) return html`<div class="arrange-bar" role="status">
    <span>Add to the binder:</span>
    <span class="arrange-actions">${clip ? html`<button type="button" onClick=${pick(onPaste)}>Paste ${clip.what}</button>` : null}
      <button type="button" onClick=${pick(onAddPack)}>Pack art</button>
      <button type="button" onClick=${pick(onAddGap)}>Empty spot</button><button type="button" onClick=${() => setAdding(false)}>Cancel</button></span></div>`;
  return html`<div class="arrange-bar" role="status">
    <span>Hold a card and drag it, or tap it then tap where it goes.</span>
    <span class="arrange-actions"><button type="button" aria-label="Add pack art or an empty spot" onClick=${() => setAdding(true)}><${Icon} name="plus"/>Add</button>
      ${onUndo ? html`<button type="button" onClick=${onUndo}>Undo</button>` : null}<button type="button" class="arrange-done" onClick=${onDone}>Done</button></span></div>`;
}

// ---------- dragging a pocket where it goes: hold it a moment on a phone (a quick swipe still scrolls the binder), or
// just drag with a mouse. Done straight on the page, so nothing redraws until it's dropped. ----------
const HOLD = 300, SLOP = 8, EDGE = 90;
let dragging = false;
// (while arranging: a drag doesn't scroll the page, a swipe does)
export function holdScroll() {
  const stop = e => { if (dragging) e.preventDefault(); };
  document.addEventListener("touchmove", stop, {passive: false});
  return () => document.removeEventListener("touchmove", stop);
}
export function dragPocket(e, onDrop) {
  if (e.button > 0 || e.isPrimary === false || dragging) return;
  const el = e.currentTarget, from = el.dataset.key, mouse = e.pointerType === "mouse", id = e.pointerId;
  const x0 = e.clientX, y0 = e.clientY;
  let x = x0, y = y0, live = false, ghost = null, over = null, frame = 0, w = 0, h = 0;
  const timer = mouse ? 0 : setTimeout(begin, HOLD);
  function begin() {
    const sleeve = el.querySelector(".sleeve");
    if (!sleeve) return finish();
    live = dragging = true;
    const r = sleeve.getBoundingClientRect();
    w = r.width; h = r.height;
    ghost = sleeve.cloneNode(true);
    ghost.classList.add("drag-ghost");
    ghost.style.width = w + "px";
    ghost.style.height = h + "px";
    document.body.appendChild(ghost);
    el.classList.add("dragging");
    follow();
    frame = requestAnimationFrame(edges);
  }
  function follow() {
    ghost.style.transform = "translate(" + Math.round(x - w / 2) + "px," + Math.round(y - h * 0.6) + "px) rotate(-3deg)";
    const hit = document.elementFromPoint(x, y);
    const p = hit && hit.closest ? hit.closest(".binder .pocket[data-key]") : null;
    const next = p && p !== el ? p : null;
    if (next !== over) {
      if (over) over.classList.remove("drop-here");
      over = next;
      if (over) over.classList.add("drop-here");
    }
  }
  // (held near the top or bottom of the screen, the binder scrolls along)
  function edges() {
    const head = document.querySelector("header.top"), bar = document.querySelector(".arrange-bar");
    const top = head ? head.getBoundingClientRect().bottom : 0, bottom = bar ? bar.getBoundingClientRect().top : innerHeight;
    const v = y < top + EDGE ? -Math.min(22, (top + EDGE - y) / 3) : y > bottom - EDGE ? Math.min(22, (y - bottom + EDGE) / 3) : 0;
    if (v) { scrollBy(0, v); follow(); }
    frame = requestAnimationFrame(edges);
  }
  function move(ev) {
    if (ev.pointerId !== id) return;
    x = ev.clientX; y = ev.clientY;
    if (!live) {
      if (Math.abs(x - x0) + Math.abs(y - y0) > SLOP) { if (mouse) begin(); else finish(); }
      return;
    }
    follow();
  }
  function up(ev) {
    if (ev.pointerId !== id) return;
    const was = live, to = live && over ? over.dataset.key : null;
    finish();
    if (!was) return;
    // (the tap that ends a drag isn't also a tap on the pocket)
    const eat = c => { c.stopPropagation(); c.preventDefault(); };
    addEventListener("click", eat, true);
    setTimeout(() => removeEventListener("click", eat, true), 0);
    if (to != null && to !== from) onDrop(from, to);
  }
  function finish() {
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    removeEventListener("pointermove", move);
    removeEventListener("pointerup", up);
    removeEventListener("pointercancel", finish);
    if (ghost) ghost.remove();
    el.classList.remove("dragging");
    if (over) over.classList.remove("drop-here");
    live = dragging = false;
  }
  addEventListener("pointermove", move, {passive: false});
  addEventListener("pointerup", up);
  addEventListener("pointercancel", finish);
}

// ---------- colours when flipping like a binder: the binder, its pages, the sleeves the cards you have are in ----------
export const BINDER_COLOURS = [["black", "Black", "#17191E"], ["navy", "Navy", "#1D2944"], ["blue", "Blue", "#1F4E8C"], ["red", "Red", "#7C1E26"],
  ["green", "Green", "#1E5B3A"], ["purple", "Purple", "#4A2A6A"], ["pink", "Pink", "#C25B83"], ["grey", "Grey", "#5A606B"], ["white", "White", "#E8EAEE"]];
export const PAGE_COLOURS = [["white", "White", "#FAFAFB"], ["black", "Black", "#141518"]];
export const SLEEVE_COLOURS = [["none", "No sleeves", null], ["clear", "Clear", "#F2F4F7"], ["black", "Black", "#111317"], ["white", "White", "#F3F3F1"],
  ["red", "Red", "#B3202A"], ["blue", "Blue", "#1F5FBF"], ["green", "Green", "#1E7B45"], ["purple", "Purple", "#5B2D91"], ["pink", "Pink", "#E36CA3"],
  ["yellow", "Yellow", "#E9C21C"], ["orange", "Orange", "#E57A1E"], ["silver", "Silver", "#BFC4CC"], ["gold", "Gold", "#C8A23A"]];
// a checklist's colours: {binder, page, sleeve}, each [id, name, colour] (pages: as the app's own colours unless chosen)
export function lookOf(list) {
  const l = (list && list.look) || {}, find = (all, id) => all.find(x => x[0] === id);
  return {binder: find(BINDER_COLOURS, l.binder) || BINDER_COLOURS[0], page: find(PAGE_COLOURS, l.page) || null,
    sleeve: find(SLEEVE_COLOURS, l.sleeve) || SLEEVE_COLOURS[0]};
}

// ---------- flipping through like a real binder: the inside cover and page 1, then two pages at a time, to the back
// cover. Arrows, a swipe, or the arrow keys turn the page. ----------
const FLIP_MS = 520;
// a binder's spreads for n pages: [[left, right]], each a page (from 0) or "cover", an inside cover
export function spreadsOf(n) {
  const out = [["cover", n ? 0 : "cover"]];
  for (let i = 1; i < n; i += 2) out.push([i, i + 1 < n ? i + 1 : "cover"]);
  return out;
}
export function spreadName([l, r]) {
  if (l === "cover" && r === "cover") return "An empty binder";
  if (l === "cover") return "Inside cover and page " + (r + 1);
  if (r === "cover") return "Page " + (l + 1) + " and the back cover";
  return "Pages " + (l + 1) + " and " + (r + 1);
}
const eatNextClick = () => {
  const eat = c => { c.stopPropagation(); c.preventDefault(); };
  addEventListener("click", eat, true);
  setTimeout(() => removeEventListener("click", eat, true), 0);
};
export function FlipBinder({pages, per, cols, pocket, look}) {
  const spreads = spreadsOf(pages.length);
  const [at, setAt] = useState(0);
  const [turn, setTurn] = useState(null);          // a page turning: {dir: 1 forward, -1 back; go: under way}
  const s = Math.min(at, spreads.length - 1), swipe = useRef(null), flipRef = useRef(null);
  // (the spread's shape: two pages of card-shaped pockets, so it fits the screen the way a binder would)
  const rows = Math.ceil(per / cols), pw = cols * 63 + (cols - 1) * 5 + 14, ph = rows * 88 + (rows - 1) * 5 + 14;
  const flip = dir => {
    const to = s + dir;
    if (turn || to < 0 || to >= spreads.length) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) setAt(to);
    else setTurn({dir, go: false});
  };
  flipRef.current = flip;
  useEffect(() => {
    if (!turn) return;
    if (!turn.go) {
      let r = requestAnimationFrame(() => { r = requestAnimationFrame(() => setTurn({dir: turn.dir, go: true})); });
      return () => cancelAnimationFrame(r);
    }
    const t = setTimeout(() => { setAt(s + turn.dir); setTurn(null); }, FLIP_MS);
    return () => clearTimeout(t);
  }, [turn]);
  useEffect(() => {
    const key = e => {
      if (e.target.closest && e.target.closest("input,textarea,select,.sheet") || document.querySelector(".zoom")) return;
      if (e.key === "ArrowRight") flipRef.current(1);
      else if (e.key === "ArrowLeft") flipRef.current(-1);
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, []);
  const down = e => { swipe.current = {x: e.clientX, y: e.clientY, id: e.pointerId}; };
  const up = e => {
    const w = swipe.current;
    swipe.current = null;
    if (!w || w.id !== e.pointerId) return;
    const dx = e.clientX - w.x, dy = e.clientY - w.y;
    if (Math.abs(dx) > 45 && Math.abs(dx) > 1.5 * Math.abs(dy)) { eatNextClick(); flip(dx < 0 ? 1 : -1); }
  };
  const side = (pg, where) => {
    if (pg === "cover") return html`<div class=${"fside cover-in " + where}></div>`;
    const slots = pages[pg] || [], fill = [];
    for (let i = slots.length; i < per; i++) fill.push(html`<div class="pocket pocket-gap filler" key=${"f" + i}><div class="sleeve"></div></div>`);
    return html`<div class=${"fside fpage " + where}><div class="pockets">${slots.map(pocket)}${fill}</div><span class="fpage-n">${pg + 1}</span></div>`;
  };
  let L = spreads[s][0], R = spreads[s][1], leaf = null;
  if (turn && turn.dir > 0) { R = spreads[s + 1][1]; leaf = ["fwd", side(spreads[s][1], "right"), side(spreads[s + 1][0], "left")]; }
  if (turn && turn.dir < 0) { L = spreads[s - 1][0]; leaf = ["back", side(spreads[s][0], "left"), side(spreads[s - 1][1], "right")]; }
  // (a page's margin and the gaps between pockets, as parts of the spread's width: cqw)
  const u = n => (n / (2 * pw) * 100).toFixed(3) + "cqw";
  const lk = look || lookOf(null), sleeve = lk.sleeve[2];
  const cls = "flip" + (lk.page ? " paged" + (lk.page[0] === "black" ? " page-dark" : "") : "") + (sleeve ? " sleeved" + (lk.sleeve[0] === "clear" ? " sleeve-clear" : "") : "");
  const style = "--cols:" + cols + ";--ratio:" + (2 * pw / ph).toFixed(3) + ";--fpad:" + u(7) + ";--fgap:" + u(5) + ";--cover:" + lk.binder[2]
    + (lk.page ? ";--page-bg:" + lk.page[2] : "") + (sleeve ? ";--sleeve-c:" + sleeve : "");
  return html`<div class=${cls} style=${style}>
    <div class="spread" onPointerDown=${down} onPointerUp=${up} onPointerCancel=${() => { swipe.current = null; }} onDragStart=${e => e.preventDefault()}>
      ${side(L, "left")}${side(R, "right")}
      ${leaf ? html`<div class=${"leaf " + leaf[0] + (turn.go ? " go" : "")}><div class="face">${leaf[1]}</div><div class="face rear">${leaf[2]}</div></div>` : null}
      <div class="rings" aria-hidden="true"><i></i><i></i><i></i></div>
    </div>
    <div class="flip-nav">
      <button class="icon-btn" type="button" aria-label="Turn back a page" disabled=${s === 0 || !!turn} onClick=${() => flip(-1)}><${Icon} name="back"/></button>
      <span class="flip-at" aria-live="polite">${spreadName(spreads[s])}</span>
      <button class="icon-btn flip-next" type="button" aria-label="Turn the page" disabled=${s >= spreads.length - 1 || !!turn} onClick=${() => flip(1)}><${Icon} name="back"/></button>
    </div></div>`;
}

// ---------- a card up close: tap one in the binder. Tap the picture to zoom in on that spot (drag to look around, tap
// again to zoom out); arrows, a swipe or the arrow keys go to the next pocket. items: [{key, p, pack, fit, have}] ----------
const ZOOM = 2.6;
export function ZoomCard({items, at, onAt, onClose}) {
  const it = items[at];
  // the spot zoomed in on: {x, y} in percent of the picture (kept with the card it's on: the next card starts whole)
  const [zoomed, setZoomed] = useState(null);
  const zoom = zoomed && zoomed.at === at ? zoomed : null, setZoom = z => setZoomed(z ? Object.assign({at}, z) : null);
  const g = useRef(null), pic = useRef(null), keys = useRef(null);
  const go = d => { const n = at + d; if (n >= 0 && n < items.length) onAt(n); };
  keys.current = e => { if (e.key === "Escape") onClose(); else if (e.key === "ArrowRight") go(1); else if (e.key === "ArrowLeft") go(-1); };
  useEffect(() => {
    const k = e => keys.current(e);
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, []);
  if (!it) return null;
  const down = e => { g.current = {x: e.clientX, y: e.clientY, id: e.pointerId, z: zoom, moved: false}; };
  const move = e => {
    const s = g.current;
    if (!s || s.id !== e.pointerId || !s.z) return;
    const r = pic.current.getBoundingClientRect(), dx = e.clientX - s.x, dy = e.clientY - s.y;
    if (Math.abs(dx) + Math.abs(dy) > 4) s.moved = true;
    // (dragging the zoomed picture: the spot looked at moves the other way, staying on the picture)
    const c = v => Math.max(0, Math.min(100, v));
    setZoom({x: c(s.z.x - dx / (ZOOM - 1) / r.width * 100), y: c(s.z.y - dy / (ZOOM - 1) / r.height * 100)});
  };
  const up = e => {
    const s = g.current;
    g.current = null;
    if (!s || s.id !== e.pointerId) return;
    const dx = e.clientX - s.x, dy = e.clientY - s.y;
    if (!s.z && Math.abs(dx) > 50 && Math.abs(dx) > 1.5 * Math.abs(dy)) { go(dx < 0 ? 1 : -1); return; }
    if (s.moved || Math.abs(dx) + Math.abs(dy) > 8) return;
    if (s.z) { setZoom(null); return; }
    const r = pic.current.getBoundingClientRect();
    setZoom({x: (e.clientX - r.left) / r.width * 100, y: (e.clientY - r.top) / r.height * 100});
  };
  const p = it.p, name = p ? cleanName(p.name) : "";
  const code = !p || it.pack ? "" : [p.tag === "center" ? "" : p.number, labelOf(p)].filter(Boolean).join(" ");
  return html`<div class="zoom" role="dialog" aria-modal="true" aria-label=${name || "Pack art"}>
    <button class="icon-btn zoom-close" type="button" aria-label="Close" onClick=${onClose}><${Icon} name="close"/></button>
    <div class="zoom-stage" onPointerDown=${down} onPointerMove=${move} onPointerUp=${up} onPointerCancel=${() => { g.current = null; }} onDragStart=${e => e.preventDefault()}>
      <div class=${"zoom-pic" + (zoom ? " zoomed" : "")} ref=${pic} style=${zoom ? "transform-origin:" + zoom.x.toFixed(1) + "% " + zoom.y.toFixed(1) + "%;transform:scale(" + ZOOM + ")" : ""}>
        ${it.pack ? html`<${PackArt} p=${p} fit=${it.fit}/>` : html`<${Sleeve} p=${p} size="big" eager=${true}/>`}</div></div>
    <div class="zoom-caption">
      <button class="icon-btn" type="button" aria-label="Previous pocket" disabled=${at === 0} onClick=${() => go(-1)}><${Icon} name="back"/></button>
      <div class="zoom-text"><b>${it.pack ? "Pack art" : name}</b>
        <span>${it.pack ? name : code + (it.have ? "" : ", still to get")}</span></div>
      <button class="icon-btn flip-next" type="button" aria-label="Next pocket" disabled=${at >= items.length - 1} onClick=${() => go(1)}><${Icon} name="back"/></button>
    </div>
    ${p ? html`<a class="btn btn-quiet zoom-details" href=${"#/card/" + p.id}>${it.pack ? "Pack details" : "Card details"}</a>` : null}
  </div>`;
}
