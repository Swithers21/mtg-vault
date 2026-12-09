// Sync between your devices (the Duo and the PC), through one file in your Google Drive, "MTG Vault sync.json".
// MTG Vault can only see files it made itself there (Google's "drive.file" access). Each record (a copy of a card,
// a master set, a want, a sale) keeps the newest of the two devices' versions, and a removal on one device removes it
// on the other. Your own device always keeps its records, so a sync never loses anything. Your own photos of cards
// (photos.js) go across too, each as a small picture in a "MTG Vault photos" folder there.
// Signing in uses Card Vault's sign-in page (/card-vault/oauth.html, on the same site), so one Google sign-in serves Card
// Vault and MTG Vault both; each keeps its own file in your Drive.
// Google's sign-in lasts an hour; when it runs out, MTG Vault signs back in by itself (see "signing back in by itself").
import {useState, useEffect} from "./ui.js";
import {db, everything, takeIn, STORE_NAMES, sharedSettings, takeInSettings, newerHere, takeInWorth, worthNewerHere, onEdit} from "./store.js";
import {toSend, sent, toFetch, fetched, toTrash, trashDone} from "./photos.js";

const CLIENT_ID = "923006208047-15uv7rnc6a9srn2s8uqlbopfdr5hhuv5.apps.googleusercontent.com";   // (Card Vault's, from its config.js; not a secret)
const TOKEN_KEY = "cardvault.v2.gdriveToken", STATE_KEY = "cardvault.v2.gdriveState", PENDING_KEY = "cardvault.v2.gdrivePending";
const RETURN_KEY = "cardvault.v2.gdriveReturn";   // (where the sign-in page goes back to: here, not Card Vault)
const SIGN_IN_PAGE = "/card-vault/oauth.html", RETURN_TO = "../mtg-vault/";
const SILENT_KEY = "cardvault.v2.gdriveSilent";    // the last quiet sign-in, and the last that didn't work: {at, failedAt, state}
const SIGNING_KEY = "cardvault.v2.gdriveSigningIn"; // when a sign-in window was opened (cleared when it's done)
const AUTO_KEY = "mtgv.autoSignIn";               // false: don't sign back in by itself (on this device)
const BACK_KEY = "mtgv.returnTo";                 // (this tab only) where you were before a quiet sign-in: {hash, y, at}
const LINK_KEY = "mtgv.sync";                     // {on, fileId, last}
const FILE = "MTG Vault sync.json";
const FOLDER = "MTG Vault photos", FOLDER_KEY = "mtgv.photoFolder", FOLDER_TYPE = "application/vnd.google-apps.folder";
const API = "https://www.googleapis.com/drive/v3/", UPLOAD = "https://www.googleapis.com/upload/drive/v3/";
const GONE_KEEP = 120 * 864e5;

const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || "null") ?? d; } catch (e) { return d; } };
const keep = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* (storage off) */ } };
const token = () => { const t = read(TOKEN_KEY, null); return t && t.token && t.expiresAt > Date.now() + 20000 ? t.token : null; };
const tokenLeft = () => { const t = read(TOKEN_KEY, null); return t && t.token ? t.expiresAt - Date.now() : 0; };
const newState = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, "0")).join("");
// Google's sign-in page, for this site. Signing in asks which Google account it is too (Google's own number for it, no
// name or email: "openid"); the sign-in page keeps it. silent: Google comes straight back, signed in or not, showing
// nothing (prompt=none), told which account to use (in case you're signed in to more than one)
const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";
const NONCE_KEY = "cardvault.v2.gdriveNonce", ACCOUNT_KEY = "cardvault.v2.gdriveAccount";
const authUrl = (state, silent) => {
  const params = new URLSearchParams({client_id: CLIENT_ID, redirect_uri: new URL(SIGN_IN_PAGE, location.href).href,
    response_type: "token", scope: DRIVE_SCOPE, include_granted_scopes: "true", state});
  if (silent) {
    params.set("prompt", "none");
    let account = null;
    try { account = localStorage.getItem(ACCOUNT_KEY); } catch (e) { /* ignore */ }
    if (account && /^\d{1,40}$/.test(account)) params.set("login_hint", account);
  } else {
    const nonce = newState();
    try { localStorage.setItem(NONCE_KEY, nonce); } catch (e) { /* (then it's just not kept) */ }
    params.set("response_type", "token id_token");
    params.set("scope", DRIVE_SCOPE + " openid");
    params.set("nonce", nonce);
  }
  return "https://accounts.google.com/o/oauth2/v2/auth?" + params;
};

