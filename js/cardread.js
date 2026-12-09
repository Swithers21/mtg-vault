// Reading a Magic card's set and number (DSK-107) off the camera or a photo. Since 2014 a card prints them in the
// bottom left corner, in two lines of small print, usually white on the black border: its collector number and rarity
// ("0107 R", or "107/281 R"), and under it its set's code and language ("DSK • EN") before the artist's name. The card
// stood upright (lined up with the outline on the camera, or found on a photo: scan.js; a photo it can't be found on is
// looked over whole) and turned level, its lines of small print found (marks the size of letters, side by side, darker
// or lighter than round them), the two in the corner looked at first, each cut out and made black on white with
// whatever reaches in from round it taken away, and read (Tesseract, on this device: its files come with MTG Vault and
// load the first time) several ways. The numbers read on one line and the set codes read on the other are put
// together, and each pair counts towards the real card numbers near it, allowing for what the reader mixes up (0 and O,
// 1 and I...), until one is well ahead. The version (borderless, showcase) isn't all in the number: you pick from the
// printings with it. (Older cards print no set code: those aren't read.)
import {findCards, CARD} from "./scan.js";

// ---------- the reader: Tesseract, loaded the first time it's needed ----------
const BASE = new URL("../vendor/tesseract-5.1.1/", import.meta.url).href;
let readerP = null;
// (the newer, quicker build where the phone can run it: WebAssembly SIMD)
const simd = () => { try { return WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11])); } catch (e) { return false; } };
function script(src) {
  return new Promise((ok, no) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = () => no(new Error("couldn't load the reader")); document.head.appendChild(s); });
}
export function reader() {
  if (!readerP) readerP = (async () => {
    if (!window.Tesseract) await script(BASE + "tesseract.min.js");
    const w = await window.Tesseract.createWorker("eng", 1, {workerPath: BASE + "worker.min.js", corePath: BASE + (simd() ? "tesseract-core-simd-lstm.js" : "tesseract-core-lstm.js"),
      langPath: BASE, gzip: true, workerBlobURL: false});
    // (one line at a time, only what the corner's print is made of)
    await w.setParameters({tessedit_char_whitelist: "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-/ ", tessedit_pageseg_mode: "7"});
    return w;
  })().catch(e => { readerP = null; throw e; });
  return readerP;
}
export const readerLoaded = () => !!readerP;

// ---------- the card, upright ----------
// a card lined up with the camera's outline: the outline's part of the frame, about W wide
export function guided(src, box, W = 1000) {
  const c = document.createElement("canvas");
  c.width = W; c.height = Math.round(W / CARD);
  c.getContext("2d").drawImage(src, box.x, box.y, box.w, box.h, 0, 0, c.width, c.height);
  c.card = true;
  return c;
}
// a card on a photo: found and stood upright (a patch shaped like a card, not most of the photo: on a busy playmat
// what's found can be the playmat). A photo it can't be found on is looked over whole, made about 2000 across its
// longer side; one shaped like a card (cropped to it already) is read as a card first, the whole photo kept to look
// over if that doesn't read
export function onPhoto(img, W = 1000) {
  const ws = Math.min(1, 2000 / Math.max(img.width, img.height)), whole = document.createElement("canvas");
  whole.width = Math.round(img.width * ws); whole.height = Math.round(img.height * ws);
  whole.getContext("2d").drawImage(img, 0, 0, whole.width, whole.height);
  const area = img.width * img.height;
  const k = findCards(img).filter(f => f.w * f.h > area * .04 && f.w * f.h < area * .75 && f.w / f.h > .6 && f.w / f.h < .78).sort((a, b) => b.w * b.h - a.w * a.h)[0];
  const shape = Math.min(img.width, img.height) / Math.max(img.width, img.height);
  let c;
  if (k) c = standUp(img, k.cx, k.cy, k.w, k.h, k.angle, W);
  else if (shape > .64 && shape < .73) c = img.width > img.height ? standUp(img, img.width / 2, img.height / 2, img.height, img.width, Math.PI / 2, W) : standUp(img, img.width / 2, img.height / 2, img.width, img.height, 0, W);
  else return whole;
  c.card = true; c.whole = whole;
  return c;
}
// the w x h patch round (cx, cy), turned `angle` from upright, stood upright about W wide
function standUp(img, cx, cy, w, h, angle, W) {
  const c = document.createElement("canvas"), g = c.getContext("2d", {willReadFrequently: true}), s = W / w;
  c.width = W; c.height = Math.round(h * s);
  g.translate(c.width / 2, c.height / 2); g.rotate(-angle); g.scale(s, s); g.drawImage(img, -cx, -cy);
  return c;
}

