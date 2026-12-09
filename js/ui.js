// Pieces every screen uses: the html`` template tag, icons, money and dates, card pictures and foils.
import {h, render, Fragment} from "../vendor/preact.js";
import {useState, useEffect, useRef, useMemo, useCallback, useLayoutEffect} from "../vendor/hooks.js";
import htm from "../vendor/htm.js";

export const html = htm.bind(h);
export {h, render, Fragment, useState, useEffect, useRef, useMemo, useCallback, useLayoutEffect};

// ---------- money and numbers ----------
const usd0 = new Intl.NumberFormat("en-US", {style: "currency", currency: "USD", maximumFractionDigits: 0});
const usd2 = new Intl.NumberFormat("en-US", {style: "currency", currency: "USD"});
export const money = v => v == null || !isFinite(v) ? "–" : usd2.format(v);
// (big totals without cents, once they're big)
export const moneyBig = v => v == null || !isFinite(v) ? "–" : Math.abs(v) >= 1000 ? usd0.format(v) : usd2.format(v);
export const signed = v => v == null || !isFinite(v) ? "" : (v > 0 ? "+" : v < 0 ? "−" : "") + usd2.format(Math.abs(v));
export const plural = (n, one, many) => n + " " + (n === 1 ? one : (many || one + "s"));
export const round2 = v => Math.round(v * 100) / 100;
export const today = () => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
export const fmtDate = iso => { const d = new Date(String(iso).length === 10 ? iso + "T12:00:00" : iso); return isNaN(d) ? "" : d.toLocaleDateString("en-US", {month: "short", day: "numeric", year: "numeric"}); };
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