// what the screen shows: off, syncing, on (last synced), paused (sign in again), trouble (try again)
let status = {state: read(LINK_KEY, {}).on ? "on" : "off", last: read(LINK_KEY, {}).last || null, error: null};
const subs = new Set();
const setStatus = s => { status = Object.assign({}, status, s); subs.forEach(f => f()); };
export function useSync() {
  const [, force] = useState(0);
  useEffect(() => { const f = () => force(v => v + 1); subs.add(f); return () => subs.delete(f); }, []);
  return status;
}

// ---------- signing in (straight from a tap: it opens a window) ----------
export function signIn() {
  const state = newState();
  const before = (read(TOKEN_KEY, {}) || {}).token || "";
  try { localStorage.setItem(STATE_KEY, state); } catch (e) { /* (sign-in can't finish) */ }
  const url = authUrl(state, false);
  keep(LINK_KEY, Object.assign(read(LINK_KEY, {}), {on: true}));
  const win = window.open(url, "cardvault-google", "popup,width=480,height=680");
  if (!win) {   // (no separate window allowed: sign in in this one; the sign-in page comes back here)
    try { localStorage.setItem(PENDING_KEY, "resume"); localStorage.setItem(RETURN_KEY, RETURN_TO); } catch (e) { /* ignore */ }
    location.assign(url);
    return Promise.resolve(false);
  }
  // (a sign-in window is open: the quiet sign-in mustn't start meanwhile, in this tab or another, or it would replace
  // this one's state)
  try { localStorage.setItem(SIGNING_KEY, String(Date.now())); } catch (e) { /* ignore */ }
  return new Promise(resolve => {
    let done = false, ch = null;
    const fresh = () => { const t = token(); return !!t && t !== before; };
    const finish = ok => {
      if (done) return;
      done = true;
      clearInterval(poll); clearTimeout(giveUp);
      removeEventListener("storage", onStore);
      try { if (ch) ch.close(); } catch (e) { /* closed */ }
      try { localStorage.removeItem(SIGNING_KEY); } catch (e) { /* ignore */ }
      resolve(ok);
      if (ok) syncNow();
    };
    const onStore = e => { if (e.key === TOKEN_KEY && fresh()) finish(true); };
    addEventListener("storage", onStore);
    try { ch = new BroadcastChannel("cardvault-google"); ch.onmessage = e => { if (e.data && e.data.ok && fresh()) finish(true); else if (e.data && e.data.error) finish(false); }; } catch (e) { /* (the storage event covers it) */ }
    const poll = setInterval(() => { if (fresh()) finish(true); }, 600);
    const giveUp = setTimeout(() => finish(fresh()), 5 * 60000);
  });
}
export function turnOff() {
  keep(LINK_KEY, {on: false});
  try { localStorage.removeItem(ACCOUNT_KEY); } catch (e) { /* ignore */ }
  setStatus({state: "off", last: null, error: null});
}

