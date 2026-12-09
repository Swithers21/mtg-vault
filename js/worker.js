// Card Vault's card data, in the background: every Yu-Gi-Oh! printing TCGplayer sells and today's prices (made each
// night by next/tools/build_data.py), and every Japanese and Korean printing with its price in dollars (ocg.json and
// ocg-prices.json, build_ocg.py: the old Card Vault's nightly lists). Reading and searching ~110,000 printings happens here, so the
// screen never waits.
// Asked by data.js: {id, type, args} -> {id, result} or {id, error}.

let C = null;            // the catalog (columns), once loaded
let P = new Map();       // product id -> its prices
let EDS = [], HISTORY = {}, GENERATED = null;
let byId = new Map();    // product id -> row
let bySet = [];          // set -> rows, in card-number order
let byNum = new Map();   // "cori:1" -> rows
let names = [];          // lowercased names, for searching
let byName = [];         // name -> rows
let setCodes = new Map();
let tagOf = null;        // row -> 0, or 1 a token, 2 a field center card
let linked = [];         // set -> rows filed elsewhere that belong with it (its field centers, an old set's promos)
let homeOf = new Map();  // such a row -> the set it belongs with
let twinOf = new Map();  // a European print's row (build_data.py: MRD-E065) -> its North American card's
// photos for printings TCGplayer has none of (photosFor): a card's name -> its printings with a photo; a sealed
// product's name without its print run ("[1st Edition]") -> those with a photo
let photoKeyOf = null, sealedKeyOf = null, cardPhotos = new Map(), sealedPhotos = new Map();
// Japanese and Korean printings (ocg.json), after TCGplayer's: each row's language (0 English, 1 Japanese, 2 Korean),
// its Japanese name and its photo ("b:<BIGWEB's>", "s:<scan file>", "u:<address>"; an English token's or field center
// card's scan too, SIM: a similar one); and the Japanese names to search
let LANG = new Uint8Array(0), JA = [], PIC = [], jaNames = [], SIM = new Uint8Array(0);
const LANGS = ["English", "Japanese", "Korean"];