// a card held a little crooked in the outline, turned the little it takes (up to 8°) to set its lines of print level:
// the turn at which the most edges in its text box fall in the fewest rows (left as it is when no turn stands out)
export function upright(card) {
  const k = Math.min(1, 400 / card.width), w = Math.round(card.width * k), h = Math.round(card.height * k);
  const small = document.createElement("canvas"); small.width = w; small.height = h;
  const g = small.getContext("2d", {willReadFrequently: true});
  const score = deg => {
    g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = "#808080"; g.fillRect(0, 0, w, h);
    g.translate(w / 2, h / 2); g.rotate(deg * Math.PI / 180); g.drawImage(card, -w / 2, -h / 2, w, h);
    const d = g.getImageData(0, 0, w, h).data;
    let sc = 0;
    // (the text box, kept clear of the corners the turn leaves empty)
    for (let y = Math.round(h * .6); y < h * .93; y++) {
      let row = 0;
      for (let x = Math.round(w * .12); x < w * .88; x++) {
        const o = (y * w + x) * 4, u = o - w * 4;
        if (Math.abs((d[o] * 77 + d[o + 1] * 151 + d[o + 2] * 28) - (d[u] * 77 + d[u + 1] * 151 + d[u + 2] * 28)) > 18 * 256) row++;
      }
      sc += row * row;
    }
    return sc;
  };
  const tried = new Map(), at = deg => { if (!tried.has(deg)) tried.set(deg, score(deg)); return tried.get(deg); };
  let best = 0;
  for (let deg = -8; deg <= 8; deg += .5) if (at(deg) > at(best)) best = deg;
  if (Math.abs(best) >= 8 || at(best) < at(0) * 1.1) return card;
  for (const deg of [best - .25, best + .25]) if (at(deg) > at(best)) best = deg;
  const out = document.createElement("canvas"); out.width = card.width; out.height = card.height;
  const og = out.getContext("2d"); og.fillStyle = "#808080"; og.fillRect(0, 0, out.width, out.height);
  og.translate(out.width / 2, out.height / 2); og.rotate(best * Math.PI / 180); og.drawImage(card, -out.width / 2, -out.height / 2);
  out.card = card.card; out.whole = card.whole; out.turned = best;
  return out;
}

// ---------- ink: what's darker (or lighter) than round it ----------
function greyOf(c) {
  const W = c.width, H = c.height, d = c.getContext("2d", {willReadFrequently: true}).getImageData(0, 0, W, H).data, g = new Uint8Array(W * H);
  for (let i = 0; i < g.length; i++) g[i] = (77 * d[i * 4] + 151 * d[i * 4 + 1] + 28 * d[i * 4 + 2]) >> 8;
  return g;
}
// 1 where a pixel is at least k darker (light: lighter) than the average r round it
export function inkOf(g, W, H, r, light = false, k = 16) {
  const I = new Uint32Array((W + 1) * (H + 1)), m = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) { let row = 0; for (let x = 0; x < W; x++) { row += g[y * W + x]; I[(y + 1) * (W + 1) + x + 1] = I[y * (W + 1) + x + 1] + row; } }
  for (let y = 0; y < H; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(H, y + r + 1);
    for (let x = 0; x < W; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(W, x + r + 1), n = (x1 - x0) * (y1 - y0);
      const mean = (I[y1 * (W + 1) + x1] - I[y0 * (W + 1) + x1] - I[y1 * (W + 1) + x0] + I[y0 * (W + 1) + x0]) / n, v = g[y * W + x];
      if (light ? v > mean + k : v < mean - k) m[y * W + x] = 1;
    }
  }
  return m;
}
// ink in long straight runs taken away: a frame's edge or a rule a code's letters touch, so the letters stand apart
// (runs across longer than lx, down longer than ly)
export function unrule(m, W, H, lx, ly) {
  const out = m.slice();
  for (let y = 0; y < H; y++) for (let x = 0; x < W;) {
    if (!m[y * W + x]) { x++; continue; }
    let e = x; while (e < W && m[y * W + e]) e++;
    if (e - x > lx) out.fill(0, y * W + x, y * W + e);
    x = e;
  }
  for (let x = 0; x < W; x++) for (let y = 0; y < H;) {
    if (!m[y * W + x]) { y++; continue; }
    let e = y; while (e < H && m[e * W + x]) e++;
    if (e - y > ly) for (let k = y; k < e; k++) out[k * W + x] = 0;
    y = e;
  }
  return out;
}
// the marks: each patch of ink touching (corners count), its box and size. lab: each pixel's mark (0: none)
export function marksOf(m, W, H) {
  const lab = new Int32Array(W * H), up = [0];
  const top = a => { while (up[a] !== a) { up[a] = up[up[a]]; a = up[a]; } return a; };
  const join = (a, b) => { a = top(a); b = top(b); if (a !== b) { if (a < b) up[b] = a; else up[a] = b; } };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (!m[i]) continue;
    const l = x > 0 ? lab[i - 1] : 0, ul = y > 0 && x > 0 ? lab[i - W - 1] : 0, u = y > 0 ? lab[i - W] : 0, ur = y > 0 && x < W - 1 ? lab[i - W + 1] : 0;
    let t = l || ul || u || ur;
    if (!t) { t = up.length; up.push(t); }
    else { if (ul && ul !== t) join(t, ul); if (u && u !== t) join(t, u); if (ur && ur !== t) join(t, ur); }
    lab[i] = t;
  }
  const n = up.length, x0 = new Int32Array(n).fill(W), y0 = new Int32Array(n).fill(H), x1 = new Int32Array(n).fill(-1), y1 = new Int32Array(n).fill(-1), size = new Int32Array(n);
  for (let i = 0; i < lab.length; i++) {
    if (!lab[i]) continue;
    const t = lab[i] = top(lab[i]), x = i % W, y = (i / W) | 0;
    if (x < x0[t]) x0[t] = x; if (x > x1[t]) x1[t] = x; if (y < y0[t]) y0[t] = y; if (y > y1[t]) y1[t] = y; size[t]++;
  }
  const marks = [];
  for (let t = 1; t < n; t++) if (size[t]) marks.push({id: t, x0: x0[t], y0: y0[t], x1: x1[t], y1: y1[t], w: x1[t] - x0[t] + 1, h: y1[t] - y0[t] + 1, n: size[t], cy: (y0[t] + y1[t]) / 2});
  return {lab, marks};
}