// ---------- Drive ----------
async function drive(path, opts, t) {
  const r = await fetch(path, Object.assign({}, opts, {headers: Object.assign({Authorization: "Bearer " + t}, (opts && opts.headers) || {})}));
  if (r.status === 401 || r.status === 403) {
    // (Google no longer takes this sign-in: let it go, so a new one can be got)
    if (r.status === 401 && (read(TOKEN_KEY, {}) || {}).token === t) try { localStorage.removeItem(TOKEN_KEY); } catch (e) { /* ignore */ }
    const e = new Error("signed out"); e.signedOut = true; throw e;
  }
  return r;
}
async function findFile(t) {
  const link = read(LINK_KEY, {});
  if (link.fileId) {
    const r = await drive(API + "files/" + link.fileId + "?fields=id,trashed", {}, t);
    if (r.ok && !(await r.json()).trashed) return link.fileId;
  }
  const q = encodeURIComponent("name = '" + FILE + "' and trashed = false");
  const r = await drive(API + "files?q=" + q + "&fields=files(id,modifiedTime)&orderBy=modifiedTime desc&spaces=drive", {}, t);
  if (!r.ok) throw new Error("Drive said " + r.status);
  const f = (await r.json()).files || [];
  return f.length ? f[0].id : null;
}
async function upload(t, id, data) {
  const body = JSON.stringify(data);
  if (id) {
    const r = await drive(UPLOAD + "files/" + id + "?uploadType=media", {method: "PATCH", headers: {"Content-Type": "application/json"}, body}, t);
    if (!r.ok) throw new Error("Drive said " + r.status);
    return id;
  }
  const boundary = "cvn" + Math.random().toString(36).slice(2);
  const meta = {name: FILE, mimeType: "application/json", description: "Your cards, master sets, wants and sales, for MTG Vault on your other devices."};
  const multi = "--" + boundary + "\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n" + JSON.stringify(meta) + "\r\n--" + boundary +
    "\r\nContent-Type: application/json\r\n\r\n" + body + "\r\n--" + boundary + "--";
  const r = await drive(UPLOAD + "files?uploadType=multipart&fields=id", {method: "POST", headers: {"Content-Type": "multipart/related; boundary=" + boundary}, body: multi}, t);
  if (!r.ok) throw new Error("Drive said " + r.status);
  return (await r.json()).id;
}

// ---------- your photos: each a picture of its own in the "MTG Vault photos" folder ----------
async function photoFolder(t) {
  const known = read(FOLDER_KEY, null);
  if (known) {
    const r = await drive(API + "files/" + known + "?fields=id,trashed", {}, t);
    if (r.ok && !(await r.json()).trashed) return known;
  }
  const q = encodeURIComponent("name = '" + FOLDER + "' and mimeType = '" + FOLDER_TYPE + "' and trashed = false");
  const r = await drive(API + "files?q=" + q + "&fields=files(id)&spaces=drive", {}, t);
  if (!r.ok) throw new Error("Drive said " + r.status);
  const found = (await r.json()).files || [];
  let id = found.length ? found[0].id : null;
  if (!id) {
    const meta = {name: FOLDER, mimeType: FOLDER_TYPE, description: "Your own photos of cards, for MTG Vault on your other devices."};
    const c = await drive(API + "files?fields=id", {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(meta)}, t);
    if (!c.ok) throw new Error("Drive said " + c.status);
    id = (await c.json()).id;
  }
  keep(FOLDER_KEY, id);
  return id;
}
// photos taken here: sent (before the records go, so they go with where their pictures are)
async function sendPhotos(t) {
  const list = toSend();
  if (!list.length) return;
  const folder = await photoFolder(t);
  for (const {rec, blob} of list) {
    const boundary = "cvn" + Math.random().toString(36).slice(2);
    const meta = {name: "MTG Vault photo " + (rec.number || rec.pid) + ".jpg", mimeType: "image/jpeg", parents: [folder], description: "Your photo of a card, for MTG Vault."};
    const body = new Blob(["--" + boundary + "\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n" + JSON.stringify(meta) + "\r\n--" + boundary +
      "\r\nContent-Type: image/jpeg\r\n\r\n", blob, "\r\n--" + boundary + "--"]);
    const r = await drive(UPLOAD + "files?uploadType=multipart&fields=id", {method: "POST", headers: {"Content-Type": "multipart/related; boundary=" + boundary}, body}, t);
    if (!r.ok) throw new Error("Drive said " + r.status);
    sent(rec, (await r.json()).id);
  }
}
// photos taken on the other device: their pictures fetched (one that isn't there any more: not asked for again this visit)
const missing = new Set();
async function fetchPhotos(t) {
  for (const rec of toFetch()) {
    if (missing.has(rec.file)) continue;
    const r = await drive(API + "files/" + rec.file + "?alt=media", {}, t);
    if (r.ok) fetched(rec, await r.blob()); else if (r.status === 404) missing.add(rec.file);
  }
}
// copies of photos you changed or removed: into the Drive's bin (where they can still be got back for a while)
async function trashPhotos(t) {
  for (const f of toTrash()) {
    const r = await drive(API + "files/" + f, {method: "PATCH", headers: {"Content-Type": "application/json"}, body: JSON.stringify({trashed: true})}, t);
    if (r.ok || r.status === 404) trashDone(f);
  }
}

