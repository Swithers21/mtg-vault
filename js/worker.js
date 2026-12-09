// MTG Vault's card data, in the background: every Magic printing TCGplayer sells and today's prices (made each night
// by tools/build_data.py), and every Japanese printing Scryfall knows with its price in dollars (ja.json and
// ja-prices.json, tools/build_ja.py). Reading and searching ~180,000 printings happens here, so the screen never waits.
// Asked by data.js: {id, type, args} -> {id, result} or {id, error}.
import {parseList} from "./decklist.js";

let C = null;            // the catalog (columns), once loaded
let P = new Map();       // product id -> its prices
let EDS = [], HISTORY = {}, GENERATED = null;
let byId = new Map();    // product id -> row
let bySet = [];          // set -> rows, in card-number order
let byNum = new Map();   // "dsk:107" -> rows
let names = [];          // lowercased names, for searching
let byName = [];         // name -> rows
let setCodes = new Map();
let tagOf = null;        // row -> 0, or 1 a token (an emblem, an art card...)
let unplayed = null;     // row -> 1 for a printing that isn't a card to play (a token, an art card, an oversized card)
let extrasOf = new Map();// a set -> the sets that belong with it (its Commander decks, Promo Pack, Art Series...)
// photos for printings TCGplayer has none of (photosFor): a card's name -> its printings with a photo; a sealed
// product's name -> those with a photo
let photoKeyOf = null, sealedKeyOf = null, cardPhotos = new Map(), sealedPhotos = new Map();
// Japanese printings (ja.json), after TCGplayer's: each row's language (0 English, 1 Japanese), its Japanese name and
// its photo ("f:<Scryfall's id>"); and the Japanese names to search
let LANG = new Uint8Array(0), JA = [], PIC = [], FIN = [], jaNames = [];
const LANGS = ["English", "Japanese"];

const KIND = ["card", "sealed", "token"];
const TAGS = [undefined, "token"];
// a card's own name, without what TCGplayer adds to tell its printings apart: "Sheoldred, the Apocalypse (Borderless)",
// "Plains (0272) - Full Art", "Counterbore (Spanish) - "Contrataladro"" (the same words as ui.js's cleanName)
const clean = name => String(name || "").replace(/\s*\([^()]*\)/g, "").replace(/\s+-\s+.*$/, "").replace(/\s{2,}/g, " ").trim();
let groupOf = [];        // name -> its group (the same card, any printing)
let cleanNames = null;   // the groups' names, lowercased
let groupAt = new Map(); // a lowercased name -> its group
const base = new URL("../data/", self.location.href);

async function getJSON(name, v) {
  const r = await fetch(new URL(name + (v ? "?v=" + v : ""), base), {cache: v ? "force-cache" : "no-store"});
  if (!r.ok) throw new Error(name + ": " + r.status);
  return r.json();
}
// a card number's key: "DSK-107" -> "dsk:107"; "DSK-0107" the same; "WAR-1★" -> "war:1*"; "TDSK-1" (a token) ->
// "tdsk:1"; "DOM-123a" -> "dom:123a"
const numKey = num => {
  const m = /^([A-Z0-9]+)-(.+)$/i.exec(String(num || "").trim());
  if (!m) return "";
  return m[1].toLowerCase() + ":" + m[2].toLowerCase().replace(/★/g, "*").replace(/^0+(?=\d)/, "").replace(/\s+/g, "");
};

