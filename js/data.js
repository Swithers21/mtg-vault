// The card data, asked of the background helper (worker.js). Products come back as
// {id, set, setId, setName, setCode, setDate, name, number, rarity, kind: card|sealed|token, tag: token|center (a token,
// a field center card) or none, goesWith (the set a printing filed elsewhere belongs with) and goesWithDate (when that came out), noPhoto (TCGplayer has no
// photo of it: then alt, other products whose photo can stand in, or pkey, the site's copy of the card's picture),
// prices: {edition: {m, low, d1, d7, d30}}}
import {useState, useEffect, cleanName} from "./ui.js";
import {gradedPrice} from "./pricecharting.js";

const worker = new Worker(new URL("./worker.js", import.meta.url), {type: "module"});
let seq = 0;
const waiting = new Map();
worker.onmessage = e => {
  const {id, result, error} = e.data, w = waiting.get(id);
  if (!w) return;
  waiting.delete(id);
  if (error) w.reject(new Error(error)); else w.resolve(result);
};
const ask = (type, args) => new Promise((resolve, reject) => { const id = ++seq; waiting.set(id, {resolve, reject}); worker.postMessage({id, type, args}); });

const cache = new Map();
const keep = list => { for (const p of list) if (p) cache.set(p.id, p); return list; };
export let info = {ready: false, error: null};
let infoVersion = 0;
const subs = new Set();
export const ready = (async () => {
  let known = null;
  try { known = JSON.parse(localStorage.getItem("mtgv.dataVersion") || "null"); } catch (e) { /* (none) */ }
  try {
    const r = await ask("load", {known});
    try { localStorage.setItem("mtgv.dataVersion", JSON.stringify(r.version)); } catch (e) { /* (storage off) */ }
    info = Object.assign({ready: true, error: null}, r);
  } catch (e) {
    info = {ready: false, error: e.message};
  }
  infoVersion++;
  subs.forEach(f => f());
  return info;
})();
export function useDataInfo() {
  const [, force] = useState(0);
  const seen = infoVersion;   // (loaded between drawing and listening: drawn again)
  useEffect(() => { const f = () => force(v => v + 1); subs.add(f); if (infoVersion !== seen) f(); return () => subs.delete(f); }, []);
  return info;
}

export const productNow = id => cache.get(id);
export async function products(ids) {
  const need = [...new Set(ids)].filter(id => !cache.has(id));
  if (need.length) { await ready; if (info.ready) keep(await ask("products", {ids: need})); }
  return ids.map(id => cache.get(id) || null);
}
export async function search(q, opts) { await ready; if (!info.ready) return {sets: [], items: []}; const r = await ask("search", Object.assign({q}, opts)); keep(r.items); return r; }
let setsP = null;
export const sets = () => setsP || (setsP = ready.then(() => info.ready ? ask("sets") : []));
export async function setCards(i) { await ready; return info.ready ? keep(await ask("set", {i})) : []; }
export async function printings(id) { await ready; return info.ready ? keep(await ask("printings", {id})) : []; }
let marketP = null;
export const market = () => marketP || (marketP = ready.then(() => info.ready ? ask("market") : []));
export async function setMarket(i) { await ready; if (!info.ready) return {sealed: [], chase: []}; const r = await ask("setMarket", {i}); keep(r.sealed); keep(r.chase); return r; }
// a printing's dearest edition (what a chase card or a box sells for)
export function topPriceOf(p) {
  if (!p || !p.prices) return null;
  let best = null;
  for (const e in p.prices) if (p.prices[e].m != null && (!best || p.prices[e].m > best.m)) best = Object.assign({ed: e}, p.prices[e]);
  return best;
}
export async function matchRows(rows) { await ready; return info.ready ? ask("match", {rows}) : rows.map(() => null); }
// a checklist built from rules: {items, total (printings matched), cards (different cards)}
export async function ruleCards(rules) { await ready; if (!info.ready) return {items: [], total: 0, cards: 0}; const r = await ask("rules", rules || {}); keep(r.items); return r; }
export async function rarityCounts() { await ready; return info.ready ? ask("rarities", {}) : []; }
// tournament decks of every format, each with how much of it your cards make ([[product id, copies]]); one deck card
// by card (worker.js: decks, deck)
export async function decksFor(owned) { await ready; if (!info.ready) throw new Error(info.error || "no card data yet"); return ask("decks", {owned}); }
export async function deckFor(key, owned) {
  await ready;
  if (!info.ready) throw new Error(info.error || "no card data yet");
  const r = await ask("deck", {key, owned});
  if (r) keep(r.cards.map(c => c.p).filter(Boolean));
  return r;
}
// the tournament decks a card is played in, and how many of it you have (worker.js: decksWith)
export async function decksWith(id, owned) { await ready; if (!info.ready) throw new Error(info.error || "no card data yet"); return ask("decksWith", {id, owned}); }
// every card number there is, once each (worker.js: codes); kept after the first ask
let codesP = null;
export const allCodes = () => codesP || (codesP = ready.then(() => info.ready ? ask("codes", {}) : []).then(l => new Set(l), e => { codesP = null; throw e; }));
export async function named(ids) { await ready; return info.ready ? keep(await ask("named", {ids})) : []; }

// The products for these ids, once they're here: a Map, empty until then
export function useProducts(ids) {
  const key = ids.join(",");
  const [, force] = useState(0);
  // (some not here when drawn: drawn again once they are, even when another screen's look-up brought them first)
  const missing = ids.some(id => !cache.has(id));
  useEffect(() => {
    if (ids.every(id => cache.has(id))) { if (missing) force(v => v + 1); return; }
    let live = true;
    products(ids).then(() => live && force(v => v + 1));
    return () => { live = false; };
  }, [key, missing]);
  return cache;
}