// ---------- merging: each record, the newer of the two ----------
export function merge(mine, theirs) {
  const at = new Map();
  for (const r of theirs || []) if (r && r.id) at.set(r.id, r);
  const toHere = [];
  let toThere = false;
  for (const r of mine) {
    const o = at.get(r.id);
    if (!o || (r.mod || 0) > (o.mod || 0)) { at.set(r.id, r); toThere = true; }
    else if ((o.mod || 0) > (r.mod || 0)) toHere.push(o);
  }
  const mineIds = new Set(mine.map(r => r.id));
  for (const [id, o] of at) if (!mineIds.has(id)) toHere.push(o);
  const old = Date.now() - GONE_KEEP;
  return {all: [...at.values()].filter(r => !(r.gone && (r.mod || 0) < old)), toHere, toThere};
}

let running = null, again = null;
export function syncNow() {
  if (!read(LINK_KEY, {}).on) return Promise.resolve();
  // (asked while one is under way: one more right after it, to take what changed meanwhile across; this waits for that)
  if (running) { if (!again) again = running.then(() => { again = null; return syncNow(); }); return again; }
  running = (async () => {
    const t = token();
    if (!t) { wanted = true; setStatus({state: "paused"}); return; }
    setStatus({state: "syncing", error: null});
    try {
      await sendPhotos(t);
      const id = await findFile(t);
      let remote = null;
      if (id) {
        const r = await drive(API + "files/" + id + "?alt=media", {}, t);
        if (r.ok) { try { remote = await r.json(); } catch (e) { remote = null; } }
      }
      const out = {format: 1, app: "MTG Vault", saved: new Date().toISOString(), stores: {}, settings: sharedSettings()};
      let changedThere = !remote;
      for (const s of STORE_NAMES) {
        const m = merge(everything(s), remote && remote.stores ? remote.stores[s] : []);
        takeIn(s, m.toHere);
        out.stores[s] = m.all;
        if (m.toThere) changedThere = true;
      }
      if (remote && remote.settings) {
        takeInSettings(remote.settings);
        if (newerHere(remote.settings)) changedThere = true;
      }
      out.settings = sharedSettings();
      // (the collection's value day by day: both devices' days)
      if (remote) takeInWorth(remote.worth);
      if (worthNewerHere(remote && remote.worth)) changedThere = true;
      out.worth = db.worth;
      const fileId = changedThere ? await upload(t, id, out) : id;
      await fetchPhotos(t);
      await trashPhotos(t);
      const last = new Date().toISOString();
      keep(LINK_KEY, {on: true, fileId, last});
      wanted = false;
      setStatus({state: "on", last, error: null});
    } catch (e) {
      if (e.signedOut) wanted = true;
      setStatus(e.signedOut ? {state: "paused"} : {state: "trouble", error: e.message || String(e)});
    }
  })().finally(() => { running = null; });
  return running;
}

