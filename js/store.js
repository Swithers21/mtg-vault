// Everything you keep, on this device (IndexedDB), and in memory while the app is open.
//   items  copies of cards you have: {id, pid (TCGplayer printing), ed (Normal, Foil...), cond, qty, paid (each), place,
//          stock (true: for sale in the shop), note, added, mod}
//   lists  master sets and checklists: {id, kind: "set", setId (TCGplayer's), tokens, extra: [pids], skip: [pids]}
//          or {id, kind: "custom", name, pids: [...]}
//   wants  cards you're after: {id, pid, target (price), note}
//   sales  what the shop sold: {id, date, pid, name, qty, price (each), fees, cost (each), channel, order, ref}
//   photos your own photos of cards (photos.js): {id: "ph" + pid, pid, v (which picture), file (its copy in your Drive)}
//          kept, with the pictures themselves ("pics": {id, v, blob}), in a database of their own
//   breaks boxes and packs you opened (screens/opening.js): {id, pid (what was opened), name, packsIn, opened, paid
//          (for it all), mode ("packs": pack by pack, or "all"), place (where the pulls go), from {place, stock}, market
//          (its price then), started, done, pulls: [{id, pid, ed, qty, pack, item (the copy it went into)}], left}
//   decks  your own deck lists (screens/decks.js): {id, name, format, text (the list as pasted), added}
// A removed record stays as {id, gone: true, mod} so another device can learn it went (sync).
import {useState, useEffect} from "./ui.js";

const DB_NAME = "mtgvault", STORES = ["items", "lists", "wants", "sales", "photos", "breaks", "decks"];
const DB_VERSION = 1;
const PHOTO_DB = "mtgvault-photos";   // (photos: a database of their own, so nothing else has to change for them)
export const db = {items: [], lists: [], wants: [], sales: [], photos: [], breaks: [], decks: [], settings: {}, worth: {}, loaded: false};
// removed records ({id, gone: true, mod}), kept so the other device learns they went (sync.js); a few months, then let go
const gone = Object.fromEntries(STORES.map(s => [s, new Map()]));
const GONE_KEEP = 120 * 864e5;
export const STORE_NAMES = STORES;
let idb = null, pdb = null, version = 0;
const home = s => s === "photos" ? pdb : idb;
const subs = new Set();
export const subscribe = f => { subs.add(f); return () => subs.delete(f); };
const changed = () => { version++; subs.forEach(f => f()); };
export const nudge = changed;   // (nothing here changed, but what's shown did: a photo's picture arrived)
export function useDb() {
  const [, force] = useState(0);
  const seen = version;   // (anything that changed between drawing and listening: drawn again)
  useEffect(() => { const off = subscribe(() => force(v => v + 1)); if (version !== seen) force(v => v + 1); return off; }, []);
  return db;
}

