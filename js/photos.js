// Your own photos of cards: a photo of your copy, or a picture you chose (a scan you saved, say). It's the picture shown
// for that printing everywhere in the app. Each is kept on this device and, with sync on, as a small picture in a
// "Card Vault photos" folder in your Google Drive, so your other devices show it too (sync.js sends and fetches them).
//   db.photos (store.js, synced like your cards): {id: "ph" + pid, pid, v (which picture: a new one each time), file
//                                                  (its Drive copy, once sent), number (the card's, for the file's name)}
//   the pictures themselves, on each device: {id, v, blob}
import {db, subscribe, nudge, put, remove, picsAll, picKeep, picDrop} from "./store.js";
import {setOwnPhotos, setWrongPhotos, uid} from "./ui.js";

const TRASH_KEY = "mtgv.photoTrash";   // Drive copies of photos you changed or removed, to put in the Drive's bin
const pics = new Map();               // id -> {id, v, blob}: this device's pictures
const urls = new Map();               // pid -> {v, url}: what's shown
export const photoId = pid => "ph" + pid;
export const ownPhoto = pid => { const u = urls.get(+pid); return u ? u.url : null; };

// what's shown: each photo's picture on this device (the one before it, until a changed one arrives); a picture whose
// photo was removed is let go
function refresh() {
  const recs = new Map(db.photos.map(r => [r.id, r]));
  for (const [id, pic] of pics) if (!recs.has(id)) { pics.delete(id); picDrop(id); }
  for (const [pid, u] of urls) {
    const pic = pics.get(photoId(pid));
    if (!pic || pic.v !== u.v) { URL.revokeObjectURL(u.url); urls.delete(pid); }
  }
  for (const r of db.photos) {
    const pic = pics.get(r.id);
    if (pic && !urls.has(+r.pid)) urls.set(+r.pid, {v: pic.v, url: URL.createObjectURL(pic.blob)});
  }
}
// a printing whose TCGplayer photo you've said is the wrong card's (kept in your settings, and on your other devices)
export const wrongPhoto = pid => (db.settings.wrongPhotos || []).includes(pid);
let started = false;
export async function startPhotos() {
  if (started) return;
  started = true;
  for (const pic of await picsAll()) pics.set(pic.id, pic);
  setOwnPhotos(ownPhoto);
  setWrongPhotos(wrongPhoto);
  refresh();
  subscribe(refresh);
}

// a new photo for a printing (p: a product), replacing any before it
export function savePhoto(p, blob) {
  const id = photoId(p.id), before = db.photos.find(r => r.id === id), pic = {id, v: uid(), blob};
  pics.set(id, pic);
  picKeep(pic);
  if (before && before.file) trashLater(before.file);
  put("photos", {id, pid: p.id, v: pic.v, file: null, number: p.number || ""});
}
// takes a printing's photo away; returns an Undo (the same picture, back)
export function removePhoto(p) {
  const id = photoId(p.id), before = db.photos.find(r => r.id === id), pic = pics.get(id);
  if (!before) return () => {};
  if (before.file) trashLater(before.file);
  remove("photos", id);
  return () => { if (pic) savePhoto(p, pic.blob); };
}

// ---------- for sync.js ----------
const readTrash = () => { try { return JSON.parse(localStorage.getItem(TRASH_KEY) || "[]"); } catch (e) { return []; } };
const keepTrash = l => { try { localStorage.setItem(TRASH_KEY, JSON.stringify(l)); } catch (e) { /* (storage off) */ } };
function trashLater(file) { const l = readTrash(); if (!l.includes(file)) keepTrash(l.concat(file)); }
export const toTrash = readTrash;
export const trashDone = file => keepTrash(readTrash().filter(f => f !== file));
// photos taken here and not sent yet: [{rec, blob}]
export const toSend = () => db.photos.filter(r => !r.file && pics.has(r.id) && pics.get(r.id).v === r.v).map(r => ({rec: r, blob: pics.get(r.id).blob}));
export function sent(rec, file) {
  const now = db.photos.find(r => r.id === rec.id);
  if (now && now.v === rec.v) put("photos", Object.assign({}, now, {file}));
  else trashLater(file);   // (changed again while it was being sent: that copy isn't needed)
}
// photos taken on another device whose pictures aren't here yet
export const toFetch = () => db.photos.filter(r => r.file && (!pics.has(r.id) || pics.get(r.id).v !== r.v));
export function fetched(rec, blob) {
  const now = db.photos.find(r => r.id === rec.id);
  if (!now || now.v !== rec.v) return;
  const pic = {id: rec.id, v: rec.v, blob};
  pics.set(rec.id, pic);
  picKeep(pic);
  nudge();   // (screens showing it draw again)
}