const KIND = ["card", "sealed", "token"];
const TAGS = [undefined, "token", "center"];
// a token by its name, "Token: Joey and Red-Eyes Black Dragon", "Sky Striker Ace Token", "Token (Yusei)"; not a card
// about tokens, "Token Stampede"
const TOKEN_NAME = /^(?:art )?token\s*(?::|\(|$)|\btoken(?:\s*\([^()]*\))*$/i;
const CENTER_NAME = /\bfield center\b/i;
// a card's name without the rarity TCGplayer adds to it, "Dark Magician (Quarter Century Secret Rare)": a card's
// printings in every rarity group under one name (the same words as ui.js's cleanName)
const RARITY_WORDS = /\s*\((?:[^()]*\b(?:rare|common|parallel|starfoil|shatterfoil|mosaic|duel terminal|short print|platinum|prismatic|starlight|ghost|collector's|ultimate|gold|secret|ultra|super)\b[^()]*)\)/gi;
const clean = name => String(name || "").replace(RARITY_WORDS, "").replace(/\s{2,}/g, " ").trim();
let groupOf = [];        // name -> its group (the same card, any rarity)
let cleanNames = null;   // the groups' names, lowercased
let groupAt = new Map(); // a lowercased name -> its group
const base = new URL("../data/", self.location.href);

async function getJSON(name, v) {
  const r = await fetch(new URL(name + (v ? "?v=" + v : ""), base), {cache: v ? "force-cache" : "no-store"});
  if (!r.ok) throw new Error(name + ": " + r.status);
  return r.json();
}
// a card number's key: "CORI-EN001" -> "cori:1"; letters after the region code are part of it, "BETB-ENSP1" (a
// Premiere promo) -> "betb:sp1", "SS02-ENA01" -> "ss02:a1"
const numKey = (num) => {
  const m = /^([A-Z0-9]+)-([A-Z]*?)(\d+)([A-Z]?)$/i.exec(String(num || "").trim());
  if (!m) return "";
  const letters = m[2].toLowerCase();
  return m[1].toLowerCase() + ":" + (letters.length > 2 ? letters.slice(2) : "") + (+m[3]) + m[4].toLowerCase();
};

async function load({known}) {
  let v = null;
  try { v = await getJSON("version.json"); } catch (e) { v = known || null; }   // (offline: the last copy kept)
  if (!v) throw new Error("No card data yet");
  const [cat, pr, ocg, ocgPr, scans] = await Promise.all([getJSON("catalog.json", v.catalog), getJSON("prices.json", v.prices),
    // (the Japanese and Korean cards and their prices, and the scans of English tokens and field center cards: without
    // them if they don't come)
    v.ocg ? getJSON("ocg.json", v.ocg).catch(() => null) : null, v.ocg && v.ocgPrices ? getJSON("ocg-prices.json", v.ocgPrices).catch(() => null) : null,
    v.scans ? getJSON("scans.json", v.scans).catch(() => null) : null]);
  C = cat; SETS = null; MARKET = null; VERSION = v; DECKS = null; decksP = null; EDS = pr.editions.slice(); HISTORY = pr.history || {}; GENERATED = pr.generated;
  P = new Map();
  pr.prices.id.forEach((id, i) => P.set(id, pr.prices.p[i]));
  LANG = new Uint8Array(C.cards.id.length); JA = []; PIC = [];
  if (ocg && ocg.cards) addOcg(ocg, ocgPr);
  const c = C.cards, n = c.id.length;
  // (names grouped by the card: the same name once its rarity is taken off)
  const groups = groupAt = new Map();
  cleanNames = [];
  groupOf = C.names.map(nm => { const k = clean(nm).toLowerCase(); if (!groups.has(k)) { groups.set(k, cleanNames.length); cleanNames.push(k); } return groups.get(k); });
  byId = new Map(); bySet = C.sets.map(() => []); byNum = new Map(); byName = cleanNames.map(() => []);
  const nameTag = C.names.map(nm => CENTER_NAME.test(nm) ? 2 : TOKEN_NAME.test(nm) ? 1 : 0);
  tagOf = new Uint8Array(n);
  for (let r = 0; r < n; r++) {
    byId.set(c.id[r], r);
    bySet[c.set[r]].push(r);
    byName[groupOf[c.name[r]]].push(r);
    const k = numKey(c.num[r]);
    if (k) { const l = byNum.get(k); if (l) l.push(r); else byNum.set(k, [r]); }
    if ((c.kind[r] & 3) !== 1) tagOf[r] = nameTag[c.name[r]] || ((c.kind[r] & 3) === 2 || /^TKN\d*-/i.test(c.num[r] || "") ? 1 : 0);
  }
  const at = new Map(C.sets.map((s, i) => [String(s[0]), i]));
  linked = C.sets.map(() => []); homeOf = new Map();
  for (const [gid, ids] of Object.entries(C.links || {})) {
    const i = at.get(gid);
    if (i != null) for (const id of ids) if (byId.has(id)) { linked[i].push(byId.get(id)); homeOf.set(byId.get(id), i); }
  }
  twinOf = new Map();
  for (const [t, na] of Object.entries(C.twins || {})) if (byId.has(+t) && byId.has(na)) twinOf.set(byId.get(+t), byId.get(na));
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
  for (const rows of linked) rows.sort(binderOrder);
  names = cleanNames.map(s => s.replace(/[^a-z0-9 ]+/g, " "));
  // (a set's code: its sets, English, Japanese and Korean, which can share one: "PHNI")
  setCodes = new Map();
  C.sets.forEach((s, i) => { const k = String(s[2] || "").toLowerCase(), l = setCodes.get(k); if (l) l.push(i); else setCodes.set(k, [i]); });
  jaNames = JA.map(t => t ? jaKey(t) : "");
  // (Yugipedia's scans of English tokens and field center cards: shown where TCGplayer has no photo, or its photo is
  // marked wrong; one found by name is a similar photo)
  if (PIC.length < n) PIC = PIC.concat(new Array(n - PIC.length).fill(""));
  SIM = new Uint8Array(n);
  if (scans && scans.scans) for (const [pid, sc] of Object.entries(scans.scans)) {
    const r = byId.get(+pid);
    if (r != null && !LANG[r] && sc && sc[0]) { PIC[r] = "s:" + sc[0]; SIM[r] = sc[1] ? 1 : 0; }
  }
  return {version: v, generated: GENERATED, history: HISTORY, sets: C.sets.length, printings: n};
}
const langOfSet = i => C.sets[i][6] === "ja" ? 1 : C.sets[i][6] === "ko" ? 2 : 0;
// the Japanese and Korean printings put after TCGplayer's: their sets, names, rarities, and prices under the "Japanese"
// and "Korean" editions; no TCGplayer photo (+4), a photo of their own instead
function addOcg(o, pr) {
  const c = C.cards, setBase = C.sets.length, nameBase = C.names.length, from = c.id.length;
  for (const st of o.sets) C.sets.push([st[0], st[1], st[2], st[3], st[4], st[5] || 0, st[6], st[7]]);
  for (const nm of o.names) C.names.push(nm);
  const rarAt = new Map(C.rarities.map((r, i) => [r, i]));
  const rar = o.rarities.map(r => { if (!rarAt.has(r)) { rarAt.set(r, C.rarities.length); C.rarities.push(r); } return rarAt.get(r); });
  const edAt = pr ? pr.editions.map(e => { const i = EDS.indexOf(e); if (i >= 0) return i; EDS.push(e); return EDS.length - 1; }) : [];
  const k = o.cards, n = k.id.length;
  for (let i = 0; i < n; i++) {
    c.id.push(k.id[i]); c.set.push(setBase + k.set[i]); c.name.push(nameBase + k.name[i]); c.num.push(k.num[i]); c.rar.push(rar[k.rar[i]]); c.kind.push(4);
  }
  const lang = new Uint8Array(from + n);
  lang.set(LANG);
  for (let i = 0; i < n; i++) lang[from + i] = o.sets[k.set[i]][6] === "ko" ? 2 : 1;
  LANG = lang;
  JA = new Array(from).fill(null).concat(k.ja.map(j => j >= 0 ? o.ja[j] : null));
  PIC = new Array(from).fill("").concat(k.pic);
  if (pr) pr.prices.id.forEach((id, i) => { const p = pr.prices.p[i].slice(); for (let j = 0; j + 6 <= p.length; j += 6) p[j] = edAt[p[j]]; P.set(id, p); });
}
// a Japanese name, for searching: its full-width letters and kana made plain, no spaces or dots between words
const jaKey = t => String(t || "").normalize("NFKC").toLowerCase().replace(/[\s・･·]+/g, "");
// a Japanese or Korean printing's own photo: BIGWEB's (its photos live at one address pattern), Yugipedia's scan of it
// (kept with the website, in card-scans/), or the address it came with
function picUrl(ref) {
  if (!ref) return undefined;
  if (ref.startsWith("b:")) { const n = ref.slice(2), z = n.padStart(8, "0"); return "https://image.bigweb.co.jp/new/imgc/" + z.slice(0, 3) + "/" + z.slice(3, 6) + "/" + n + ".jpg"; }
  if (ref.startsWith("s:")) return new URL("../../card-scans/" + ref.slice(2), self.location.href).href;
  if (ref.startsWith("u:")) return ref.slice(2);
  return undefined;
}
function cmpNum(a, b) {
  const x = /(\d+)\D*$/.exec(a || ""), y = /(\d+)\D*$/.exec(b || "");
  if (x && y && +x[1] !== +y[1]) return +x[1] - +y[1];
  return String(a).localeCompare(String(b));
}
// ---------- photos for printings TCGplayer has none of, as the old Card Vault did ----------
// a card's plain name as a key: "X (Starlight Rare) (Extended Art)" is X, letters and digits only. (The site keeps a
// copy of a card's picture as card-images/<this>.jpg, for cards no printing of which TCGplayer has photographed.)
function photoKey(name) {
  let s = String(name || "").trim(), t;
  while ((t = s.replace(/\s*\([^()]*\)\s*$/, "").trim()) !== s) s = t;
  return s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, "");
}
// up to two other products whose photo can stand in for a printing's: the same card's other printings (the same rarity
// first), or a sealed product's other print runs (the same set first). Not for a token or a field center: one with the
// same name is another picture ("Token: Yugi" from a tin), and the card a token names isn't the token.
function photosFor(r) {
  const c = C.cards, sealed = (c.kind[r] & 3) === 1;
  if (!sealed && tagOf[r]) return [];
  const rows = (sealed ? sealedPhotos.get(sealedKeyOf[c.name[r]]) : cardPhotos.get(photoKeyOf[c.name[r]])) || [];
  const near = x => sealed ? (c.set[x] === c.set[r] ? 1 : 0) : (c.rar[x] === c.rar[r] ? 1 : 0);
  return rows.filter(x => x !== r).sort((a, b) => near(b) - near(a)).slice(0, 2).map(x => c.id[x]);
}

// card numbers written out, one by one: "BLMM-EN001-010, L5DD-ENS01 to ENS06, MZMU-EN058" (a range: from one number
// to another in the same set; the "BLMM-" of the second may be left off)
const RULE_CAP = 3000, RANGE_CAP = 500;
function numbersIn(text) {
  const out = [], t = String(text || "").replace(/[\u2010-\u2015]/g, "-");
  const re = /([A-Z0-9]+)-([A-Z]*?)(\d+)([A-Z]?)(?:\s*(?:-|\bto\b)\s*(?:\1-)?([A-Z]*?)(\d+)([A-Z]?)(?![A-Z0-9-]))?/gi;
  let m;
  while ((m = re.exec(t))) {
    const [, code, letters, from, tail, , to] = m;
    if (to == null) { out.push(code + "-" + letters + from + tail); continue; }
    const a = +from, b = +to;
    for (let n = Math.min(a, b), k = 0; n <= Math.max(a, b) && k < RANGE_CAP; n++, k++) out.push(code + "-" + letters + String(n).padStart(from.length, "0"));
  }
  return out;
}

// where a printing goes in a master set's binder: the set's cards in number order (within a number, the commoner
// rarity first), then its promos ("BETB-ENSP1"), then its tokens, then its field center cards; sealed products last
function placeOf(r) {
  const c = C.cards;
  if ((c.kind[r] & 3) === 1) return 9;
  if (tagOf[r]) return 1 + tagOf[r];
  // (its set's own numbering: "CORI-EN001" in CORI; "MRD-E065" in MRD-E, a code with its region in it)
  const num = String(c.num[r] || ""), code = String(C.sets[c.set[r]][2] || ""), U = num.toUpperCase(), K = code.toUpperCase();
  const rest = code && U.startsWith(K) ? U.slice(K.length) : null;
  return !num || (rest != null && (/^-[A-Z]{0,2}\d+[A-Z]?$/.test(rest) || (/-[A-Z]$/.test(K) && /^\d+[A-Z]?$/.test(rest)))) ? 0 : 1;
}
function binderOrder(a, b) {
  const c = C.cards;
  return placeOf(a) - placeOf(b) || cmpNum(c.num[a], c.num[b]) || c.rar[a] - c.rar[b];
}
function product(r) {
  const c = C.cards, id = c.id[r], s = C.sets[c.set[r]], k = c.kind[r];
  const prices = {}, raw = P.get(id);
  if (raw) for (let i = 0; i + 6 <= raw.length; i += 6) prices[EDS[raw[i]]] = {m: raw[i + 1], low: raw[i + 2], d1: raw[i + 3], d7: raw[i + 4], d30: raw[i + 5]};
  const out = {id, set: c.set[r], setId: s[0], setName: s[1], setCode: s[2], setDate: s[3], name: C.names[c.name[r]], number: c.num[r],
    rarity: C.rarities[c.rar[r]], kind: KIND[k & 3], tag: TAGS[tagOf[r]], goesWith: homeOf.has(r) ? C.sets[homeOf.get(r)][1] : undefined,
    goesWithDate: homeOf.has(r) ? C.sets[homeOf.get(r)][3] : undefined,
    noPhoto: !!(k & 4), prices, lang: LANGS[LANG[r] || 0]};
  // (a Japanese or Korean printing's Japanese name; a photo of its own: a Japanese or Korean printing's, or Yugipedia's
  // scan of an English token or field center card, maybe a similar one)
  if (LANG[r] && JA[r]) out.ja = JA[r];
  if (PIC[r]) { out.pic = picUrl(PIC[r]); if (SIM[r]) out.picSimilar = true; }
  // (no TCGplayer photo: others to show, then the copy of the card's picture kept with the site; a European print: its
  // North American card's first)
  // (a card's other printings' photos, after its own: for when its TCGplayer photo is marked wrong, or doesn't load)
  if (!(k & 4) && (k & 3) !== 1 && !tagOf[r]) { const a = photosFor(r); if (a.length) out.alt = a; }
  if (k & 4) {
    out.alt = photosFor(r);
    if (twinOf.has(r)) { const na = twinOf.get(r); if (!(c.kind[na] & 4)) out.alt = [c.id[na]].concat(out.alt.filter(x => x !== c.id[na])); }
    if (!out.alt.length && (k & 3) !== 1) out.pkey = photoKeyOf[c.name[r]];
  }
  // (a European print: which card its photo and price are; TCGplayer doesn't list European prints)
  if (twinOf.has(r)) { out.twinOf = c.id[twinOf.get(r)]; out.twinNumber = c.num[twinOf.get(r)]; }
  return out;
}
let SETS = null;
function sets() {
  return SETS || (SETS = C.sets.map((s, i) => ({i, id: s[0], name: s[1], code: s[2], date: s[3], cards: s[4], sealed: s[5], lang: s[6] === "ja" ? "Japanese" : s[6] === "ko" ? "Korean" : "English"})));
}
// the words that ask for a language: "dark magician japanese", "blue-eyes kr"
const LANG_WORDS = {english: 0, en: 0, japanese: 1, jp: 1, ja: 1, ocg: 1, korean: 2, kr: 2, ko: 2};
function search({q, limit = 80, cards = false}) {
  q = String(q || "").trim().toLowerCase();
  if (!q) return {sets: [], items: []};
  // (a language asked for, as a word on its own, with something else to look for: only that language's printings)
  let only = null;
  const ws = q.split(/\s+/);
  if (ws.length > 1) { const k = ws.findIndex(w => w in LANG_WORDS); if (k >= 0) { only = LANG_WORDS[ws[k]]; ws.splice(k, 1); q = ws.join(" "); } }
  const out = [], seen = new Set(), add = r => { if (!seen.has(r) && (!cards || (C.cards.kind[r] & 3) !== 1) && (only == null || LANG[r] === only)) { seen.add(r); out.push(r); } };
  // a Japanese name: "ブラック・マジシャン", "青眼"
  if (/[^\x00-\x7f]/.test(q)) {
    const t = jaKey(q);
    if (t) for (let r = 0; r < jaNames.length && out.length < limit * 3; r++) if (jaNames[r] && jaNames[r].includes(t)) add(r);
  }
  // a card number: "CORI-EN001", "cori001", "cori 1", "ra03-en001", "BETB-ENSP1", "betb sp1" (every way of splitting
  // the set's code from the card's number is tried: set codes can end in digits, like RA03)
  const flat = q.replace(/\s+/g, " "), byNumber = [];
  for (let k = 2; k <= Math.min(5, flat.length - 1); k++) {
    const code = flat.slice(0, k);
    if (!/^[a-z0-9]+$/.test(code)) break;
    const m = /^[\s-]*([a-z]*)\s*(\d{1,3})([a-z]?)$/.exec(flat.slice(k));
    if (!m) continue;
    // (the letters before the number: a region, "en"; a section, "sp"; or both, "ensp")
    const L = m[1], tail = (+m[2]) + m[3];
    for (const sec of L.length > 2 ? [L.slice(2), L] : L ? [L, ""] : [""]) byNumber.push(...(byNum.get(code + ":" + sec + tail) || []));
  }
  // (the printing with just the number typed first: "MRD-E065" before MRD-065 and MRD-EN065)
  const bare = s => String(s || "").toLowerCase().replace(/[\s-]+/g, ""), typed = bare(flat);
  byNumber.sort((a, b) => (bare(C.cards.num[b]) === typed) - (bare(C.cards.num[a]) === typed)).forEach(add);
  // a set code: its sets
  const matchSets = [];
  for (const [code, is] of setCodes) if (code && (code === q || (q.length >= 3 && code.startsWith(q)))) for (const i of is) if (only == null || langOfSet(i) === only) matchSets.push(i);
  // names: every word somewhere in the name; starting with what's typed first
  // ("card" left out: a field center card is a "Field Center Token" on TCGplayer)
  let words = q.replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter(Boolean);
  if (words.some(w => w !== "card" && w !== "cards")) words = words.filter(w => w !== "card" && w !== "cards");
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
      // (newest printings first: sets are kept newest first)
      byName[i].slice().sort((a, b) => C.cards.set[a] - C.cards.set[b]).forEach(add);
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
    // (of several printings with that number or name: the one with that rarity; any, when the file gives none)
    const pick = rows => {
      if (!rows || !rows.length) return null;
      const cards = rows.filter(r => (c.kind[r] & 3) !== 1), pool = cards.length ? cards : rows;
      if (!want) return c.id[pool[0]];
      const same = pool.filter(r => rarOf(r) === want);
      if (same.length) return c.id[same[0]];
      const close = pool.filter(r => rarOf(r) && (rarOf(r).includes(want) || want.includes(rarOf(r))));
      return close.length ? c.id[close[0]] : pool.length === 1 ? c.id[pool[0]] : null;
    };
    const k = numKey(x.number);
    if (k && byNum.has(k)) { const p = pick(byNum.get(k)); if (p != null) return p; }
    const nm = clean(x.name).toLowerCase();
    if (!nm) return null;
    const g = groupAt.get(nm);
    if (g == null) return null;
    let rows2 = byName[g];
    const set = String(x.set || "").toLowerCase();
    if (set) { const inSet = rows2.filter(r => String(C.sets[c.set[r]][1]).toLowerCase() === set); if (inSet.length) rows2 = inSet; }
    return pick(rows2);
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
// a sealed product's kind, from its name: pack, box, case, or other (tuck box, tin, deck...)
const sealedKind = name => /\bcase\b/i.test(name) ? "case" : /sleeved/i.test(name) ? "sleeved" : /booster box|\bdisplay\b/i.test(name) ? "box"
  : /booster pack|\bpack\b/i.test(name) && !/mega pack|bundle|blister/i.test(name) ? "pack" : "other";
let MARKET = null;
// every set with something to show: {i, id, name, code, date, box, pack, case (each {id, m}), sealed (how many), top {id, m}}
function market() {
  if (MARKET) return MARKET;
  const c = C.cards, out = C.sets.map((s, i) => ({i, id: s[0], name: s[1], code: s[2], date: s[3], box: null, pack: null, case: null, sealed: 0, top: null}));
  // (of two boxes, the 1st Edition one; else the dearer)
  const better = (cur, id, m, name) => {
    const first = /1st/i.test(name);
    if (!cur || (first && !cur.first)) return {id, m, first};
    if (!first && cur.first) return cur;
    return (m || 0) > (cur.m || 0) ? {id, m, first} : cur;
  };
  for (let r = 0; r < c.id.length; r++) {
    if (LANG[r]) continue;   // (TCGplayer's sets: the Japanese and Korean ones aren't in the market yet)
    const s = out[c.set[r]], kind = c.kind[r] & 3, id = c.id[r];
    if (kind === 1) {
      s.sealed++;
      const name = C.names[c.name[r]], k = sealedKind(name), m = topPrice(id);
      if (k === "box" || k === "pack" || k === "case") s[k] = better(s[k], id, m, name);
    } else if (kind === 0 && !tagOf[r]) {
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
    .sort((a, b) => order[a.sealedKind] - order[b.sealedKind] || /1st/i.test(b.name) - /1st/i.test(a.name) || (b.top || 0) - (a.top || 0));
  const chase = rows.filter(r => (c.kind[r] & 3) === 0 && !tagOf[r]).map(r => [r, topPrice(c.id[r])]).filter(x => x[1] != null)
    .sort((a, b) => b[1] - a[1]).slice(0, n).map(([r]) => product(r));
  return {sealed, chase};
}
// ---------- decks: tournament deck lists of every format (decks.json, made each night by build_decks.py) ----------
// A deck's cards come by name; your copies of a card, any printing in any rarity, count for it. Names are matched by
// their letters and digits (deckKey): YGOPRODeck's "Evil★Twin Ki-sikil" is TCGplayer's "Evil Twin Ki-sikil", its
// "K9-ØØ Lupis" TCGplayer's "K9-00 Lupis". A card with no English printing yet (an OCG deck's) matches nothing.
let VERSION = null, DECKS = null, decksP = null;
const GREEK = {"ø": "0", "ω": "omega", "α": "alpha", "β": "beta", "γ": "gamma", "δ": "delta", "∞": "infinity"};
const deckKey = name => photoKey(String(name || "").toLowerCase().replace(/[øωαβγδ∞]/g, ch => GREEK[ch]));
function loadDecks() {
  if (DECKS) return Promise.resolve(DECKS);
  if (!decksP) decksP = getJSON("decks.json", VERSION && VERSION.decks).then(raw => {
    if (!raw || !Array.isArray(raw.names) || !Array.isArray(raw.formats) || !Array.isArray(raw.decks)) throw new Error("not the deck lists");
    const c = C.cards, at = new Map();
    for (let g = 0; g < byName.length; g++) {
      if (!byName[g].some(r => (c.kind[r] & 3) !== 1 && !tagOf[r])) continue;
      const k = deckKey(cleanNames[g]);
      if (!k) continue;
      const l = at.get(k);
      if (l) l.push(g); else at.set(k, [g]);
    }
    const formats = raw.formats.map((f, i) => ({i, name: String(f[0]), kind: String(f[1] || "TCG"), date: String(f[2] || ""), popular: !!f[3], era: String(f[4] || ""), src: String(f[5] || ""), n: 0}));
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
    if (r == null || !(q > 0)) continue;
    const g = groupOf[C.cards.name[r]];
    n.set(g, (n.get(g) || 0) + q);
  }
  return n;
}
// a deck card's cheapest copy: {m (its lowest market price, any printing and edition), r (that printing: one with a
// photo if any is as cheap), at: the printing to show and buy} or null (no price, or no English printing)
function cheapest(D, n) {
  if (D.cheap.has(n)) return D.cheap.get(n);
  const c = C.cards;
  let best = null, show = null;
  for (const g of D.groups[n]) for (const r of byName[g]) {
    if ((c.kind[r] & 3) === 1 || tagOf[r]) continue;
    if (show == null || ((c.kind[show] & 4) && !(c.kind[r] & 4))) show = r;
    const raw = P.get(c.id[r]);
    if (!raw) continue;
    for (let i = 0; i + 6 <= raw.length; i += 6) {
      const v = raw[i + 1] != null ? raw[i + 1] : raw[i + 2];
      if (v != null && v > 0 && (!best || v < best.m || (v === best.m && (c.kind[best.r] & 4) && !(c.kind[r] & 4)))) best = {m: v, r};
    }
  }
  const out = best ? {m: best.m, r: best.r} : show != null ? {m: null, r: show} : null;
  D.cheap.set(n, out);
  return out;
}
// how much of a deck your cards make: {need, have, short (different cards missing), cost (to buy the rest at the
// cheapest copies), unpriced (missing copies with no price), foreign (missing copies with no English printing)}
function deckStatus(D, d, have) {
  let need = 0, got = 0, short = 0, cost = 0, unpriced = 0, foreign = 0;
  for (const list of [d.main, d.extra]) for (let i = 0; i + 1 < list.length; i += 2) {
    const n = list[i], k = list[i + 1];
    let h = 0;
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

const handlers = {
  // every card number there is ("CORI-EN001"), once each: for matching what the camera reads to a real one
  codes: () => {
    const out = new Set(), c = C.cards;
    // (only what's shaped like a code, a set's letters, a dash and the card's place: not "N/A" and the like)
    for (let r = 0; r < c.id.length; r++) if ((c.kind[r] & 3) !== 1 && c.num[r]) { const n = String(c.num[r]).toUpperCase(); if (/^[A-Z0-9]{2,5}-[A-Z0-9]{2,7}$/.test(n)) out.add(n); }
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
  // one deck, card by card: {deck, format, cards: [{name, n (how many it plays), have, extra, m (cheapest), p (the
  // printing to show), english}]}; null when there's no such deck (the lists changed)
  deck: async ({key, owned}) => {
    const D = await loadDecks(), have = ownedByGroup(owned), at = D.keys.get(key);
    if (at == null) return null;
    const d = D.decks[at], cards = [];
    for (const [list, extra] of [[d.main, false], [d.extra, true]]) for (let i = 0; i + 1 < list.length; i += 2) {
      const n = list[i], k = list[i + 1], gs = D.groups[n] || [];
      let h = 0;
      for (const g of gs) h += have.get(g) || 0;
      const ch = gs.length ? cheapest(D, n) : null;
      cards.push({name: D.names[n], n: k, have: Math.min(h, k), owned: h, extra, english: gs.length > 0, m: ch ? ch.m : null, p: ch ? product(ch.r) : null});
    }
    return {deck: Object.assign(deckHead(d), deckStatus(D, d, have)), format: D.formats[d.f], generated: D.generated, cards};
  },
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
    const w = String(words || "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter(Boolean);
    if (w.length) for (let g = 0; g < names.length; g++) if (w.every(x => names[g].includes(x))) for (const r of byName[g]) rows.add(r);
    // (just rarities: every printing in them)
    if (!rows.size && !w.length && !String(numbers || "").trim() && rar.size) for (let r = 0; r < c.id.length; r++) rows.add(r);
    const out = [...rows].filter(r => (c.kind[r] & 3) !== 1 && (!rar.size || rar.has(C.rarities[c.rar[r]])));
    // (oldest set first, then the binder order within it)
    out.sort((a, b) => String(C.sets[c.set[a]][3] || "9").localeCompare(String(C.sets[c.set[b]][3] || "9")) || c.set[a] - c.set[b] || binderOrder(a, b));
    return {items: out.slice(0, RULE_CAP).map(product), total: out.length, cards: new Set(out.map(r => groupOf[c.name[r]])).size};
  },
  // the rarities there are, the commonest first: [[rarity, printings]]
  rarities: () => {
    const c = C.cards, n = new Map();
    for (let r = 0; r < c.id.length; r++) if ((c.kind[r] & 3) !== 1) { const x = C.rarities[c.rar[r]]; if (x) n.set(x, (n.get(x) || 0) + 1); }
    return [...n].sort((a, b) => b[1] - a[1]);
  },
  // a set's printings in binder order, with the ones filed elsewhere that belong with it (linked: true)
  set: ({i}) => {
    const own = bySet[i] || [], more = linked[i] || [];
    const rows = more.length ? own.concat(more).sort(binderOrder) : own, extra = new Set(more);
    return rows.map(r => extra.has(r) ? Object.assign(product(r), {linked: true}) : product(r));
  },
  printings: ({id}) => { const r = byId.get(id); return r == null ? [] : byName[groupOf[C.cards.name[r]]].map(product); },
  // all printings of these card names (a checklist of a card in every rarity, the chibi cards say)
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