// ---------- lines of small print ----------
// marks the size of letters (hMin to hMax tall), side by side in a row about as tall as each other: [{x0, y0, x1, y1, h, letters}]
export function linesOf(marks, hMin, hMax) {
  const ls = marks.filter(b => b.h >= hMin && b.h <= hMax && b.w <= 9 * b.h && b.n >= .08 * b.w * b.h && b.n <= .92 * b.w * b.h).sort((a, b) => a.x0 - b.x0);
  const up = ls.map((_, i) => i), top = a => { while (up[a] !== a) { up[a] = up[up[a]]; a = up[a]; } return a; };
  for (let i = 0; i < ls.length; i++) {
    const a = ls[i];
    let best = -1, gap = Infinity;
    for (let j = i + 1; j < ls.length; j++) {
      const b = ls[j], hm = Math.max(a.h, b.h);
      if (b.x0 - a.x1 > 2.4 * hm) break;
      if (b.x0 < a.x1 - .3 * hm || Math.abs(a.cy - b.cy) > .3 * hm || hm > 1.45 * Math.min(a.h, b.h)) continue;
      if (b.x0 - a.x1 < gap) { gap = b.x0 - a.x1; best = j; }
    }
    if (best >= 0) { const p = top(i), q = top(best); if (p !== q) up[Math.max(p, q)] = Math.min(p, q); }
  }
  const groups = new Map();
  ls.forEach((b, i) => { const t = top(i); if (!groups.has(t)) groups.set(t, []); groups.get(t).push(b); });
  // (a line's box, its letters' height, about how many letters, and how far it slopes: the slope through its marks'
  // middles)
  const boxOf = g => {
    const hs = g.map(b => b.h).sort((a, b) => a - b), h = hs[hs.length >> 1];
    const mx = g.reduce((s, b) => s + (b.x0 + b.x1) / 2, 0) / g.length, my = g.reduce((s, b) => s + b.cy, 0) / g.length;
    let sxy = 0, sxx = 0; for (const b of g) { const dx = (b.x0 + b.x1) / 2 - mx; sxy += dx * (b.cy - my); sxx += dx * dx; }
    return {x0: Math.min(...g.map(b => b.x0)), y0: Math.min(...g.map(b => b.y0)), x1: Math.max(...g.map(b => b.x1)), y1: Math.max(...g.map(b => b.y1)), h,
      letters: g.reduce((s, b) => s + Math.max(1, Math.round(b.w / (.75 * b.h))), 0), tilt: sxx ? Math.max(-.15, Math.min(.15, Math.atan(sxy / sxx))) : 0, marks: g};
  };
  const ok = ln => ln.letters >= 6 && ln.letters <= 16 && ln.x1 - ln.x0 >= 3.5 * ln.h;
  // (pieces of one line, broken where a letter or two didn't come out, joined: a line and the next in the same row
  // not far after it. Both the joined line and its pieces are looked at)
  const parts = [...groups.values()].map(boxOf).sort((a, b) => a.x0 - b.x0), up2 = parts.map((_, i) => i);
  const top2 = a => { while (up2[a] !== a) { up2[a] = up2[up2[a]]; a = up2[a]; } return a; };
  for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) {
    const a = parts[i], b = parts[j], hm = Math.max(a.h, b.h);
    if (b.x0 - a.x1 > 3 * hm) continue;
    if (b.x0 < a.x1 - .3 * hm || Math.abs((a.y0 + a.y1) - (b.y0 + b.y1)) / 2 > .4 * hm || hm > 1.4 * Math.min(a.h, b.h)) continue;
    const p = top2(i), q = top2(j); if (p !== q) up2[Math.max(p, q)] = Math.min(p, q);
  }
  const joined = new Map();
  parts.forEach((ln, i) => { const t = top2(i); if (!joined.has(t)) joined.set(t, []); joined.get(t).push(ln); });
  const lines = [];
  for (const g of joined.values()) {
    if (g.length > 1) { const ln = boxOf(g.flatMap(p => p.marks)); if (ok(ln)) lines.push(ln); }
    for (const p of g) if (ok(p)) lines.push(p);
  }
  for (const ln of lines) delete ln.marks;
  return lines;
}