// ---------- cards ----------
// TCGplayer's names carry what tells a card's printings apart, "Kaito, Bane of Nightmares (Showcase) (Textured Foil)",
// "Plains (0272) - Full Art": shown without it (cleanName), and that said on its own (versionOf: "Showcase · Textured Foil")
export const cleanName = name => String(name || "").replace(/\s*\([^()]*\)/g, "").replace(/\s+-\s+.*$/, "").replace(/\s{2,}/g, " ").trim();
export function versionOf(name) {
  const n = String(name || ""), out = [];
  for (const m of n.matchAll(/\(([^()]*)\)/g)) {
    const t = m[1].trim();
    // (a collector number, "(0272)", "(011)", or a set's code, "(4ED)", says nothing a reader needs)
    if (!t || /^\d+[a-z]?$/i.test(t) || /^[A-Z0-9]{2,5}$/.test(t) && !/^(SB|JP)$/.test(t)) continue;
    out.push(t === "JP Alternate Art" ? "Japanese alt art" : t === "SB" ? "Sideboard" : t);
  }
  const tail = /\s+-\s+(.+)$/.exec(n.replace(/\s*\([^()]*\)/g, ""));
  if (tail && !/^"/.test(tail[1])) out.push(tail[1]);
  return out.join(" · ");
}
// which shine a printing gets: rainbow for a special foil (surge, galaxy, textured, serial numbered...), gold for a
// mythic, silver for a borderless, showcase, extended-art or other alternate frame; none
export function foilOf(rarity, name) {
  const n = String(name || "");
  if (/foil|serial|gold-stamped|etched|confetti|halo|galaxy|surge|textured|fracture|raised|rainbow|step-and-compleat|double rainbow|oil slick|neon ink/i.test(n)) return "rainbow";
  if (/^mythic/i.test(String(rarity || ""))) return "gold";
  if (/borderless|showcase|extended art|retro|full art|anime|japanese|jp alternate|schematic|scrolls|poster|stained glass/i.test(n)) return "silver";
  return "";
}
// short rarity words for small spaces
const SHORT = [[/^mythic/i, "Mythic"], [/^rare/i, "Rare"], [/^uncommon/i, "Uncommon"], [/^common/i, "Common"], [/^special/i, "Special"], [/^land/i, "Land"],
  [/^promo/i, "Promo"], [/^token/i, "Token"]];
export const shortRarity = r => { for (const [re, s] of SHORT) if (re.test(r || "")) return s; return r || ""; };
// a printing's card number in a set's own list: just "107" for the set's own "DSK-107"; the whole number for one from
// elsewhere ("TDSK-1", a token; "DOM-123" on The List)
export const codeIn = p => {
  const n = String((p && p.number) || ""), code = String((p && p.setCode) || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  return code && n.toUpperCase().startsWith(code + "-") ? n.slice(code.length + 1) : n;
};
// what a printing is, in a word or two: its rarity, or "Token", "Sealed" (and a Japanese printing's language after it)
const kindOf = p => p.tag === "token" ? "Token" : p.kind === "sealed" ? "Sealed" : shortRarity(p.rarity);
export const labelOf = p => !p ? "" : kindOf(p) + (p.lang && p.lang !== "English" ? " · " + p.lang : "");
// a printing's line under its picture in a grid: its number and what it is ("DSK-107 · Mythic"); a printing with a
// version says that instead of its rarity ("DSK-301 · Showcase"), and a Japanese one says so ("DSK-107 · JP")
export const tileSub = (p, print) => {
  const code = print || p.number || p.setCode || "", v = p.kind === "sealed" ? "" : versionOf(p.name).split(" · ")[0];
  return code + " · " + (v || kindOf(p)) + (p.lang === "Japanese" ? " · JP" : "");
};
// a card's picture: TCGplayer's (photosOf, below, for the ones it has no photo of). A development copy can point
// TCGplayer's pictures somewhere else (localStorage mtgv.img, "{id}" and "{size}" in it).
let IMG = null;
try { IMG = localStorage.getItem("mtgv.img"); } catch (e) { /* (storage off) */ }
const tcgImg = (id, s) => IMG ? IMG.replace("{id}", id).replace("{size}", s) : "https://tcgplayer-cdn.tcgplayer.com/product/" + id + "_" + s + ".jpg";
// TCGplayer's sizes of a photo, the sharpest a picture needs first (then smaller ones, in case): "s" for up to 200
// pixels across on the screen (its 200w), "m" up to 400 (400w), "l" bigger (its photo as it was sent, up to 1000 tall:
// in_1000x1000). "big": "l". (Pixels: the screen's own, so a sharp screen asks for more.)
const SIZES = {s: ["200w"], m: ["400w", "200w"], l: ["in_1000x1000", "400w", "200w"]};
export const sizeFor = px => px <= 210 ? "s" : px <= 420 ? "m" : "l";
// the pictures to try for a printing, in order: [[address, similar?, yours?]]. Your own photo of it, if you added one
// (photos.js); its own TCGplayer photo (as sharp as it's shown: size; not one you've said is the wrong card's), or a
// photo of its own (p.pic: a Japanese printing's, Scryfall's scan, sharper for a big picture); for one with no photo,
// another printing's (data.js: p.alt), a "similar" photo. If none loads, a drawn stand-in.
let ownPhoto = () => null;
export const setOwnPhotos = f => { ownPhoto = f; };
// (the printings whose TCGplayer photo you've said is the wrong card's: photos.js tells it, from your settings)
let wrongPhoto = () => false;
export const setWrongPhotos = f => { wrongPhoto = f; };
export function photosOf(p, size) {
  if (!p) return [];
  const sizes = SIZES[size === "big" ? "l" : size] || SIZES.m;
  const out = [], add = (id, similar) => { for (const s of sizes) out.push([tcgImg(id, s), similar]); };
  const mine = ownPhoto(p.id);
  if (mine) out.push([mine, false, true]);
  if (!p.noPhoto && !wrongPhoto(p.id)) add(p.id, false);
  if (p.pic) { if (size === "l" || size === "big") out.push([p.pic.replace("/normal/", "/large/"), !!p.picSimilar]); out.push([p.pic, !!p.picSimilar]); }   // (a Japanese printing's own photo: Scryfall's)
  for (const id of p.alt || []) add(id, true);
  return out;
}
export function imgUrl(p, size) { const l = photosOf(p, size); return l.length ? l[0][0] : ""; }
export const tcgplayerUrl = p => "https://www.tcgplayer.com/product/" + p.id;
// the printing on Scryfall: by its set and number ("DSK-107": scryfall.com/card/dsk/107); a number from elsewhere, or
// none: a search for the card
export function scryfallUrl(p) {
  const m = /^([A-Z0-9]+)-(\S+)$/i.exec(String(p.number || ""));
  const code = String(p.setCode || "").replace(/[^A-Z0-9]/gi, "").toLowerCase();
  if (m && m[1].toLowerCase() === code && code.length <= 4) return "https://scryfall.com/card/" + code + "/" + encodeURIComponent(m[2].toLowerCase()) + (p.lang === "Japanese" ? "/ja" : "");
  return "https://scryfall.com/search?q=" + encodeURIComponent("!\"" + cleanName(p.name).split(" // ")[0] + "\"") + "&unique=prints";
}


// A card in its sleeve, with its foil. p: a product from data.js
// (every sleeve's size on the screen, watched by one watcher)
let watcher = null;
const watching = new Map();
function watchWidth(el, f) {
  if (typeof ResizeObserver !== "function") return () => {};
  if (!watcher) watcher = new ResizeObserver(es => { for (const e of es) { const g = watching.get(e.target); if (g) g(e.contentRect.width); } });
  watching.set(el, f);
  watcher.observe(el);
  return () => { watching.delete(el); watcher.unobserve(el); };
}
const RANK = {s: 1, m: 2, l: 3};
export function Sleeve({p, size, qty, eager}) {
  // (as sharp a photo as it's shown: measured before it's first drawn, sharper if it grows (the phone turned, say),
  // never asked for again smaller)
  const box = useRef(null);
  const [need, setNeed] = useState(size === "big" ? "l" : null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || need === "l") return;
    const f = w => { const k = sizeFor(w * (window.devicePixelRatio || 1)); setNeed(o => !o || RANK[k] > RANK[o] ? k : o); };
    f(el.getBoundingClientRect().width);
    return watchWidth(el, f);
  }, []);
  // (a big picture TCGplayer doesn't have: its smaller one; no picture at all: the card's name and code)
  // (which picture it's on, kept with the printing it's for: showing another card starts again from its own photo)
  // (and with its first picture: a photo of your own added or taken away, or a sharper size, starts again too)
  const [at, setAt] = useState({id: null, n: 0});
  const foil = p ? (p.foil ? "rainbow" : foilOf(p.rarity, p.name)) : "";
  const list = need ? photosOf(p, need) : [], first = list.length ? list[0][0] : "", n = p && at.id === p.id && at.first === first ? at.n : 0, cur = list[n], src = cur ? cur[0] : null;
  const setTries = () => setAt({id: p.id, first, n: n + 1});
  const sealed = p && p.kind === "sealed";
  return html`<div ref=${box} class=${"sleeve" + (sealed ? " sealed" : foil ? " foil foil-" + foil : "")}>
    ${src ? html`<img key=${src} src=${src} alt="" loading=${eager ? "eager" : "lazy"} decoding="async" width="200" height="279" onError=${setTries}/>` : null}
    ${src && cur[1] && size === "big" ? html`<span class="similar-tag">Similar photo</span>` : null}
    ${src && cur[2] && size === "big" ? html`<span class="similar-tag">Your photo</span>` : null}
    ${p && need && !src ? html`<span class="stand-in">${cleanName(p.name)}<br/>${p.number}</span>` : null}
    ${qty > 1 ? html`<span class="qty-badge">×${qty}</span>` : null}
  </div>`;
}