// ---------- signing back in by itself ----------
// Google's sign-in lasts an hour. When it has run out (or nearly), MTG Vault goes to Google and straight back in this
// window (prompt=none), nothing to tap, as long as you're still signed in to Google in this browser or home-screen app.
// If Google wants you to choose an account or type something, it comes back without one: then the "Sign in again"
// button, as before, and the quiet way rests for 12 hours. Going to Google reloads MTG Vault, so it's done only when
// nothing is open or half done: when MTG Vault opens, when you come back to it, and (a change waiting to go across)
// once it has sat untouched for a minute. The first MTG Vault does the same, with the same notes.
const SILENT_GAP = 3 * 60000, SILENT_BACKOFF = 12 * 3600000, EARLY = 10 * 60000, IDLE = 60000;
// (how long ago a noted time was; one in the future, the clock set back since, counts as long ago)
const since = t => { const d = Date.now() - (+t || 0); return d < -60000 ? Infinity : d; };
let wanted = false, lastInput = Date.now(), lastEdit = 0, checking = false;
export const autoSignIn = () => read(AUTO_KEY, true) !== false;
export function setAutoSignIn(on) {
  keep(AUTO_KEY, !!on);
  // (turned back on: it may try again straight away)
  if (on) keep(SILENT_KEY, Object.assign(read(SILENT_KEY, {}) || {}, {failedAt: 0}));
  setStatus({});
}
// Google said no to the quiet sign-in lately: it's up to "Sign in again"
export const turnedDown = () => { const s = read(SILENT_KEY, {}) || {}; return !!s.failedAt && since(s.failedAt) < SILENT_BACKOFF; };
// early: also when the sign-in has less than this long left
export function quietDue(early) {
  const link = read(LINK_KEY, {});
  if (!link.on || !(link.fileId || link.last) || !autoSignIn() || navigator.onLine === false) return false;
  if (tokenLeft() > Math.max(20000, early || 0)) return false;
  let signing = null;
  try { signing = localStorage.getItem(SIGNING_KEY); } catch (e) { return false; }
  if (since(signing) < 5 * 60000) return false;
  const s = read(SILENT_KEY, {}) || {};
  return since(s.at) >= SILENT_GAP && since(s.failedAt) >= SILENT_BACKOFF;
}
// what a reload would lose: something open (a sheet, a card up close, arranging a binder, an Undo), something being typed
// or searched for, adding cards or scans under way, or a change still being saved
const BUSY_PAGES = /^#\/(?:add|scans|new-set)\b/;
export function busy() {
  if (document.visibilityState !== "visible" || Date.now() - lastEdit < 3000 || BUSY_PAGES.test(location.hash)) return true;
  if (document.querySelector(".sheet, .zoom, .arrange-bar, .toast button, .leaving")) return true;
  const a = document.activeElement;
  if (a && a.matches && a.matches("input:not([type=checkbox]):not([type=radio]):not([type=range]), textarea, select")) return true;
  return [...document.querySelectorAll("input[type=search]")].some(i => i.value.trim());
}
// (a quick look that Google answers at all, so a bad connection doesn't leave you on an error page)
function reachable(ms) {
  return new Promise(resolve => {
    const k = setTimeout(() => resolve(false), ms);
    fetch("https://www.google.com/generate_204", {mode: "no-cors", cache: "no-store"}).then(() => { clearTimeout(k); resolve(true); }, () => { clearTimeout(k); resolve(false); });
  });
}
function goQuietly() {
  const state = newState(), s = read(SILENT_KEY, {}) || {};
  try {
    localStorage.setItem(STATE_KEY, state);
    localStorage.setItem(SILENT_KEY, JSON.stringify({at: Date.now(), failedAt: +s.failedAt || 0, state}));
    localStorage.setItem(PENDING_KEY, "silent");
    localStorage.setItem(RETURN_KEY, RETURN_TO);
    sessionStorage.setItem(BACK_KEY, JSON.stringify({hash: location.hash, y: Math.round(scrollY || 0), at: Date.now()}));
  } catch (e) { return false; }   // (storage off: the sign-in couldn't be kept anyway)
  // (nothing can be tapped on the way out)
  const cover = document.createElement("div");
  cover.className = "leaving";
  cover.setAttribute("role", "status");
  cover.textContent = "Syncing with Google Drive…";
  document.body.appendChild(cover);
  // (Google hasn't answered in 8 seconds: carry on here)
  setTimeout(() => {
    try { window.stop(); } catch (e) { /* ignore */ }
    try { localStorage.removeItem(PENDING_KEY); localStorage.removeItem(RETURN_KEY); sessionStorage.removeItem(BACK_KEY); } catch (e) { /* ignore */ }
    cover.remove();
    syncNow();
  }, 8000);
  location.replace(authUrl(state, true));
  return true;
}
// off to Google, if it's time and nothing would be lost: true when going
export async function maybeQuiet(early) {
  const ready = () => quietDue(early) && !busy();
  if (checking || !ready()) return false;
  checking = true;
  try { return (await reachable(1500)) && ready() && goQuietly(); } finally { checking = false; }
}
// Back from Google (or from a quiet sign-in that broke off on the way): where you were, and how it went. Done as Card
// Vault opens, before its first screen, so the screen you were on comes back.
let backTo = null;
(function returning() {
  let pending = "";
  try { pending = localStorage.getItem(PENDING_KEY) || ""; } catch (e) { return; }
  if (pending === "silent" && !token()) {
    // (Google showed its own page, or something went wrong on the way: leave it to "Sign in again" for a while)
    const s = read(SILENT_KEY, {}) || {};
    if (since(s.failedAt) > since(s.at)) keep(SILENT_KEY, Object.assign(s, {failedAt: Date.now()}));
  }
  try {
    if (pending) { localStorage.removeItem(PENDING_KEY); localStorage.removeItem(RETURN_KEY); }
    backTo = JSON.parse(sessionStorage.getItem(BACK_KEY) || "null");
    sessionStorage.removeItem(BACK_KEY);
  } catch (e) { backTo = null; }
  if (!backTo || since(backTo.at) > 120000) { backTo = null; return; }
  if (backTo.hash && !location.hash) try { history.replaceState(null, "", location.pathname + location.search + backTo.hash); } catch (e) { /* ignore */ }
})();
// (and where you'd scrolled to, once the screen is tall enough again; held there while the screen settles, until you
// touch it)
function scrollBack() {
  const y = backTo && backTo.y;
  if (!y) return;
  const start = Date.now();
  let reached = 0;
  const tick = () => {
    if (lastInput > start) return;
    if (document.documentElement.scrollHeight >= y + innerHeight - 2) {
      if (Math.abs(scrollY - y) > 1) scrollTo(0, y);
      reached = reached || Date.now();
    }
    if (Date.now() - start < 5000 && (!reached || Date.now() - reached < 1500)) setTimeout(tick, 100);
  };
  tick();
}