// where the corner's two lines sit on a card, their middles as parts of the card's width and height: the number and
// rarity, then the set and language (and each again for a card upside down)
export const SPOTS = [{x: .14, y: .936}, {x: .2, y: .957}];
const near = (ln, W, H) => {
  const cx = (ln.x0 + ln.x1) / 2 / W, cy = (ln.y0 + ln.y1) / 2 / H;
  let d = Infinity, flip = false;
  for (const s of SPOTS) for (const f of [false, true]) {
    const e = Math.hypot(cx - (f ? 1 - s.x : s.x), (cy - (f ? 1 - s.y : s.y)) * 1.5);
    if (e < d) { d = e; flip = f; }
  }
  return {d, flip};
};

// a line cut out of the picture (ln: its box, and whether it's light on dark and upside down), its letters made `tall`
// pixels high, black on white: what's at least k darker (lighter) than round it (k 0: than the cut-off that best splits
// the line's own pixels in two), with whatever reaches in from round it (the edge of the art, a frame) taken away.
// soft: smoothed a little first, so a thin stroke doesn't break; bold: the letters thickened a pixel; grey: the
// letters as they look, grey and smooth, the rest white; tight: just the letters and a little white round them
export function lineCut(src, ln, {k = 8, grey = false, tight = false, tall: TALL = 32, soft = false, bold = false} = {}) {
  const {light, flip} = ln, tilt = ln.tilt || 0;
  // (cut round the line's middle, turned to make it level, upside down if it is)
  const s = Math.min(5, TALL / ln.h), px = 1.3 * ln.h, py = .8 * ln.h, lw = ln.x1 - ln.x0, lh = ln.y1 - ln.y0 - Math.abs(Math.sin(tilt)) * lw;
  const W = Math.max(8, Math.round((lw + 2 * px) * s)), H = Math.max(8, Math.round((Math.max(lh, ln.h) + 2 * py) * s));
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d", {willReadFrequently: true});
  g.fillStyle = "#808080"; g.fillRect(0, 0, W, H);
  g.imageSmoothingQuality = "high";
  g.translate(W / 2, H / 2);
  if (flip) g.rotate(Math.PI);
  g.rotate(-tilt); g.scale(s, s);
  if (soft) g.filter = "blur(" + (TALL / 32 / s).toFixed(2) + "px)";
  g.drawImage(src, -(ln.x0 + ln.x1) / 2, -(ln.y0 + ln.y1) / 2);
  const v = greyOf(c);
  // (the line itself, in the cut: its pixels split in two, letters and what's behind them)
  const cx0 = Math.round(px * s), cx1 = W - 1 - cx0, cy0 = Math.round(py * s), cy1 = H - 1 - cy0;
  const hist = new Float64Array(256);
  for (let y = Math.max(0, cy0); y <= Math.min(H - 1, cy1); y++) for (let x = Math.max(0, cx0); x <= Math.min(W - 1, cx1); x++) hist[v[y * W + x]]++;
  const cut = splitAt(hist);
  let m = k ? inkOf(v, W, H, Math.round(TALL * 1.2), light, k) : new Uint8Array(W * H);
  if (!k) for (let i = 0; i < m.length; i++) if (light ? v[i] > cut : v[i] <= cut) m[i] = 1;
  m = unrule(m, W, H, TALL * 4, TALL * 1.7);
  let {lab, marks} = marksOf(m, W, H);
  const fits = b => b.x0 > 0 && b.x1 < W - 1 && b.h <= TALL * 1.6 && b.w <= TALL * 4;
  let kept = marks.filter(b => fits(b) && b.y0 > 0 && b.y1 < H - 1 && b.cy >= cy0 - TALL * .3 && b.cy <= cy1 + TALL * .3);
  // (the row the letters stand in, from the letter-sized marks: what's outside it taken away, so a letter touching
  // the art's edge above or a rule below comes apart from it, and a rule along the row's top or foot too; then only
  // what's within it kept, not a speck, not a sliver of a rule)
  const letters = kept.filter(b => b.h >= TALL * .55 && b.h <= TALL * 1.5);
  if (letters.length >= 3) {
    const mid = a => a.sort((p, q) => p - q)[a.length >> 1], top = mid(letters.map(b => b.y0)), foot = mid(letters.map(b => b.y1));
    const y0 = Math.max(0, Math.round(top - TALL * .15)), y1 = Math.min(H - 1, Math.round(foot + TALL * .15)), edge = TALL * .18;
    for (let y = 0; y < H; y++) {
      if (y < y0 || y > y1) { m.fill(0, y * W, y * W + W); continue; }
      if (y > top + edge && y < foot - edge) continue;
      for (let x = 0; x < W;) { if (!m[y * W + x]) { x++; continue; } let e = x; while (e < W && m[y * W + e]) e++; if (e - x > TALL * 1.5) m.fill(0, y * W + x, y * W + e); x = e; }
    }
    ({lab, marks} = marksOf(m, W, H));
    kept = marks.filter(b => fits(b) && (b.w >= TALL * .25 || b.h >= TALL * .25) && !(b.h < TALL * .3 && b.w > TALL * .9));
  }
  let most = 0; for (const b of marks) if (b.id > most) most = b.id;
  const keep = new Uint8Array(most + 1);
  for (const b of kept) keep[b.id] = 1;
  // (in grey: the kept letters and a little round them, their grey stretched from the cut-off's far side to white)
  let lo = 255, hi = 0;
  if (grey) for (let i = 0; i < v.length; i++) if (keep[lab[i]] && lab[i]) { if (v[i] < lo) lo = v[i]; if (v[i] > hi) hi = v[i]; }
  const near = grey ? grow(lab, keep, W, H, 2) : bold ? grow(lab, keep, W, H, 1) : null;
  // (tight: just the letters' own box and a little white round it)
  let bx0 = 0, by0 = 0, bx1 = W - 1, by1 = H - 1;
  if (tight && kept.length) { bx0 = Math.min(...kept.map(b => b.x0)); by0 = Math.min(...kept.map(b => b.y0)); bx1 = Math.max(...kept.map(b => b.x1)); by1 = Math.max(...kept.map(b => b.y1)); }
  const pad = tight ? 10 : 12, out = document.createElement("canvas"); out.width = bx1 - bx0 + 1 + 2 * pad; out.height = by1 - by0 + 1 + 2 * pad;
  const og = out.getContext("2d"), im = og.createImageData(out.width, out.height), d = im.data;
  d.fill(255);
  for (let y = by0; y <= by1; y++) for (let x = bx0; x <= bx1; x++) {
    const i = y * W + x, o = ((y - by0 + pad) * out.width + x - bx0 + pad) * 4;
    if (!grey) { if (bold ? near[i] : lab[i] && keep[lab[i]]) d[o] = d[o + 1] = d[o + 2] = 0; continue; }
    if (!near[i]) continue;
    const t = light ? (hi - v[i]) / Math.max(1, hi - cut) : (v[i] - lo) / Math.max(1, cut - lo) * .5;
    d[o] = d[o + 1] = d[o + 2] = Math.max(0, Math.min(255, Math.round(t * 255)));
  }
  og.putImageData(im, 0, 0);
  return out;
}
// the cut-off that best splits a spread of greys in two (Otsu's)
function splitAt(hist) {
  let n = 0, sum = 0;
  for (let i = 0; i < 256; i++) { n += hist[i]; sum += i * hist[i]; }
  let best = 127, most = -1, n0 = 0, s0 = 0;
  for (let t = 0; t < 255; t++) {
    n0 += hist[t]; s0 += t * hist[t];
    const n1 = n - n0;
    if (!n0 || !n1) continue;
    const between = n0 * n1 * (s0 / n0 - (sum - s0) / n1) ** 2;
    if (between > most) { most = between; best = t; }
  }
  return best;
}
// the kept marks' pixels and those within r of them
function grow(lab, keep, W, H, r) {
  const out = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!(lab[y * W + x] && keep[lab[y * W + x]])) continue;
    for (let yy = Math.max(0, y - r); yy <= Math.min(H - 1, y + r); yy++) for (let xx = Math.max(0, x - r); xx <= Math.min(W - 1, x + r); xx++) out[yy * W + xx] = 1;
  }
  return out;
}