// ---------- icons (24px, drawn with lines) ----------
const ICONS = {
  cards: "M7 3.5h8.5a1.5 1.5 0 0 1 1.5 1.5v14a1.5 1.5 0 0 1-1.5 1.5H7A1.5 1.5 0 0 1 5.5 19V5A1.5 1.5 0 0 1 7 3.5zM18.5 6.5l1.2.4a1.5 1.5 0 0 1 .9 1.9l-3.6 10.6",
  sets: "M4 4.5h7v7H4zM13 4.5h7v7h-7zM4 13.5h7v7H4zM13 13.5h7v7h-7z",
  hunt: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20.5 20.5l-4.6-4.6M11 8v6M8 11h6",
  shop: "M4 8.5h16l-1.3 11a1.5 1.5 0 0 1-1.5 1.3H6.8a1.5 1.5 0 0 1-1.5-1.3zM8.5 8.5V7a3.5 3.5 0 0 1 7 0v1.5",
  decks: "M7.5 3h9A1.5 1.5 0 0 1 18 4.5v10a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 6 14.5v-10A1.5 1.5 0 0 1 7.5 3zM5 18.5h14M6.5 21h11M10 9.5h4",
  market: "M4 9.5l1.6-5h12.8l1.6 5M4 9.5h16M4 9.5a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0 2.7 2.7 0 0 0 5.3 0M5.5 12v8h13v-8M10 20v-4.5h4V20",
  plus: "M12 5v14M5 12h14",
  search: "M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM20 20l-4.8-4.8",
  back: "M15 5l-7 7 7 7",
  chevron: "M9 5l7 7-7 7",
  down: "M12 5v14M6.5 13.5L12 19l5.5-5.5",
  up: "M12 19V5M6.5 10.5L12 5l5.5 5.5",
  close: "M6 6l12 12M18 6L6 18",
  gear: "M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM19.4 13.5l1.6 1.2-2 3.4-1.9-.7a7 7 0 0 1-2 1.2l-.3 2h-4l-.3-2a7 7 0 0 1-2-1.2l-1.9.7-2-3.4 1.6-1.2a7 7 0 0 1 0-2.4L3 10.3l2-3.4 1.9.7a7 7 0 0 1 2-1.2l.3-2h4l.3 2a7 7 0 0 1 2 1.2l1.9-.7 2 3.4-1.6 1.2a7 7 0 0 1 0 2.4z",
  link: "M10 14l4-4M8.5 11.5L6 14a3 3 0 0 0 4 4l2.5-2.5M15.5 12.5L18 10a3 3 0 0 0-4-4l-2.5 2.5",
  trash: "M5 7h14M10 7V5h4v2M7 7l1 13h8l1-13",
  binder: "M6 3.5h12v17H6zM6 8h12M6 12.5h12M6 17h12M10 3.5v17M14 3.5v17",
  tag: "M3.5 12.4V4.6c0-.6.5-1.1 1.1-1.1h7.8l8.1 8.1-8.9 8.9zM8.3 8.3h.01",
  print: "M7 8V3.5h10V8M7 17H4.5A1.5 1.5 0 0 1 3 15.5v-6A1.5 1.5 0 0 1 4.5 8h15A1.5 1.5 0 0 1 21 9.5v6a1.5 1.5 0 0 1-1.5 1.5H17M7 13.5h10v7H7z",
  list: "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01",
  chart: "M4 20h16M6.5 16.5l4-5 3.5 3 4.5-7M15 7.5h3.5V11",
  open: "M3.5 8.5L12 4.5l8.5 4M3.5 8.5v9l8.5 4 8.5-4v-9M3.5 8.5l8.5 4 8.5-4M12 12.5v9M7.5 6.6l8.5 4",
  filter: "M4 5.5h16l-6.2 7.4v5.4l-3.6 1.9v-7.3z",
  camera: "M4 8.5a1.5 1.5 0 0 1 1.5-1.5h2.3l1.5-2.5h5.4l1.5 2.5h2.3A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5zM12 9.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z"
};
export const Icon = ({name, label}) => html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"
  aria-hidden=${label ? null : "true"} role=${label ? "img" : null} aria-label=${label || null}><path d=${ICONS[name]}/></svg>`;

// a small line chart of values over time (the collection, a card's price)
export function Spark({points, cls, label}) {
  const vals = points.filter(v => v != null);
  if (vals.length < 2) return null;
  const min = Math.min(...vals), max = Math.max(...vals), w = 120, hh = 52, n = points.length - 1;
  const y = v => max === min ? hh / 2 : 4 + (hh - 8) * (1 - (v - min) / (max - min));
  const d = points.map((v, i) => v == null ? null : (i ? "L" : "M") + (i * w / n).toFixed(1) + " " + y(v).toFixed(1)).filter(Boolean).join(" ").replace(/^L/, "M");
  return html`<svg class=${cls || "spark"} viewBox=${"0 0 " + w + " " + hh} preserveAspectRatio="none" role="img" aria-label=${label}>
    <path d=${d} fill="none" stroke="currentColor" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round"/></svg>`;
}