async function load({known}) {
  let v = null;
  try { v = await getJSON("version.json"); } catch (e) { v = known || null; }   // (offline: the last copy kept)
  if (!v) throw new Error("No card data yet");
  const [cat, pr, ja, jaPr] = await Promise.all([getJSON("catalog.json", v.catalog), getJSON("prices.json", v.prices),
    // (the Japanese cards and their prices: without them if they don't come)
    v.ja ? getJSON("ja.json", v.ja).catch(() => null) : null, v.ja && v.jaPrices ? getJSON("ja-prices.json", v.jaPrices).catch(() => null) : null]);
  C = cat; SETS = null; MARKET = null; VERSION = v; DECKS = null; decksP = null; EDS = pr.editions.slice(); HISTORY = pr.history || {}; GENERATED = pr.generated;
  P = new Map();
  pr.prices.id.forEach((id, i) => P.set(id, pr.prices.p[i]));
  const tcgCount = C.cards.id.length;
  LANG = new Uint8Array(tcgCount); JA = []; PIC = []; FIN = [];
  if (ja && ja.cards) addJa(ja, jaPr);
  const c = C.cards, n = c.id.length;
  // (names grouped by the card: the same name once what tells its printings apart is taken off)
  const groups = groupAt = new Map();
  cleanNames = [];
  groupOf = C.names.map(nm => { const k = clean(nm).toLowerCase(); if (!groups.has(k)) { groups.set(k, cleanNames.length); cleanNames.push(k); } return groups.get(k); });
  byId = new Map(); bySet = C.sets.map(() => []); byNum = new Map(); byName = cleanNames.map(() => []);
  tagOf = new Uint8Array(n); unplayed = new Uint8Array(n);
  const notToPlay = C.sets.map(s => /^(art series|oversize|.*playtest|.*\bplaytest\b|world championship decks|collectors.? edition|international edition)/i.test(String(s[1] || "")) ? 1 : 0);
  for (let r = 0; r < n; r++) {
    byId.set(c.id[r], r);
    bySet[c.set[r]].push(r);
    byName[groupOf[c.name[r]]].push(r);
    const k = numKey(c.num[r]);
    if (k) { const l = byNum.get(k); if (l) l.push(r); else byNum.set(k, [r]); }
    if ((c.kind[r] & 3) === 2) tagOf[r] = 1;
    if (tagOf[r] || (c.kind[r] & 3) === 1 || notToPlay[c.set[r]]) unplayed[r] = 1;
  }
  // (the Japanese printings TCGplayer sells itself, War of the Spark's alternate-art planeswalkers say: Japanese)
  if (ja && Array.isArray(ja.tcg)) for (const id of ja.tcg) { const r = byId.get(id); if (r != null && r < tcgCount) LANG[r] = 1; }
  for (let r = 0; r < tcgCount; r++) if (!LANG[r] && /\((?:JP|Japanese)\b[^()]*\)/i.test(C.names[c.name[r]])) LANG[r] = 1;
  const at = new Map(C.sets.map((s, i) => [String(s[0]), i]));
  extrasOf = new Map();
  for (const [gid, ids] of Object.entries(C.extras || {})) {
    const i = at.get(gid);
    if (i != null) extrasOf.set(i, ids.map(x => at.get(String(x))).filter(x => x != null));
  }
  photoKeyOf = C.names.map(photoKey);
  sealedKeyOf = C.names.map(nm => photoKey(String(nm).replace(/\[[^\]]*\]/g, " ")));
  cardPhotos = new Map(); sealedPhotos = new Map();
  for (let r = 0; r < n; r++) {
    if (c.kind[r] & 4) continue;
    const sealed = (c.kind[r] & 3) === 1, k = sealed ? sealedKeyOf[c.name[r]] : photoKeyOf[c.name[r]], m = sealed ? sealedPhotos : cardPhotos;
    if (!k) continue;
    const l = m.get(k);
    if (l) l.push(r); else m.set(k, [r]);
  }
  for (const rows of bySet) rows.sort(binderOrder);
  names = cleanNames.map(s => s.replace(/[^a-z0-9 ]+/g, " "));
  // (a set's code: its sets, English and Japanese, which share one: "DSK")
  setCodes = new Map();
  C.sets.forEach((s, i) => { const k = String(s[2] || "").toLowerCase(), l = setCodes.get(k); if (l) l.push(i); else setCodes.set(k, [i]); });
  jaNames = JA.map(t => t ? jaKey(t) : "");
  if (PIC.length < n) PIC = PIC.concat(new Array(n - PIC.length).fill(""));
  return {version: v, generated: GENERATED, history: HISTORY, sets: C.sets.length, printings: n, japanese: n - tcgCount};
}
const langOfSet = i => C.sets[i][6] === "ja" ? 1 : 0;
// the Japanese printings put after TCGplayer's: their sets, names, rarities, and prices under the Normal and Foil
// editions; no TCGplayer photo (+4), a photo of their own instead
function addJa(o, pr) {
  const c = C.cards, setBase = C.sets.length, nameBase = C.names.length, from = c.id.length;
  for (const st of o.sets) C.sets.push([st[0], st[1], st[2], st[3], st[4], st[5] || 0, st[6], st[7]]);
  for (const nm of o.names) C.names.push(nm);
  const rarAt = new Map(C.rarities.map((r, i) => [r, i]));
  const rar = o.rarities.map(r => { if (!rarAt.has(r)) { rarAt.set(r, C.rarities.length); C.rarities.push(r); } return rarAt.get(r); });
  const edAt = pr ? pr.editions.map(e => { const i = EDS.indexOf(e); if (i >= 0) return i; EDS.push(e); return EDS.length - 1; }) : [];
  const k = o.cards, n = k.id.length;
  for (let i = 0; i < n; i++) {
    c.id.push(k.id[i]); c.set.push(setBase + k.set[i]); c.name.push(nameBase + k.name[i]); c.num.push(k.num[i]); c.rar.push(rar[k.rar[i]]);
    c.kind.push(4 + (o.rarities[k.rar[i]] === "Token" ? 2 : 0));
  }
  const lang = new Uint8Array(from + n);
  lang.set(LANG);
  for (let i = 0; i < n; i++) lang[from + i] = 1;
  LANG = lang;
  JA = new Array(from).fill(null).concat(k.ja.map(j => j >= 0 ? o.ja[j] : null));
  PIC = new Array(from).fill("").concat(k.pic);
  FIN = new Array(from).fill("").concat(k.fin || []);
  if (pr) pr.prices.id.forEach((id, i) => { const p = pr.prices.p[i].slice(); for (let j = 0; j + 6 <= p.length; j += 6) p[j] = edAt[p[j]]; P.set(id, p); });
}
// a Japanese name, for searching: its full-width letters and kana made plain, no spaces or dots between words
const jaKey = t => String(t || "").normalize("NFKC").toLowerCase().replace(/[\s・･·、,]+/g, "");
// a Japanese printing's own photo: Scryfall's scan of it
function picUrl(ref) {
  if (!ref) return undefined;
  if (ref.startsWith("f:")) { const id = ref.slice(2); return "https://cards.scryfall.io/normal/front/" + id[0] + "/" + id[1] + "/" + id + ".jpg"; }
  if (ref.startsWith("u:")) return ref.slice(2);
  return undefined;
}
function cmpNum(a, b) {
  const x = /(\d+)\D*$/.exec(a || ""), y = /(\d+)\D*$/.exec(b || "");
  if (x && y && +x[1] !== +y[1]) return +x[1] - +y[1];
  return String(a).localeCompare(String(b));
}
// ---------- photos for printings TCGplayer has none of ----------
// a card's plain name as a key: "X (Borderless) (Surge Foil)" is X, letters and digits only
function photoKey(name) {
  let s = clean(name);
  return s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, "");
}
// up to two other products whose photo can stand in for a printing's: the same card's other printings (the same set,
// then the same rarity first), or a sealed product's other ones. Not for a token: one with the same name is another
// picture.
function photosFor(r) {
  const c = C.cards, sealed = (c.kind[r] & 3) === 1;
  if (!sealed && tagOf[r]) return [];
  const rows = (sealed ? sealedPhotos.get(sealedKeyOf[c.name[r]]) : cardPhotos.get(photoKeyOf[c.name[r]])) || [];
  const near = x => (numKey(c.num[x]) && numKey(c.num[x]) === numKey(c.num[r]) ? 4 : 0) + (c.set[x] === c.set[r] ? 2 : 0) + (c.rar[x] === c.rar[r] ? 1 : 0);
  return rows.filter(x => x !== r).sort((a, b) => near(b) - near(a)).slice(0, 2).map(x => c.id[x]);
}