// the lines that could be a code, the likeliest first: on a card (stood upright), those where a code sits; on a photo
// looked over whole, the ones shaped most like a code. [{x0, y0, x1, y1, h, letters, light, flip}]
export function codeLines(src) {
  const W = src.width, H = src.height, g = greyOf(src), card = !!src.card;
  // (a code's letters are about a hundredth of a card's height; on a whole photo, any size from small to large)
  const hMin = card ? Math.max(5, H * .0055) : 6, hMax = card ? H * .02 : Math.max(40, Math.max(W, H) * .02), r = Math.round(card ? H * .02 : 20);
  const out = [];
  for (const light of [false, true]) {
    const {marks} = marksOf(unrule(inkOf(g, W, H, r, light), W, H, card ? Math.max(24, H * .026) : 36, hMax * 1.6), W, H);
    for (const ln of linesOf(marks, hMin, hMax)) {
      const shape = Math.abs(ln.letters - 8) / 8 + Math.abs((ln.x1 - ln.x0) / ln.h - 6) / 12;
      if (card) { const {d, flip} = near(ln, W, H); out.push({...ln, light, flip, d, score: d * 6 + shape + (light ? .15 : 0)}); }
      else out.push({...ln, light, flip: false, score: shape + (light ? .15 : 0)});
    }
  }
  return out.sort((a, b) => a.score - b.score);
}

