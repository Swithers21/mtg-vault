// PriceCharting: what cards sell for graded (from eBay sales), asked from this device with your own PriceCharting key.
// The key stays on this device (Settings); answers are kept a day. PriceCharting allows a call a second, so lookups
// wait their turn. A card is matched by its number (in PriceCharting's name), its rarity ("[Starlight Rare]") and its
// edition ("[1st Edition]"); TCGplayer's id settles it when PriceCharting has one. When it can't tell, you pick.
import {useState, useEffect, round2} from "./ui.js";
import {db, put} from "./store.js";

const KEY = "mtgv.pcKey", CACHE = "mtgv.pc", TTL = 864e5, MISS_TTL = 3 * 864e5, MAX = 3000;
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || "null") ?? d; } catch (e) { return d; } };
export const pcKeyNow = () => { try { return localStorage.getItem(KEY) || ""; } catch (e) { return ""; } };
export function setPcKey(k) {
  try { if (k) localStorage.setItem(KEY, k.trim()); else localStorage.removeItem(KEY); } catch (e) { /* (storage off) */ }
  status.bad = false;
  changed();
}
// PriceCharting's price fields for trading cards (in cents): ungraded, then each grade
const FIELDS = {raw: "loose-price", "7": "cib-price", "8": "new-price", "9": "graded-price", "9.5": "box-only-price", "10": "manual-only-price",
  bgs10: "bgs-10-price", cgc10: "condition-17-price", sgc10: "condition-18-price"};
export const GRADE_LABELS = [["10", "PSA 10"], ["9.5", "9.5"], ["9", "9"], ["8", "8"], ["7", "7"], ["bgs10", "BGS 10"], ["cgc10", "CGC 10"], ["sgc10", "SGC 10"], ["raw", "Ungraded"]];

let cache = null;
const status = {bad: false, busy: 0};
const subs = new Set();
const changed = () => subs.forEach(f => f());
export function usePc() {
  const [, force] = useState(0);
  useEffect(() => { const f = () => force(v => v + 1); subs.add(f); return () => subs.delete(f); }, []);
  return status;
}
function store() { if (!cache) { cache = read(CACHE, {}); if (!cache || typeof cache !== "object") cache = {}; } return cache; }
function keep(key, v) {
  const c = store();
  c[key] = v;
  const keys = Object.keys(c);
  if (keys.length > MAX) keys.sort((a, b) => (c[a].t || 0) - (c[b].t || 0)).slice(0, keys.length - MAX).forEach(k => delete c[k]);
  try { localStorage.setItem(CACHE, JSON.stringify(c)); } catch (e) { /* (full: kept for this visit) */ }
}
const cacheKey = (p, ed) => p.id + "|" + (ed || "");

// ---------- asking PriceCharting (a call a second) ----------
let queue = Promise.resolve(), last = 0;
function ask(path) {
  const run = async () => {
    const wait = last + 1100 - Date.now();
    if (wait > 0) await new Promise(r => setTimeout(r, wait));
    last = Date.now();
    const key = pcKeyNow();
    if (!key) { const e = new Error("no key"); e.noKey = true; throw e; }
    status.busy++; changed();
    try {
      const res = await fetch("https://www.pricecharting.com/api/" + path + "&t=" + encodeURIComponent(key));
      let json = null;
      try { json = await res.json(); } catch (e) { json = null; }
      if (json && /token/i.test(String(json["error-message"] || json.error || ""))) { status.bad = true; const e = new Error("PriceCharting didn't accept the key"); e.badKey = true; throw e; }
      if (!res.ok || !json || json.status === "error") throw new Error("PriceCharting answered " + (json && json["error-message"] ? json["error-message"] : res.status));
      status.bad = false;
      return json;
    } finally { status.busy--; changed(); }
  };
  const p = queue.then(run, run);
  queue = p.catch(() => {});
  return p;
}
const cents = v => { const n = Number(v); return isFinite(n) && n > 0 ? round2(n / 100) : null; };
function pricesOf(it) {
  const out = {id: String(it.id), name: String(it["product-name"] || ""), set: String(it["console-name"] || ""), vol: Number(it["sales-volume"]) || 0};
  for (const [k, f] of Object.entries(FIELDS)) out[k] = cents(it[f]);
  return out;
}