const req = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
function openDb(name, stores, version) {
  return new Promise((res, rej) => {
    const r = indexedDB.open(name, version || 1);
    r.onupgradeneeded = () => {
      for (const s of stores) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s, {keyPath: s === "meta" ? "k" : "id"});
    };
    r.onsuccess = () => { r.result.onversionchange = () => r.result.close(); res(r.result); };
    r.onerror = () => rej(r.error);
  });
}
const old = () => Date.now() - GONE_KEEP;
function takeLoaded(s, recs) {
  db[s] = recs.filter(x => !x.gone);
  for (const x of recs) if (x.gone && x.mod > old()) gone[s].set(x.id, x);
}
export async function load() {
  const main = STORES.filter(s => s !== "photos");
  try {
    idb = await openDb(DB_NAME, [...main, "meta"], DB_VERSION);
    const tx = idb.transaction([...main, "meta"]);
    const [lists, meta] = await Promise.all([Promise.all(main.map(s => req(tx.objectStore(s).getAll()))), req(tx.objectStore("meta").getAll())]);
    main.forEach((s, i) => takeLoaded(s, lists[i]));
    for (const m of meta) if (m.k === "settings") db.settings = m.v || {}; else if (m.k === "worth") db.worth = m.v || {};
  } catch (e) {
    // (private browsing on some phones: works for this visit only)
    console.warn("MTG Vault: saving is off on this device", e);
  }
  try {
    pdb = await openDb(PHOTO_DB, ["photos", "pics"]);
    takeLoaded("photos", await req(pdb.transaction("photos").objectStore("photos").getAll()));
  } catch (e) { console.warn("MTG Vault: your photos aren't kept on this device", e); }
  db.loaded = true;
  changed();
}
// the pictures of your own photos, on this device: {id, v, blob}
export async function picsAll() { try { return pdb ? await req(pdb.transaction("pics").objectStore("pics").getAll()) : []; } catch (e) { return []; } }
export function picKeep(pic) { if (pdb) try { pdb.transaction("pics", "readwrite").objectStore("pics").put(pic); } catch (e) { console.warn("MTG Vault: couldn't keep a photo", e); } }
export function picDrop(id) { if (pdb) try { pdb.transaction("pics", "readwrite").objectStore("pics").delete(id); } catch (e) { /* (gone already) */ } }
function write(store, recs) {
  const d = home(store);
  if (!d) return;
  try {
    const tx = d.transaction(store, "readwrite"), os = tx.objectStore(store);
    for (const r of recs) os.put(r);
  } catch (e) { console.warn("MTG Vault: couldn't save", e); }
}
// Adds or changes records; returns an Undo
export function put(store, recs) {
  recs = Array.isArray(recs) ? recs : [recs];
  const list = db[store], before = recs.map(r => list.find(x => x.id === r.id) || null), now = Date.now();
  const saved = recs.map(r => Object.assign({}, r, {mod: now}));
  const ids = new Set(saved.map(r => r.id));
  db[store] = list.filter(x => !ids.has(x.id)).concat(saved);
  for (const id of ids) gone[store].delete(id);
  write(store, saved);
  changed();
  edits.forEach(f => f());
  return () => {
    const t = Date.now();
    const back = saved.map((r, i) => before[i] ? Object.assign({}, before[i], {mod: t}) : {id: r.id, gone: true, mod: t});
    db[store] = db[store].filter(x => !ids.has(x.id)).concat(back.filter(x => !x.gone));
    for (const x of back) if (x.gone) gone[store].set(x.id, x);
    write(store, back);
    changed();
    edits.forEach(f => f());
  };
}
// Removes records; returns an Undo
export function remove(store, ids) {
  ids = new Set(Array.isArray(ids) ? ids : [ids]);
  const went = db[store].filter(x => ids.has(x.id)), now = Date.now();
  db[store] = db[store].filter(x => !ids.has(x.id));
  const marks = went.map(x => ({id: x.id, gone: true, mod: now}));
  for (const m of marks) gone[store].set(m.id, m);
  write(store, marks);
  changed();
  edits.forEach(f => f());
  return () => put(store, went);
}
function writeMeta(k, v) { if (!idb) return; try { idb.transaction("meta", "readwrite").objectStore("meta").put({k, v}); } catch (e) { /* (saving off) */ } }
export function setSetting(k, v) {
  const shared = SHARED.includes(k);
  db.settings = Object.assign({}, db.settings, {[k]: v}, shared ? {[k + "Mod"]: Date.now()} : {});
  writeMeta("settings", db.settings);
  changed();
  if (shared) edits.forEach(f => f());
}
// the collection's value each day it was opened (for the line under the total)
export function noteWorth(day, value) {
  if (db.worth[day] === value) return;
  const w = Object.assign({}, db.worth, {[day]: value});
  const days = Object.keys(w).sort();
  while (days.length > 400) delete w[days.shift()];
  db.worth = w;
  writeMeta("worth", w);
}

// the days another device noted the collection's value that this one didn't: kept (each device notes the days it's
// opened, so the line has every day either was)
const DAY = /^\d{4}-\d\d-\d\d$/;
export function takeInWorth(w) {
  if (!w || typeof w !== "object") return;
  let add = null;
  for (const [d, v] of Object.entries(w)) if (DAY.test(d) && typeof v === "number" && isFinite(v) && db.worth[d] == null) (add = add || {})[d] = v;
  if (!add) return;
  const all = Object.assign({}, db.worth, add), days = Object.keys(all).sort();
  while (days.length > 400) delete all[days.shift()];
  db.worth = all;
  writeMeta("worth", all);
  changed();
}
// (a day this device noted that the other's copy hasn't got)
export const worthNewerHere = w => Object.keys(db.worth).some(d => !w || typeof w !== "object" || w[d] == null);

// ---------- for sync.js ----------
// everything in a store, removals included
export const everything = store => db[store].concat([...gone[store].values()]);
// records from another device that are newer than this one's: kept (quietly: no new times)
export function takeIn(store, recs) {
  if (!recs.length) return;
  const ids = new Set(recs.map(r => r.id));
  db[store] = db[store].filter(x => !ids.has(x.id)).concat(recs.filter(r => !r.gone));
  for (const r of recs) { if (r.gone) gone[store].set(r.id, r); else gone[store].delete(r.id); }
  write(store, recs);
  changed();
}
// settings both devices share, each with when it last changed (the newer one wins): the shop's fees, how many copies of
// a card you keep (screens/spares.js), and the sets you've seen (screens/sets.js: new sets)
const SHARED = ["fees", "keep", "setsSeen", "wrongPhotos"];
export const sharedSettings = () => {
  const o = {};
  for (const k of SHARED) { o[k] = db.settings[k]; o[k + "Mod"] = db.settings[k + "Mod"] || 0; }
  return o;
};
export function takeInSettings(s) {
  if (!s) return;
  let next = null;
  for (const k of SHARED) if (s[k] && (s[k + "Mod"] || 0) > (db.settings[k + "Mod"] || 0)) next = Object.assign(next || Object.assign({}, db.settings), {[k]: s[k], [k + "Mod"]: s[k + "Mod"]});
  if (next) { db.settings = next; writeMeta("settings", db.settings); changed(); }
}
// (changed here since that copy of them: they need sending)
export const newerHere = s => SHARED.some(k => (db.settings[k + "Mod"] || 0) > ((s || {})[k + "Mod"] || 0));
// (something changed here: sync.js listens, to send it along)
const edits = new Set();
export const onEdit = f => { edits.add(f); return () => edits.delete(f); };