// ---------- what was read: the real code it is ----------
// the real codes nearest what was read, allowing for what the reader mixes up (an E read as F, a 0 as O or D...), a
// letter missed or one too many, and stray marks either side: [{code, cost}], the nearest first (cost 0: read exactly;
// nothing past `most`). The codes are kept as a tree of their letters (BLMM-EN0...) so those starting alike are
// compared once
const LOOK = [["O0", .1], ["D0", .3], ["Q0", .3], ["U0", .4], ["DO", .3], ["QO", .3], ["UO", .4], ["C0", .5], ["CO", .4], ["CG", .4], ["G6", .35],
  ["I1", .15], ["L1", .3], ["T1", .4], ["J1", .5], ["IL", .3], ["IT", .4], ["IJ", .5], ["LT", .5], ["S5", .25], ["B8", .3], ["Z2", .3],
  ["EF", .3], ["ET", .4], ["EI", .45], ["EL", .45], ["EC", .5], ["MN", .5], ["NH", .5], ["MW", .5], ["NW", .5], ["A4", .5], ["L4", .6], ["KX", .5],
  ["VY", .5], ["Y9", .5], ["R8", .6], ["B3", .6], ["83", .6], ["Z7", .5], ["T7", .5], ["S3", .6]];
const ALIKE = new Map();
for (const [[x, y], c] of LOOK) { ALIKE.set(x + y, c); ALIKE.set(y + x, c); }
const subCost = (x, y) => x === y ? 0 : (ALIKE.get(x + y) ?? 1);
const missCost = ch => ch === "-" ? .3 : .9, extraCost = ch => ch === "-" || ch === " " ? .2 : .7;
let tree = null, treeFor = null;
function treeOf(known) {
  if (treeFor === known) return tree;
  tree = {kids: new Map(), code: null};
  for (const k of known) { let n = tree; for (const ch of k) { if (!n.kids.has(ch)) n.kids.set(ch, {kids: new Map(), code: null}); n = n.kids.get(ch); } n.code = k; }
  treeFor = known;
  return tree;
}
export function nearestCodes(text, known, most = 1.6) {
  const t = String(text || "").toUpperCase().replace(/[—–_~=]/g, "-").replace(/[^A-Z0-9\- ]/g, " ").replace(/ +/g, " ").trim();
  const m = t.length, out = new Map();
  if (m < 4) return [];
  // (stray marks touching the code, before it or after it, cost a little each: what's read past a space doesn't)
  const sep = j => j <= 0 || j > m || t[j - 1] === " ";
  const before = new Float64Array(m + 1), after = new Float64Array(m + 1);
  for (let j = 0; j <= m; j++) { let n = 0; for (let q = j; q >= 1 && !sep(q); q--) n++; before[j] = Math.min(1, .5 * n); }
  for (let j = 0; j <= m; j++) { let n = 0; for (let q = j + 1; q <= m && !sep(q); q++) n++; after[j] = Math.min(1, .5 * n); }
  const walk = (node, prev) => {
    for (const [ch, kid] of node.kids) {
      const row = new Float64Array(m + 1);
      row[0] = prev[0] + missCost(ch);
      let low = row[0];
      for (let j = 1; j <= m; j++) {
        row[j] = Math.min(prev[j - 1] + subCost(ch, t[j - 1]), prev[j] + missCost(ch), row[j - 1] + extraCost(t[j - 1]));
        if (row[j] < low) low = row[j];
      }
      if (low > most) continue;
      if (kid.code) { let c = Infinity; for (let j = 1; j <= m; j++) c = Math.min(c, row[j] + after[j]); if (c <= most) out.set(kid.code, Math.min(out.get(kid.code) ?? Infinity, c)); }
      if (kid.kids.size) walk(kid, row);
    }
  };
  walk(treeOf(known), before);
  return [...out].map(([code, cost]) => ({code, cost: Math.round(cost * 100) / 100})).sort((a, b) => a.cost - b.cost || a.code.localeCompare(b.code));
}

// ---------- reading a card ----------
// card: the card upright, or a whole photo (a canvas). The likeliest lines are each read two ways; one that reads
// near a code is read more ways (cut darker or lighter, the letters alone or with room round them, bigger or smaller,
// read as a line or as raw text). Every reading counts towards each real code near it, the nearer the more (so
// readings each a little wrong, in different places, still add up to the right code), until one code is well ahead.
// {code, maybe, tried}: code null when none was well ahead; maybe: the few nearest then (none if there were more than
// a few as near), for you to choose from. At most `most` lines are read
export const FIRST = [{k: 12, tight: true, psm: "7", tall: 44}, {k: 12, tight: true, psm: "13"}];
export const MORE = [{k: 12, psm: "7"}, {k: 12, bold: true, tight: true, psm: "13"}, {k: 12, soft: true, tight: true, psm: "13"}, {k: 8, tight: true, psm: "7"}, {k: 0, tight: true, psm: "7"},
  {k: 8, tight: true, psm: "7", tall: 44}, {k: 8, grey: true, tight: true, psm: "7"}, {k: 12, bold: true, tight: true, psm: "7", tall: 44}, {k: 0, tight: true, psm: "13"}];