// card numbers written out, one by one: "DSK-1-50, DSK-286, TDSK-1 to 20" (a range: from one number to another in the
// same set; the "DSK-" of the second may be left off)
const RULE_CAP = 3000, RANGE_CAP = 500;
function numbersIn(text) {
  const out = [], t = String(text || "").replace(/[‐-―]/g, "-");
  const re = /([A-Z0-9]+)-([A-Z]*?)(\d+)([A-Z★]?)(?:\s*(?:-|\bto\b)\s*(?:\1-)?([A-Z]*?)(\d+)([A-Z]?)(?![A-Z0-9-]))?/gi;
  let m;
  while ((m = re.exec(t))) {
    const [, code, letters, from, tail, , to] = m;
    if (to == null) { out.push(code + "-" + letters + from + tail); continue; }
    const a = +from, b = +to;
    for (let n = Math.min(a, b), k = 0; n <= Math.max(a, b) && k < RANGE_CAP; n++, k++) out.push(code + "-" + letters + n);
  }
  return out;
}

// where a printing goes in a master set's binder: the set's cards in number order, then its tokens; sealed last
function placeOf(r) {
  const c = C.cards;
  if ((c.kind[r] & 3) === 1) return 9;
  if (tagOf[r]) return 2;
  return c.num[r] ? 0 : 1;
}
function binderOrder(a, b) {
  const c = C.cards;
  return placeOf(a) - placeOf(b) || cmpNum(c.num[a], c.num[b]) || c.rar[a] - c.rar[b] || String(C.names[c.name[a]]).localeCompare(String(C.names[c.name[b]]));
}
function product(r) {
  const c = C.cards, id = c.id[r], s = C.sets[c.set[r]], k = c.kind[r];
  const prices = {}, raw = P.get(id);
  if (raw) for (let i = 0; i + 6 <= raw.length; i += 6) prices[EDS[raw[i]]] = {m: raw[i + 1], low: raw[i + 2], d1: raw[i + 3], d7: raw[i + 4], d30: raw[i + 5]};
  const out = {id, set: c.set[r], setId: s[0], setName: s[1], setCode: s[2], setDate: s[3], name: C.names[c.name[r]], number: c.num[r],
    rarity: C.rarities[c.rar[r]], kind: KIND[k & 3], tag: TAGS[tagOf[r]], noPhoto: !!(k & 4), prices, lang: LANGS[LANG[r] || 0]};
  // (a Japanese printing's Japanese name; a photo of its own: Scryfall's scan)
  if (LANG[r] && JA[r]) out.ja = JA[r];
  if (PIC[r]) out.pic = picUrl(PIC[r]);
  if (FIN[r]) out.fin = FIN[r];   // (a Japanese printing's finishes: n non-foil, f foil, e etched)
  // (a card's other printings' photos, after its own: for when its TCGplayer photo is marked wrong, or doesn't load)
  if (!(k & 4) && (k & 3) !== 1 && !tagOf[r]) { const a = photosFor(r); if (a.length) out.alt = a; }
  if (k & 4) out.alt = photosFor(r);
  return out;
}
let SETS = null;
function sets() {
  return SETS || (SETS = C.sets.map((s, i) => ({i, id: s[0], name: s[1], code: s[2], date: s[3], cards: s[4], sealed: s[5], lang: s[6] === "ja" ? "Japanese" : "English",
    extras: (extrasOf.get(i) || []).map(x => C.sets[x][0])})));
}
// the words that ask for a language: "sheoldred japanese", "ragavan jp"
const LANG_WORDS = {english: 0, en: 0, japanese: 1, jp: 1, ja: 1, jpn: 1};
function search({q, limit = 80, cards = false}) {
  q = String(q || "").trim().toLowerCase();
  if (!q) return {sets: [], items: []};
  // (a language asked for, as a word on its own, with something else to look for: only that language's printings)
  let only = null;
  const ws = q.split(/\s+/);
  if (ws.length > 1) { const k = ws.findIndex(w => w in LANG_WORDS); if (k >= 0) { only = LANG_WORDS[ws[k]]; ws.splice(k, 1); q = ws.join(" "); } }
  const out = [], seen = new Set(), add = r => { if (!seen.has(r) && (!cards || (C.cards.kind[r] & 3) !== 1) && (only == null || LANG[r] === only)) { seen.add(r); out.push(r); } };
  // a Japanese name: "シェオルドレッド"
  if (/[^\x00-\x7f]/.test(q)) {
    const t = jaKey(q);
    if (t) for (let r = 0; r < jaNames.length && out.length < limit * 3; r++) if (jaNames[r] && jaNames[r].includes(t)) add(r);
  }
  // a card number: "DSK-107", "dsk 107", "dsk107", "dsk/107", "dsk #107", "107 dsk", "tdsk 1" (every way of splitting
  // the set's code from the number is tried: codes can end in digits, like M21 or 2X2)
  const flat = q.replace(/\s+/g, " "), byNumber = [];
  const tryCode = (code, rest) => {
    if (!/^[a-z0-9]{2,6}$/.test(code)) return;
    const m = /^[\s\-/#]*(\d{1,4})([a-z★*]?)$/.exec(rest);
    if (m) byNumber.push(...(byNum.get(code + ":" + (+m[1]) + m[2].replace("★", "*")) || []));
  };
  for (let k = 2; k <= Math.min(6, flat.length - 1); k++) tryCode(flat.slice(0, k), flat.slice(k));
  const rev = /^(\d{1,4}[a-z★*]?)\s+([a-z0-9]{2,6})$/.exec(flat);
  if (rev) tryCode(rev[2], rev[1]);
  byNumber.sort((a, b) => LANG[a] - LANG[b] || C.cards.set[a] - C.cards.set[b]).forEach(add);
  // a set code: its sets
  const matchSets = [];
  for (const [code, is] of setCodes) if (code && (code === q || (q.length >= 3 && code.startsWith(q)))) for (const i of is) if (only == null || langOfSet(i) === only) matchSets.push(i);
  // names: every word somewhere in the name; starting with what's typed first
  const words = q.replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter(Boolean);
  if (words.length) {
    const hits = [];
    for (let i = 0; i < names.length; i++) {
      const nm = names[i];
      if (!words.every(w => nm.includes(w))) continue;
      const rank = nm.startsWith(q) ? 0 : (" " + nm).includes(" " + words[0]) ? 1 : 2;
      hits.push([rank, nm.length, i]);
    }
    hits.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    for (const [, , i] of hits) {
      // (newest printings first, English before Japanese: sets are kept newest first)
      byName[i].slice().sort((a, b) => LANG[a] - LANG[b] || C.cards.set[a] - C.cards.set[b]).forEach(add);
      if (out.length >= limit * 3) break;
    }
  }
  return {sets: matchSets.slice(0, 6).map(i => sets()[i]), items: out.slice(0, limit).map(product)};
}
// lines from a shop's order file: which printing each one is. {pid, number, rarity, name, set} -> product id or null
function match({rows}) {
  const c = C.cards, rarOf = r => String(C.rarities[c.rar[r]] || "").toLowerCase();
  return rows.map(x => {
    if (x.pid && byId.has(+x.pid)) return +x.pid;
    const want = String(x.rarity || "").toLowerCase().replace(/\s+/g, " ").trim();
    const pick = rows => {
      if (!rows || !rows.length) return null;
      const cards = rows.filter(r => (c.kind[r] & 3) !== 1 && !LANG[r]), pool = cards.length ? cards : rows;
      if (!want) return c.id[pool[0]];
      const same = pool.filter(r => rarOf(r) === want || rarOf(r)[0] === want);
      if (same.length) return c.id[same[0]];
      return pool.length === 1 ? c.id[pool[0]] : null;
    };
    const set = String(x.set || "").toLowerCase();
    // (a number with its set's code, "DSK-107"; or just "107" in a set named in the file)
    let k = numKey(x.number);
    if (!k && x.number && set) {
      const code = C.sets.find(s => String(s[1]).toLowerCase() === set);
      if (code && code[2]) k = numKey(code[2] + "-" + String(x.number).split("/")[0]);
    }
    if (k && byNum.has(k)) { const p = pick(byNum.get(k)); if (p != null) return p; }
    const nm = clean(x.name).toLowerCase();
    if (!nm) return null;
    const g = groupAt.get(nm);
    if (g == null) return null;
    let rows2 = byName[g];
    if (set) { const inSet = rows2.filter(r => String(C.sets[c.set[r]][1]).toLowerCase() === set); if (inSet.length) rows2 = inSet; }
    // (the exact name with its tags, "Kaito (Showcase)", when it's there)
    const exact = rows2.filter(r => String(C.names[c.name[r]]).toLowerCase() === String(x.name || "").toLowerCase().trim());
    return pick(exact.length ? exact : rows2);
  });
}
// ---------- the market: each set's sealed products and chase cards ----------
// what a printing sells for: its dearest edition's market price
function topPrice(id) {
  const raw = P.get(id);
  let best = null;
  if (raw) for (let i = 0; i + 6 <= raw.length; i += 6) if (raw[i + 1] != null && (best == null || raw[i + 1] > best)) best = raw[i + 1];
  return best;
}
// a sealed product's kind, from its name: pack, box (a booster display), case, or other (a bundle, a deck...)
const sealedKind = name => /\bcase\b/i.test(name) ? "case" : /sleeved/i.test(name) ? "sleeved" : /booster box|\bdisplay\b/i.test(name) ? "box"
  : /booster pack|\bpack\b/i.test(name) && !/bundle|blister|prerelease|sample|omega|jumpstart pack/i.test(name) ? "pack" : "other";
// of a set's boxes or packs, the one people mean: Play (or Draft, or Set) Booster before Collector; then the dearer
const boosterRank = name => /play booster/i.test(name) ? 4 : /draft booster/i.test(name) ? 3 : /set booster/i.test(name) ? 2 : /collector/i.test(name) ? 0 : 1;
let MARKET = null;
// every set with something to show: {i, id, name, code, date, box, pack, case (each {id, m}), sealed (how many), top {id, m}}
function market() {
  if (MARKET) return MARKET;
  const c = C.cards, out = C.sets.map((s, i) => ({i, id: s[0], name: s[1], code: s[2], date: s[3], box: null, pack: null, case: null, sealed: 0, top: null}));
  const better = (cur, id, m, name) => {
    const rank = boosterRank(name);
    if (!cur || rank > cur.rank) return {id, m, rank};
    if (rank < cur.rank) return cur;
    return (m || 0) > (cur.m || 0) ? {id, m, rank} : cur;
  };
  for (let r = 0; r < c.id.length; r++) {
    if (LANG[r]) continue;   // (TCGplayer's sets: the Japanese ones have no sealed prices)
    const s = out[c.set[r]], kind = c.kind[r] & 3, id = c.id[r];
    if (kind === 1) {
      s.sealed++;
      const name = C.names[c.name[r]], k = sealedKind(name), m = topPrice(id);
      if (k === "box" || k === "pack" || k === "case") s[k] = better(s[k], id, m, name);
    } else if (kind === 0) {
      const m = topPrice(id);
      if (m != null && (!s.top || m > s.top.m)) s.top = {id, m};
    }
  }
  return (MARKET = out.filter(s => s.sealed || s.top));
}
// one set: its sealed products (packs, boxes, cases first) and its ten dearest cards
function setMarket({i, n = 10}) {
  const rows = bySet[i] || [], c = C.cards, order = {pack: 0, sleeved: 1, box: 2, case: 3, other: 4};
  const sealed = rows.filter(r => (c.kind[r] & 3) === 1).map(r => Object.assign(product(r), {sealedKind: sealedKind(C.names[c.name[r]]), top: topPrice(c.id[r])}))
    .sort((a, b) => order[a.sealedKind] - order[b.sealedKind] || boosterRank(b.name) - boosterRank(a.name) || (b.top || 0) - (a.top || 0));
  const chase = rows.filter(r => (c.kind[r] & 3) === 0).map(r => [r, topPrice(c.id[r])]).filter(x => x[1] != null)
    .sort((a, b) => b[1] - a[1]).slice(0, n).map(([r]) => product(r));
  return {sealed, chase};
}
// ---------- decks: tournament deck lists (decks.json, made each night by build_decks.py), and your own ----------
// A deck's cards come by name; your copies of a card, any printing, English or Japanese, count for it. Names are
// matched by their front face's letters and digits (deckKey): a deck's "Fable of the Mirror-Breaker" is TCGplayer's
// "Fable of the Mirror-Breaker // Reflection of Kiki-Jiki", "Lim-Dûl's Vault" is "Lim-Dul's Vault". Tokens, art cards
// and oversized cards don't count.
let VERSION = null, DECKS = null, decksP = null, deckIndex = null;
const front = name => String(name || "").split("//")[0].split(" / ")[0];
const deckKey = name => photoKey(front(name).replace(/[’‘]/g, "'"));
function deckGroups() {
  if (deckIndex) return deckIndex;
  const c = C.cards, at = new Map();
  for (let g = 0; g < byName.length; g++) {
    if (!byName[g].some(r => !unplayed[r])) continue;
    const k = deckKey(cleanNames[g]);
    if (!k) continue;
    const l = at.get(k);
    if (l) { if (!l.includes(g)) l.push(g); } else at.set(k, [g]);
  }
  return (deckIndex = at);
}
function loadDecks() {
  if (DECKS) return Promise.resolve(DECKS);
  if (!decksP) decksP = getJSON("decks.json", VERSION && VERSION.decks).then(raw => {
    if (!raw || !Array.isArray(raw.names) || !Array.isArray(raw.formats) || !Array.isArray(raw.decks)) throw new Error("not the deck lists");
    const at = deckGroups();
    const formats = raw.formats.map((f, i) => ({i, name: String(f[0]), kind: String(f[1] || ""), date: String(f[2] || ""), popular: !!f[3], era: String(f[4] || ""), src: String(f[5] || ""), n: 0}));
    const decks = [], keys = new Map();
    for (const d of raw.decks) {
      const f = formats[d[0]];
      if (!f || !Array.isArray(d[7]) || !d[7].length) continue;
      const src = String(d[5] || ""), ref = String(d[6] || "");
      let key = (src && ref ? src + "-" + ref : "n-" + decks.length).replace(/[^\w-]/g, "");
      if (keys.has(key)) key += "-" + decks.length;
      keys.set(key, decks.length);
      decks.push({i: decks.length, key, f: f.i, type: String(d[1] || "Deck"), event: String(d[2] || ""), place: d[3] == null ? "" : d[3], date: String(d[4] || ""), src, ref,
        main: d[7], extra: Array.isArray(d[8]) ? d[8] : []});
      f.n++;
    }
    DECKS = {generated: String(raw.generated || ""), names: raw.names.map(String), groups: raw.names.map(nm => at.get(deckKey(nm)) || []), formats, decks, keys, cheap: new Map()};
    return DECKS;
  }).catch(e => { decksP = null; throw e; });
  return decksP;
}
// your copies by card: [[product id, how many]] -> card group -> how many
function ownedByGroup(owned) {
  const n = new Map();
  for (const [pid, q] of owned || []) {
    const r = byId.get(+pid);
    if (r == null || !(q > 0) || unplayed[r]) continue;
    const g = groupOf[C.cards.name[r]];
    n.set(g, (n.get(g) || 0) + q);
  }
  return n;
}
// a deck card's cheapest copy: {m (its lowest market price, any English printing and edition), r (that printing: one
// with a photo if any is as cheap)} or null (no printing)
function cheapestOf(groups) {
  const c = C.cards;
  let best = null, show = null;
  for (const g of groups) for (const r of byName[g]) {
    if (unplayed[r] || LANG[r]) continue;
    if (show == null || ((c.kind[show] & 4) && !(c.kind[r] & 4))) show = r;
    const raw = P.get(c.id[r]);
    if (!raw) continue;
    for (let i = 0; i + 6 <= raw.length; i += 6) {
      const v = raw[i + 1] != null ? raw[i + 1] : raw[i + 2];
      if (v != null && v > 0 && (!best || v < best.m || (v === best.m && (c.kind[best.r] & 4) && !(c.kind[r] & 4)))) best = {m: v, r};
    }
  }
  return best ? {m: best.m, r: best.r} : show != null ? {m: null, r: show} : null;
}
function cheapest(D, n) {
  if (!D.cheap.has(n)) D.cheap.set(n, cheapestOf(D.groups[n] || []));
  return D.cheap.get(n);
}
// how much of a deck your cards make: {need, have, short (different cards missing), cost (to buy the rest at the
// cheapest copies), unpriced (missing copies with no price), foreign (missing copies no printing of which is known)}
// (a basic land counts as had, once you have any cards: every player has those)
const BASICS = new Set(["plains", "island", "swamp", "mountain", "forest", "wastes", "snowcoveredplains", "snowcoveredisland", "snowcoveredswamp", "snowcoveredmountain", "snowcoveredforest"]);
function deckStatus(D, d, have) {
  let need = 0, got = 0, short = 0, cost = 0, unpriced = 0, foreign = 0;
  for (const list of [d.main, d.extra]) for (let i = 0; i + 1 < list.length; i += 2) {
    const n = list[i], k = list[i + 1];
    let h = have.size && BASICS.has(deckKey(D.names[n])) ? k : 0;
    for (const g of D.groups[n] || []) h += have.get(g) || 0;
    h = Math.min(h, k);
    need += k; got += h;
    if (h < k) {
      short++;
      const ch = D.groups[n] && D.groups[n].length ? cheapest(D, n) : null;
      if (!D.groups[n] || !D.groups[n].length) foreign += k - h;
      if (ch && ch.m != null) cost += ch.m * (k - h); else unpriced += k - h;
    }
  }
  return {need, have: got, short, cost: Math.round(cost * 100) / 100, unpriced, foreign};
}
const deckHead = d => ({i: d.i, key: d.key, f: d.f, type: d.type, event: d.event, place: d.place, date: d.date, src: d.src, ref: d.ref});
// one deck card by card: [{name, n, have, owned, extra, english (a printing is known), m, p}]
function deckCards(D, d, have) {
  const cards = [];
  for (const [list, extra] of [[d.main, false], [d.extra, true]]) for (let i = 0; i + 1 < list.length; i += 2) {
    const n = list[i], k = list[i + 1], gs = D.groups[n] || [];
    let h = have.size && BASICS.has(deckKey(D.names[n])) ? k : 0;
    for (const g of gs) h += have.get(g) || 0;
    const ch = gs.length ? cheapest(D, n) : null;
    cards.push({name: D.names[n], n: k, have: Math.min(h, k), owned: h, extra, english: gs.length > 0, m: ch ? ch.m : null, p: ch ? product(ch.r) : null});
  }
  return cards;
}

function listDeck({text, owned}) {
  const {main, side, commander} = parseList(text), at = deckGroups(), have = ownedByGroup(owned);
  const names = [], idx = new Map(), flat = l => { const out = []; for (const [nm, k] of l) { const key = nm.toLowerCase(); if (!idx.has(key)) { idx.set(key, names.length); names.push(nm); } out.push(idx.get(key), k); } return out; };
  const d = {i: 0, key: "", main: flat(commander.concat(main)), extra: flat(side)};
  const D = {names, groups: names.map(nm => at.get(deckKey(nm)) || []), cheap: new Map()};
  return {status: deckStatus(D, d, have), cards: deckCards(D, d, have), commander: commander.map(c => c[0]), count: {main: main.reduce((s, x) => s + x[1], 0) + commander.reduce((s, x) => s + x[1], 0), side: side.reduce((s, x) => s + x[1], 0)},
    unknown: names.filter((nm, i) => !D.groups[i].length)};
}

const handlers = {
  // every card number there is ("DSK-107"), once each: for matching what the camera reads to a real one
  codes: () => {
    const out = new Set(), c = C.cards;
    for (let r = 0; r < c.id.length; r++) if ((c.kind[r] & 3) !== 1 && c.num[r]) { const n = String(c.num[r]).toUpperCase(); if (/^[A-Z0-9]{2,6}-[A-Z0-9★*]{1,6}$/.test(n)) out.add(n); }
    return [...out];
  },
  // every deck with how much of it your cards make: {generated, formats, decks}
  decks: async ({owned}) => {
    const D = await loadDecks(), have = ownedByGroup(owned);
    return {generated: D.generated, formats: D.formats, decks: D.decks.map(d => Object.assign(deckHead(d), deckStatus(D, d, have)))};
  },
  // the decks a card is played in: {total (decks in the lists), have (your copies of it, any printing), formats,
  // decks: [{...deck, k: how many copies it plays}]}
  decksWith: async ({id, owned}) => {
    const D = await loadDecks(), r = byId.get(+id);
    if (r == null) return null;
    const g = groupOf[C.cards.name[r]], names = new Set(), gs = new Set([g]);
    D.groups.forEach((l, n) => { if (l.includes(g)) { names.add(n); for (const x of l) gs.add(x); } });
    const have = ownedByGroup(owned);
    let h = 0;
    for (const x of gs) h += have.get(x) || 0;
    const decks = [];
    if (names.size) for (const d of D.decks) {
      let k = 0;
      for (const list of [d.main, d.extra]) for (let i = 0; i + 1 < list.length; i += 2) if (names.has(list[i])) k += list[i + 1];
      if (k) decks.push(Object.assign(deckHead(d), {k}));
    }
    return {total: D.decks.length, have: h, formats: D.formats, decks};
  },
  // one tournament deck, card by card: {deck, format, cards}; null when there's no such deck (the lists changed)
  deck: async ({key, owned}) => {
    const D = await loadDecks(), have = ownedByGroup(owned), at = D.keys.get(key);
    if (at == null) return null;
    const d = D.decks[at];
    return {deck: Object.assign(deckHead(d), deckStatus(D, d, have)), format: D.formats[d.f], generated: D.generated, cards: deckCards(D, d, have)};
  },
  // a deck list you pasted in, card by card (listDeck above)
  listDeck,
  match,
  market,
  setMarket,
  load,
  sets,
  search,
  products: ({ids}) => ids.map(id => byId.has(id) ? product(byId.get(id)) : null),
  // a checklist built from rules (rules.js describes them): {items, total, cards}
  rules: ({numbers = "", words = "", rarities = []}) => {
    const c = C.cards, rows = new Set(), rar = new Set(rarities || []);
    for (const n of numbersIn(numbers)) for (const r of byNum.get(numKey(n)) || []) rows.add(r);
    // (words: in the card's name, or what TCGplayer adds to it: "Borderless", "Serial Numbered", "Surge Foil")
    const w = String(words || "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter(Boolean);
    if (w.length) {
      const full = C.names.map(nm => " " + String(nm).toLowerCase().replace(/[^a-z0-9 ]+/g, " ") + " ");
      for (let r = 0; r < c.id.length; r++) { const nm = full[c.name[r]]; if (w.every(x => nm.includes(x))) rows.add(r); }
    }
    if (!rows.size && !w.length && !String(numbers || "").trim() && rar.size) for (let r = 0; r < c.id.length; r++) rows.add(r);
    const out = [...rows].filter(r => (c.kind[r] & 3) !== 1 && (!rar.size || rar.has(C.rarities[c.rar[r]])));
    out.sort((a, b) => String(C.sets[c.set[a]][3] || "9").localeCompare(String(C.sets[c.set[b]][3] || "9")) || c.set[a] - c.set[b] || binderOrder(a, b));
    return {items: out.slice(0, RULE_CAP).map(product), total: out.length, cards: new Set(out.map(r => groupOf[c.name[r]])).size};
  },
  // the rarities there are, the commonest first: [[rarity, printings]]
  rarities: () => {
    const c = C.cards, n = new Map();
    for (let r = 0; r < c.id.length; r++) if ((c.kind[r] & 3) !== 1) { const x = C.rarities[c.rar[r]]; if (x) n.set(x, (n.get(x) || 0) + 1); }
    return [...n].sort((a, b) => b[1] - a[1]);
  },
  // a set's printings in binder order; with extras (the ids of sets that belong with it), theirs after its own, each
  // marked with the set it's from (linked: true)
  set: ({i, extras}) => {
    const own = (bySet[i] || []).map(product);
    if (!extras || !extras.length) return own;
    const at = new Map(C.sets.map((s, k) => [s[0], k])), more = [];
    for (const id of extras) { const k = at.get(id); if (k != null && k !== i) for (const r of bySet[k] || []) more.push(Object.assign(product(r), {linked: true})); }
    return own.concat(more);
  },
  printings: ({id}) => { const r = byId.get(id); return r == null ? [] : byName[groupOf[C.cards.name[r]]].map(product); },
  // all printings of these card names (a checklist of a card in every printing)
  named: ({ids}) => { const out = new Set(); for (const id of ids) { const r = byId.get(id); if (r != null) byName[groupOf[C.cards.name[r]]].forEach(x => out.add(x)); } return [...out].map(product); }
};
self.onmessage = async e => {
  const {id, type, args} = e.data;
  try {
    if (type !== "load" && !C) throw new Error("not loaded");
    self.postMessage({id, result: await handlers[type](args || {})});
  } catch (err) {
    self.postMessage({id, error: String(err && err.message || err)});
  }
};