// ---------- a passing message ----------
let toastSet = null;
export function Toasts() {
  const [t, setT] = useState(null);
  toastSet = setT;
  useEffect(() => { if (!t) return; const k = setTimeout(() => setT(null), t.undo ? 6000 : 3200); return () => clearTimeout(k); }, [t]);
  if (!t) return null;
  return html`<div class="toast" role="status">${t.text}${t.undo ? html`<button type="button" onClick=${() => { t.undo(); setT(null); }}>Undo</button>` : null}</div>`;
}
export const toast = (text, undo) => toastSet && toastSet({text, undo, k: Math.random()});

// the number of card columns that fit a width
export const colsFor = (w, min) => Math.max(2, Math.floor((w + 12) / ((min || 100) + 12)));
export function useWidth(ref) {
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    if (!ref.current) return;
    setW(Math.round(ref.current.getBoundingClientRect().width));
    const ro = new ResizeObserver(e => setW(Math.round(e[0].contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return w;
}

// A grid of many cards that only draws the rows on screen (a big collection stays quick on a phone).
// items: what to show; renderItem(item): one tile; min: the narrowest a tile may be
export function CardGrid({items, renderItem, min, keyOf}) {
  const ref = useRef(null);
  const w = useWidth(ref);
  const cols = w ? colsFor(w, min) : 3;
  const [rowH, setRowH] = useState(0);
  const gap = useRef(0);
  const [win, setWin] = useState([0, 12]);
  const rows = Math.ceil(items.length / cols);
  const big = items.length > 90;
  // (how tall a row is: measured from the first one)
  useLayoutEffect(() => {
    if (!ref.current || !w) return;
    const first = ref.current.querySelector(".tile, .pocket");
    if (first) { gap.current = parseFloat(getComputedStyle(ref.current).rowGap || 0) || 0; const h = first.getBoundingClientRect().height + gap.current; if (h && Math.abs(h - rowH) > 1) setRowH(h); }
  }, [w, cols, items.length ? keyOf(items[0]) : ""]);
  useEffect(() => {
    if (!big || !rowH) return;
    let raf = 0;
    const update = () => {
      raf = 0;
      if (!ref.current) return;
      // (the rows on screen, and 3 either side; a grid wholly above or below the screen (one of several, under
      // headings) draws none, its height kept by the padding)
      const top = ref.current.getBoundingClientRect().top, vh = window.innerHeight;
      const a = Math.min(rows, Math.max(0, Math.floor(-top / rowH) - 3)), b = Math.max(a, Math.min(rows, Math.ceil((vh - top) / rowH) + 3));
      setWin(old => old[0] === a && old[1] === b ? old : [a, b]);
    };
    const on = () => { if (!raf) raf = requestAnimationFrame(update); };
    update();
    addEventListener("scroll", on, {passive: true});
    addEventListener("resize", on);
    return () => { removeEventListener("scroll", on); removeEventListener("resize", on); cancelAnimationFrame(raf); };
  }, [big, rowH, rows, cols]);
  const [a, b] = big && rowH ? win : [0, rows];
  // (nothing drawn till the grid's width is known: each card's picture is sized to its tile)
  const shown = w ? items.slice(a * cols, b * cols) : [];
  // (no rows drawn: as tall as when they are, one gap fewer than rows)
  let above = a * rowH, below = (rows - b) * rowH;
  if (a === b) { const all = Math.max(0, rows * rowH - gap.current); above = Math.min(above, all); below = all - above; }
  return html`<div ref=${ref} class="cards" style=${"--cols:" + cols + (big && rowH ? ";padding-top:" + above + "px;padding-bottom:" + below + "px" : "")}>
    ${shown.map(it => html`<${Fragment} key=${keyOf(it)}>${renderItem(it)}</${Fragment}>`)}
  </div>`;
}