const REACH = 2.6, CLOSE = .8;
async function readWith(c, psm) {
  const w = await reader();
  await w.setParameters({tessedit_pageseg_mode: psm});
  return (await w.recognize(c)).data.text;
}
// what a line of the corner's print says: collector numbers ("0107 R", "107/281" -> "107") and set codes ("DSK • EN
// JOHN AVON" -> "DSK"; not a language, not a word the size of a name)
const LANGS = new Set(["EN", "JP", "JA", "DE", "FR", "IT", "ES", "PT", "RU", "KO", "CS", "CT", "PH", "SP", "ENG"]);
const LANGISH = new Set([...LANGS, "FN", "EM", "FM", "EW", "LN", "IP", "JF"]);   // (a language, or how the reader often sees one)
export function cornerOf(text) {
  const nums = [], codes = [];
  for (const line of String(text || "").toUpperCase().replace(/[—–_~=]/g, "-").split(/\n+/)) {
    const t = line.trim();
    if (!t) continue;
    // (a number: up to four digits at the line's start, with "/281" or a rarity letter after it, or nothing)
    const m = /^[^A-Z0-9]*0*(\d{1,4})(?=\s*\/\s*\d|\s+[CURMSLPTB]\b|\s*$)/.exec(t);
    if (m) nums.push(String(+m[1]));
    // (a set code: the line's first word, three to five letters and digits starting with a letter, with its language
    // after it, "DSK • EN": the line on an older card is just the artist's name, which isn't a set)
    const ws = t.split(/[^A-Z0-9]+/).filter(Boolean), w = ws[0];
    if (w && /^[A-Z][A-Z0-9]{2,4}$/.test(w) && !LANGS.has(w) && ws.slice(1, 3).some(x => LANGISH.has(x))) codes.push(w);
  }
  return {nums: nums.slice(0, 2), codes: codes.slice(0, 2)};
}
// the corner's two lines as they are on a card lined up with the outline (bottom left; flip: a card upside down, top
// right, turned round), made black letters on white about `tall` pixels high: what's on the less common side of the
// cut-off that best splits the corner's pixels in two (moved by k) is ink, so white print on the black border and
// black print on a white one both come out right
export function cornerCut(src, {flip = false, k = 0, tall = 40, dy = 0} = {}) {
  const W = src.width, H = src.height, bx = .025, by = .918 + dy, bw = .58, bh = .066;
  const sx = W * (flip ? 1 - bx - bw : bx), sy = H * (flip ? 1 - by - bh : by), sw = W * bw, sh = H * bh, scale = tall * 2.4 / sh;
  const c = document.createElement("canvas");
  c.width = Math.round(sw * scale); c.height = Math.round(sh * scale);
  const g = c.getContext("2d", {willReadFrequently: true});
  g.imageSmoothingQuality = "high";
  if (flip) { g.translate(c.width, c.height); g.rotate(Math.PI); }
  g.drawImage(src, sx, sy, sw, sh, 0, 0, c.width, c.height);
  g.setTransform(1, 0, 0, 1, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height), px = d.data, n = c.width * c.height, grey = new Uint8Array(n), hist = new Float64Array(256);
  for (let i = 0; i < n; i++) { const v = (px[4 * i] * 299 + px[4 * i + 1] * 587 + px[4 * i + 2] * 114) / 1000 | 0; grey[i] = v; hist[v]++; }
  let sum = 0, sumB = 0, wB = 0, best = -1, t = 128;
  for (let v = 0; v < 256; v++) sum += v * hist[v];
  for (let v = 0; v < 256; v++) {
    wB += hist[v]; if (!wB) continue;
    const wF = n - wB; if (!wF) break;
    sumB += v * hist[v];
    const between = wB * wF * Math.pow(sumB / wB - (sum - sumB) / wF, 2);
    if (between > best) { best = between; t = v; }
  }
  let dark = 0;
  for (let i = 0; i < n; i++) if (grey[i] <= t) dark++;
  const inkDark = dark < n / 2, cut = t + (inkDark ? -k : k);
  const ink = new Uint8Array(n);
  for (let i = 0; i < n; i++) ink[i] = (inkDark ? grey[i] <= cut : grey[i] > cut) ? 1 : 0;
  // (a row that's mostly ink is no line of print: the edge of the frame or the text box reaching in. Left white)
  for (let y = 0; y < c.height; y++) { let m = 0; for (let x = 0; x < c.width; x++) m += ink[y * c.width + x]; if (m > c.width * .5) for (let x = 0; x < c.width; x++) ink[y * c.width + x] = 0; }
  for (let i = 0; i < n; i++) { px[4 * i] = px[4 * i + 1] = px[4 * i + 2] = ink[i] ? 0 : 255; px[4 * i + 3] = 255; }
  g.putImageData(d, 0, 0);
  return c;
}
// (the corner a little higher and lower too, for a card not quite lined up)
export const CORNER = [{k: 0}, {dy: -.016}, {dy: .012}, {k: 18}, {k: -18}, {k: 0, tall: 54}, {dy: -.03}];
export async function readCard(card, known, ocr, most) {
  ocr = ocr || readWith;
  most = most || (card.card ? 8 : 24);
  if (card.card) card = upright(card);
  const tried = [], votes = new Map(), near = [], nums = [], codes = [], loose = !card.card;
  const ranked = () => [...votes].sort((a, b) => b[1] - a[1]);
  const ahead = (need, by) => { const [p, q] = ranked(); return p && p[1] >= need && p[1] - (q ? q[1] : 0) >= by ? p[0] : null; };
  // (each pair of a number and a set code read, on the same line or the corner's other one, counts towards the card
  // numbers near it: a new reading's numbers with every code read so far, its codes with every number)
  // (only close pairs count: with every Magic card number there is to match, a loose one finds a wrong card)
  // (an exact reading counts most; one a letter out, much less)
  // (on a whole photo, where any print on it might be read, only exact pairs)
  const close = loose ? .35 : CLOSE;
  const vote = (code, num) => { let best = Infinity; for (const h of nearestCodes(code + "-" + num, known, close)) { votes.set(h.code, (votes.get(h.code) || 0) + REACH * (1 - h.cost / (CLOSE + .2))); best = Math.min(best, h.cost); } return best; };
  const sure = () => loose ? ahead(6, 3) : ahead(4, 2.2);
  // (a card lined up with the outline: its corner read as a block of two lines, the right way up, then upside down)
  if (card.card) for (const flip of [false, true]) {
    for (const way of CORNER) {
      const text = String(await ocr(cornerCut(card, Object.assign({flip}, way)), "6")).trim();
      tried.push(text);
      const got = cornerOf(text);
      for (const c of got.codes) for (const n of got.nums) vote(c, n);
      const code = sure();
      if (code) return {code, maybe: [], tried};
      if (way === CORNER[2] && !votes.size) break;   // (nothing like it three times: not this way up)
    }
  }
  // (a lined-up card: just the lines in its corner; a whole photo: the ones shaped most like the corner's print)
  for (const ln of codeLines(card).filter(l => loose || l.d <= .1).slice(0, most)) {
    let nearest = Infinity;
    for (const way of FIRST.concat(MORE)) {
      // (a line with nothing like a number or a set code after the first two ways is left)
      if (way === MORE[0] && nearest > 1.4) break;
      const text = String(await ocr(lineCut(card, ln, way), way.psm)).trim();
      tried.push(text);
      const got = cornerOf(text);
      if (got.nums.length || got.codes.length) nearest = Math.min(nearest, 1);
      // (on a whole photo, a number and a code read apart could be any two bits of print: only ones read together count;
      // the card round them is read as a card after)
      for (const n of got.nums) for (const c of loose ? got.codes : codes.concat(got.codes)) nearest = Math.min(nearest, vote(c, n));
      if (!loose) for (const c of got.codes) for (const n of nums) nearest = Math.min(nearest, vote(c, n));
      nums.push(...got.nums); codes.push(...got.codes);
      const code = sure();
      if (code) return {code, maybe: [], tried};
    }
    if (nearest <= 2) near.push({ln, nearest});
  }
  // (on a whole photo: the card round each of the lines that read nearest a number, cut out as if it were the corner's
  // first line or its second, and read as a card)
  if (!card.card) for (const {ln} of near.sort((a, b) => a.nearest - b.nearest).slice(0, 2)) for (const spot of SPOTS) {
    const r = await readCard(cardAround(card, ln, spot), known, ocr, 4);
    tried.push(...r.tried);
    if (r.code) return {code: r.code, maybe: [], tried};
  }
  const code = loose ? ahead(5, 2.5) : ahead(2.5, 1.5), r = ranked(), near2 = r.filter(([, v]) => v >= 3.5 && v >= r[0][1] - 1.5), maybe = code || near2.length > 3 ? [] : near2.map(([c]) => c);
  // (a card found on a photo that read nothing near a code: maybe it wasn't the card. The photo looked over whole)
  if (!code && !maybe.length && card.whole) { const w = await readCard(card.whole, known, ocr); return {...w, tried: tried.concat(w.tried)}; }
  return {code, maybe, tried, top: r.slice(0, 4).map(([c, v]) => c + ":" + v.toFixed(1))};
}
// the card round a line on a photo, if the line is the corner's print where `spot` is (its letters are about 1/60 of a
// card's height), stood upright like a card lined up with the camera's outline
export function cardAround(src, ln, spot, W = 1000) {
  const Hc = ln.h / .017, Wc = Hc * CARD, t = ln.tilt || 0;
  const ux = (.5 - spot.x) * Wc, uy = (.5 - spot.y) * Hc;
  const cx = (ln.x0 + ln.x1) / 2 + ux * Math.cos(t) - uy * Math.sin(t), cy = (ln.y0 + ln.y1) / 2 + ux * Math.sin(t) + uy * Math.cos(t);
  const c = document.createElement("canvas"); c.width = W; c.height = Math.round(W / CARD);
  const g = c.getContext("2d");
  g.fillStyle = "#808080"; g.fillRect(0, 0, c.width, c.height);
  g.translate(c.width / 2, c.height / 2); g.scale(W / (Wc * 1.06), W / (Wc * 1.06)); g.rotate(-t); g.drawImage(src, -cx, -cy);
  c.card = true;
  return c;
}