// ---------- when: on opening, coming back to the app, and a few seconds after a change ----------
let timer = 0, lastVisible = 0;
export const syncOn = () => !!read(LINK_KEY, {}).on;
export async function startSync() {
  scrollBack();
  onEdit(() => { lastEdit = Date.now(); if (!syncOn()) return; clearTimeout(timer); timer = setTimeout(syncNow, 3000); });
  // coming back to MTG Vault: signed back in first if it's time, then synced
  const back = () => {
    maybeQuiet(EARLY).then(going => {
      if (going || Date.now() - lastVisible <= 30000) return;
      lastVisible = Date.now();
      syncNow();
    });
  };
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") back();
    if (document.visibilityState === "hidden" && timer) { clearTimeout(timer); timer = 0; syncNow(); }
  });
  addEventListener("focus", () => maybeQuiet(EARLY));
  // (left untouched a minute with a change waiting for a sign-in)
  for (const ev of ["pointerdown", "keydown", "wheel", "touchstart"]) addEventListener(ev, () => { lastInput = Date.now(); }, {passive: true, capture: true});
  setInterval(() => { if (wanted && Date.now() - lastInput >= IDLE) maybeQuiet(); }, 15000);
  // (a sign-in finished in another window or tab)
  addEventListener("storage", e => { if (e.key === TOKEN_KEY && token() && status.state === "paused") syncNow(); });
  lastVisible = Date.now();
  // (off to Google: MTG Vault opens again when it's back, and syncs then. Due but not just now (a change still being
  // saved as it opens, say): looked at again each second for a few seconds, rather than left until you come back)
  for (let i = 0; i < 10; i++) {
    if (await maybeQuiet(EARLY)) return;
    if (!quietDue(EARLY)) break;
    await new Promise(r => setTimeout(r, 1000));
  }
  syncNow();
}