// What a copy is worth: its edition's market price, else the first edition TCGplayer has a price for
const ED_ORDER = ["1st Edition", "Limited", "Unlimited", "Normal"];
export function priceOf(p, ed) {
  if (!p || !p.prices) return null;
  if (ed && p.prices[ed] && p.prices[ed].m != null) return Object.assign({ed}, p.prices[ed]);
  for (const e of ED_ORDER.concat(Object.keys(p.prices))) if (p.prices[e] && p.prices[e].m != null) return Object.assign({ed: e}, p.prices[e]);
  return null;
}
// where a printing's price is from, for a line under it: TCGplayer's market price (of an edition), or the Japanese
// shop's or Korean marketplace's, made dollars
export const priceFrom = (p, pr) => !pr ? (p && p.lang && p.lang !== "English" ? "No price yet" : "No TCGplayer price yet")
  : p.lang === "Japanese" ? "BIGWEB's price (Japan), in dollars" : p.lang === "Korean" ? "Bunjang's price (Korea), in dollars" : "TCGplayer market price, " + pr.ed;
export const editionsOf = p => p && p.prices ? Object.keys(p.prices).sort((a, b) => (ED_ORDER.indexOf(a) + 1 || 9) - (ED_ORDER.indexOf(b) + 1 || 9)) : [];
// played copies are worth less than near mint ones (TCGplayer's market price is for near mint)
export const CONDITIONS = [["NM", "Near Mint", 1], ["LP", "Lightly Played", .85], ["MP", "Moderately Played", .7], ["HP", "Heavily Played", .5], ["DMG", "Damaged", .3]];
export const condFactor = c => (CONDITIONS.find(x => x[0] === c) || CONDITIONS[0])[2];
export const condName = c => (CONDITIONS.find(x => x[0] === c) || CONDITIONS[0])[1];
// (a graded copy: PriceCharting's price for its company and grade, when there is one; else the raw price)
export function copyValue(item, p) {
  if (item.grade) { const g = gradedPrice(p, item.ed, item.grade); if (g != null) return g; }
  const pr = priceOf(p, item.ed);
  return pr ? pr.m * (item.grade ? 1 : condFactor(item.cond)) : null;
}

// The set a printing belongs to (a promo or field center filed elsewhere: the set it goes with), and when that came out
export const setOf = p => p.goesWith || p.setName || "";
export const setDateOf = p => (p.goesWith ? p.goesWithDate : p.setDate) || "";
// in a set: cards by number (ones with no number after them, by name), sealed products by name
// The rarities, the rarest first, as they turn up in real life: a 10000 Secret Rare is one of a kind, a Starlight Rare
// one in a few boxes, a Common in every pack. One this list doesn't know goes with the ones it's like (a Secret, an
// Ultra, a Super...), else just above Rare.
export const RARITY_ORDER = ["10000 Secret Rare", "Starlight Rare", "Ghost Rare", "Quarter Century Secret Rare", "Ghost/Gold Rare", "Platinum Secret Rare",
  "Prismatic Ultimate Rare", "Prismatic Collector's Rare", "Ultimate Rare", "Collector's Rare", "Secret Pharaoh’s Rare", "Emblazoned Secret Rare",
  "Prismatic Secret Rare", "Gold Secret Rare", "Grand Master Rare", "Secret Rare", "Platinum Rare", "Premium Gold Rare", "Ultra Pharaoh’s Rare",
  "Emblazoned Ultra Rare", "Duel Terminal Technology Ultra Rare", "Duel Terminal Ultra Parallel Rare", "Ultra Rare", "Gold Rare",
  "Duel Terminal Super Parallel Rare", "Super Rare", "Parallel Rare", "Duel Terminal Rare Parallel Rare", "Duel Terminal Normal Parallel Rare",
  "Mosaic Rare", "Shatterfoil Rare", "Starfoil Rare", "Rare", "Promo", "Duel Terminal Technology Common", "Common"];
// (Japanese and Korean rarities: a Holographic Rare is the Ghost Rare's; the rest go with the ones they're like)
RARITY_ORDER.splice(RARITY_ORDER.indexOf("Ghost Rare") + 1, 0, "Holographic Rare");
export function rarityRank(r) {
  const i = RARITY_ORDER.indexOf(r || "");
  if (i >= 0) return i;
  if (!r) return RARITY_ORDER.length + 1;   // (no rarity: sealed product and the like, last)
  for (const [word, like] of [["Starlight", "Starlight Rare"], ["Ghost", "Ghost Rare"], ["Quarter Century", "Quarter Century Secret Rare"],
    ["Ultimate", "Ultimate Rare"], ["Collector", "Collector's Rare"], ["Secret", "Secret Rare"], ["Ultra", "Ultra Rare"], ["Super", "Super Rare"], ["Common", "Common"]])
    if (r.includes(word)) return RARITY_ORDER.indexOf(like) + .5;
  return RARITY_ORDER.indexOf("Rare") - .5;
}
export const inSet = (a, b) => (a.number ? 0 : 1) - (b.number ? 0 : 1) || String(a.number || "").localeCompare(String(b.number || ""), "en", {numeric: true}) ||
  cleanName(a.name).localeCompare(cleanName(b.name));
// [{p, ...}] grouped by set, the newest set first: [{name, date, items}]
export function bySet(list) {
  const groups = new Map();
  for (const x of list) {
    const k = setOf(x.p);
    if (!groups.has(k)) groups.set(k, {name: k, date: "", items: []});
    const g = groups.get(k);
    if (setDateOf(x.p) > g.date) g.date = setDateOf(x.p);
    g.items.push(x);
  }
  return [...groups.values()].map(g => (g.items.sort((a, b) => inSet(a.p, b.p)), g)).sort((a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name));
}