// ---------- which of PriceCharting's items is this card ----------
const normNum = s => String(s || "").toUpperCase().replace(/[‐-―]/g, "-").replace(/\s+/g, "");
const sameRarity = (a, b) => String(a || "").toLowerCase().replace(/[^a-z0-9]/g, "") === String(b || "").toLowerCase().replace(/[^a-z0-9]/g, "");
const pcEdition = name => /\[1st Edition\]/i.test(name) ? "1st Edition" : /\[Limited Edition\]/i.test(name) ? "Limited" : "";
const pcVariant = name => (String(name).match(/\[([^\]]+)\]/g) || []).filter(t => !/edition/i.test(t)).map(t => t.replace(/[[\]]/g, "")).join(" ");
function rarityNames(rarity) {
  const text = String(rarity || "").trim(), names = [text];
  const m = text.match(/^(.*?)\s*\(overframe\)$/i);
  if (m) { names.push("Overframe " + m[1].trim()); if (/^ultra rare$/i.test(m[1].trim())) names.push("Overframe"); }
  return names;
}
export function matchItem(items, p, ed) {
  const number = normNum(p.number);
  if (!number) return null;
  const wantEd = ed === "1st Edition" || ed === "Limited" ? ed : "";
  let list = (items || []).filter(it => it && /yu-?gi-?oh/i.test(String(it["console-name"] || "")) && normNum(it["product-name"]).includes(number));
  if (!list.length) return null;
  // (a variant in brackets, [Starlight Rare], is a different item: the one that is this rarity, else the plain item)
  const wants = rarityNames(p.rarity);
  const mine = list.filter(it => { const v = pcVariant(it["product-name"]); return v && p.rarity && wants.some(w => sameRarity(v, w)); });
  const plain = list.filter(it => !pcVariant(it["product-name"]));
  list = mine.length ? mine : plain;
  if (!list.length) return null;
  const byId = list.filter(it => +it["tcg-id"] === p.id);
  if (byId.length) list = byId;
  const exact = list.filter(it => pcEdition(it["product-name"]) === wantEd);
  if (exact.length) return exact[0];
  if (list.length === 1 && !pcEdition(list[0]["product-name"])) return list[0];   // (PriceCharting doesn't split it by edition)
  return null;
}
const lookupName = name => String(name || "").replace(/\s*\((?:[^()]*\b(?:rare|common|parallel|starlight|ghost|collector's|ultimate|secret|ultra|super)\b[^()]*)\)/gi, "").trim();

// The graded prices of a printing (in an edition): {raw, 7, 8, 9, 9.5, 10, bgs10, cgc10, sgc10, vol, id, name} or null.
// Your own pick for it (on your copies: pcId, or "none" for not on PriceCharting) is used as it is.
export function pcKnown(p, ed) { const h = p && store()[cacheKey(p, ed)]; return h ? h.p : null; }
export function pcWhy(p, ed) { const h = p && store()[cacheKey(p, ed)]; return h && !h.p ? h.why || "" : ""; }
const pickOf = (p, ed) => { const c = db.items.find(x => x.pid === p.id && (x.ed || "") === (ed || "") && x.pcId); return c ? c.pcId : null; };
export async function pcLookup(p, ed, fresh) {
  if (!p || p.kind !== "card" || !pcKeyNow()) return null;
  const key = cacheKey(p, ed), hit = store()[key], pick = pickOf(p, ed);
  if (pick === "none") return null;
  if (hit && !fresh && Date.now() - hit.t < (hit.p ? TTL : MISS_TTL) && (!pick || (hit.p && hit.p.id === pick))) return hit.p;
  if (pick) {
    const it = await ask("product?id=" + encodeURIComponent(pick));
    const got = it && it["product-name"] ? pricesOf(it) : null;
    keep(key, {t: Date.now(), p: got, why: got ? "" : "The PriceCharting item you picked couldn't be read. Pick it again."});
    changed();
    return got;
  }
  const json = await ask("products?q=" + encodeURIComponent((lookupName(p.name) + " " + (p.number || "")).trim()));
  let it = matchItem(json.products, p, ed);
  if (it && it[FIELDS["10"]] === undefined && it[FIELDS.raw] === undefined && it.id) it = await ask("product?id=" + encodeURIComponent(it.id));
  const got = it ? pricesOf(it) : null;
  keep(key, {t: Date.now(), p: got, why: got ? "" : "PriceCharting has no listing that is clearly this card (" + p.number + ", " + p.rarity + (ed ? ", " + ed : "") + ")."});
  changed();
  return got;
}
// PriceCharting's Yu-Gi-Oh! items for some words (for picking the match yourself)
export async function pcSearch(q) {
  const json = await ask("products?q=" + encodeURIComponent(String(q || "").trim()));
  return (json.products || []).filter(it => it && it.id && /yu-?gi-?oh/i.test(String(it["console-name"] || ""))).map(it => Object.assign(pricesOf(it), {raw0: it}));
}
// Your pick: this PriceCharting item is that card (or "none": it isn't on PriceCharting); kept on your copies (so it
// syncs), used from then on
export async function pcChoose(p, ed, item) {
  const mine = db.items.filter(x => x.pid === p.id && (x.ed || "") === (ed || ""));
  if (mine.length) put("items", mine.map(x => Object.assign({}, x, {pcId: item === "none" ? "none" : String(item.id)})));
  if (item === "none") { keep(cacheKey(p, ed), {t: Date.now(), p: null, why: "none"}); changed(); return null; }
  let it = item.raw0 || item;
  if (it[FIELDS["10"]] === undefined && it[FIELDS.raw] === undefined) it = await ask("product?id=" + encodeURIComponent(item.id));
  const got = pricesOf(it);
  keep(cacheKey(p, ed), {t: Date.now(), p: got});
  changed();
  return got;
}

// ---------- graded values ----------
// what one gem-mint (PSA 10) copy is worth: PriceCharting's, else an estimate from the raw price (4 times, plus $25)
export function psa10(p, ed, raw) {
  const k = pcKnown(p, ed);
  if (k && k["10"] != null) return {v: k["10"], from: "PriceCharting", vol: k.vol};
  if (raw == null) return null;
  return {v: round2(raw * 4 + 25), from: "estimate"};
}
// a graded copy's value: PriceCharting's for its company and grade, when there is one
export function gradedPrice(p, ed, grade) {
  const k = pcKnown(p, ed);
  if (!k || !grade) return null;
  const g = parseFloat(String(grade.g).replace(/[^0-9.]/g, "")), co = String(grade.co || "").toUpperCase();
  const f = g >= 10 ? (co === "BGS" ? "bgs10" : co === "CGC" ? "cgc10" : co === "SGC" ? "sgc10" : "10") : g >= 9.5 ? "9.5" : g >= 9 ? "9" : g >= 8 ? "8" : g >= 7 ? "7" : null;
  return f && k[f] != null ? k[f] : null;
}
// a company's 10, for comparing companies: its own price on PriceCharting, else PSA's (and said so)
export function tenFor(co, p, ed, raw) {
  const k = pcKnown(p, ed), f = {BGS: "bgs10", CGC: "cgc10", SGC: "sgc10", PSA: "10"}[co];
  if (k && f && k[f] != null) return {v: k[f], from: "PriceCharting"};
  const ten = psa10(p, ed, raw);
  // (asPsa: PriceCharting knows the card but has no 10 sales at this company, so PSA's stand in)
  return ten ? Object.assign({}, ten, {asPsa: co !== "PSA" && ten.from === "PriceCharting"}) : null;
}
