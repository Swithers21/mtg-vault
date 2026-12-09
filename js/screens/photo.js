// Your own photo of a card: take one of your copy, or choose a picture (a scan you saved, say), line the card up with
// the card-shaped frame, and it's the picture shown for this printing everywhere in the app, and on your other devices
// too when sync is on (photos.js). A card found on the picture (scan.js: one on a scan, say) starts lined up already.
import {html, useState, useEffect, useRef, useLayoutEffect, Icon, toast, cleanName, labelOf} from "../ui.js";
import {ownPhoto, savePhoto, removePhoto} from "../photos.js";
import {syncOn} from "../sync.js";
import {findCards, viewFor, cutApart, backgroundOf} from "../scan.js";

export const OUT_W = 1180, OUT_H = 1720; // (the picture kept: a Yu-Gi-Oh! card is 59 x 86 mm; sharp right across the Duo's
                                         // screen when it's seen up close)
const QUALITY = 0.92;                    // (JPEG: fine detail kept)
const MAX_SIDE = 2000;                   // (a big camera photo is lined up on a copy this small: quick to move about on a
                                         // phone; it's saved from the photo itself, full size)
const FULL_MAX = 40e6;                   // (a photo up to this many pixels is read full size to save from: a scanner's
                                         // whole glass at 600 dpi is 36 million)
const ZMIN = 0.5, ZMAX = 10;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// a chosen file, the right way up, as a canvas (no bigger than max on its long side)
export async function readPicture(file, max = MAX_SIDE) {
  let img = null;
  if (typeof createImageBitmap === "function") { try { img = await createImageBitmap(file, {imageOrientation: "from-image"}); } catch (e) { img = null; } }
  if (!img) {
    img = await new Promise((res, rej) => {
      const url = URL.createObjectURL(file), i = new Image();
      i.onload = () => { URL.revokeObjectURL(url); res(i); };
      i.onerror = () => { URL.revokeObjectURL(url); rej(new Error("not a picture")); };
      i.src = url;
    });
  }
  const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
  if (!w || !h) throw new Error("not a picture");
  const k = Math.min(1, max / Math.max(w, h)), c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
  if (img.close) img.close();
  c.original = {file, w, h};   // (to save from, full size)
  return c;
}
// the picture full size, to save from (read once, kept with its copy till dropFull): a copy made smaller than the photo
// itself, of a photo not too big to read whole; otherwise (or if it won't read) the copy
export function fullOf(src) {
  const o = src.original;
  if (!o || src.width >= o.w || o.w * o.h > FULL_MAX || typeof createImageBitmap !== "function") return Promise.resolve(src);
  if (!src.full) src.full = createImageBitmap(o.file, {imageOrientation: "from-image"})
    .then(b => Math.abs(b.width / b.height - src.width / src.height) < 0.01 ? b : (b.close(), src), () => src);
  return src.full;
}
export function dropFull(src) { if (src && src.full) { src.full.then(b => { if (b !== src && b.close) b.close(); }); src.full = null; } }
// the picture kept: the frame's view drawn from the picture full size
export async function renderPhoto(src, v) {
  const c = document.createElement("canvas");
  c.width = OUT_W; c.height = OUT_H;
  drawInto(c.getContext("2d"), OUT_W, OUT_H, await fullOf(src), v);
  return c;
}

// the picture in a W x H frame. v: z its zoom (1: it just covers the frame), x and y how far its middle is moved (in
// frame widths), r quarter turns, a a little more turn (radians: a card lying crooked on a scan, put straight)
export function drawInto(ctx, W, H, src, v) {
  const turned = v.r % 2 !== 0, iw = turned ? src.height : src.width, ih = turned ? src.width : src.height;
  const s = Math.max(W / iw, H / ih) * v.z;
  ctx.fillStyle = "#16181c";
  ctx.fillRect(0, 0, W, H);
  ctx.save();
  ctx.translate(W / 2 + v.x * W, H / 2 + v.y * W);
  ctx.rotate(v.r * Math.PI / 2 + (v.a || 0));
  ctx.scale(s, s);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src, -src.width / 2, -src.height / 2);
  ctx.restore();
}

// the view to start a picture at: its biggest card, lined up (no card found: the whole picture)
export function startView(src) {
  const cards = findCards(src);
  if (!cards.length) return undefined;
  const big = cards.reduce((a, b) => b.w * b.h > a.w * a.h ? b : a);
  return viewFor(src, big, OUT_W, OUT_H);
}

export function PhotoSheet({p, onClose}) {
  const mine = ownPhoto(p.id);
  const [src, setSrc] = useState(null);
  const [start, setStart] = useState(undefined);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const camera = useRef(null), files = useRef(null);
  const touch = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
  const chosen = async e => {
    const f = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!f) return;
    setErr(""); setBusy(true);
    try { const c = await readPicture(f); setStart(startView(c)); setSrc(c); } catch (x) { setErr("Card Vault can't open that file as a picture. Try a JPEG or PNG."); }
    setBusy(false);
  };
  const save = blob => { savePhoto(p, blob); toast("Saved your photo of " + cleanName(p.name)); dropFull(src); onClose(); };
  const drop = () => { toast("Removed your photo", removePhoto(p)); onClose(); };
  const find = "https://yugipedia.com/index.php?search=" + encodeURIComponent(p.number || cleanName(p.name));
  return html`<div class="scrim" onClick=${onClose}></div>
    <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="photoTitle">
      <div class="grabber"></div>
      <div class="sheet-head"><h2 id="photoTitle">${src ? "Line up the card" : mine ? "Your photo" : "Add your photo"}</h2><button class="icon-btn" type="button" onClick=${onClose} aria-label="Close"><${Icon} name="close"/></button></div>
      <input type="file" accept="image/*" capture="environment" hidden ref=${camera} onChange=${chosen}/>
      <input type="file" accept="image/*" hidden ref=${files} onChange=${chosen} data-photo-file/>
      ${src ? html`<${Cropper} src=${src} start=${start} onSave=${save} onAgain=${() => { dropFull(src); setSrc(null); }}/>` : html`
        <p class="hint" style="margin-top:0">${[cleanName(p.name), p.number, labelOf(p)].filter(Boolean).join(" · ")}</p>
        ${mine ? html`<div class="photo-now"><img src=${mine} alt="Your photo of this card"/></div>` : null}
        <p class="hint">Take a photo of your copy, or choose a picture of this exact printing. It's the picture Card Vault shows for it everywhere${syncOn() ? ", on your other devices too" : ""}.</p>
        <div class="btn-row">
          ${touch ? html`<button class="btn btn-ink" type="button" disabled=${busy} onClick=${() => camera.current.click()}><${Icon} name="camera"/>${mine ? "Take a new photo" : "Take a photo"}</button>` : null}
          <button class=${touch ? "btn" : "btn btn-ink"} type="button" disabled=${busy} onClick=${() => files.current.click()}>Choose a picture</button>
          ${mine ? html`<button class="btn btn-quiet" type="button" onClick=${drop}><${Icon} name="trash"/>Remove your photo</button>` : null}
        </div>
        ${busy ? html`<p class="hint" role="status">Opening the picture…</p>` : null}
        ${err ? html`<p class="hint" role="alert">${err}</p>` : null}
        <p class="hint">No copy to photograph? Yugipedia has scans of most printings: <a href=${find} target="_blank" rel="noopener">look up ${p.number || "this card"} on Yugipedia</a>, save the scan, then choose it here.</p>
        <p class="hint">Scanned lots of cards? <a href="#/scans">Add photos from all your scans at once</a>.</p>`}
    </div>`;
}

// lining the picture up: drag it, pinch or scroll (or the slider) to zoom, turn it a quarter at a time or upside down.
// start: the view to begin at (a card found on it, lined up); what's given between (children) comes before the buttons
// the card nearest the middle of the frame (v: how the picture's shown in it), looked for round where the frame is on
// the picture, and about the frame's size: {cx, cy, w, h, angle} on the picture, or null (none to be found there)
export function cardNear(src, v) {
  const turned = v.r % 2 !== 0, iw = turned ? src.height : src.width, ih = turned ? src.width : src.height;
  const s = Math.max(OUT_W / iw, OUT_H / ih) * v.z, th = v.r * Math.PI / 2 + (v.a || 0);
  // (the frame's middle on the picture: the frame shows each point P at its middle + its move + P turned and scaled)
  const dx = -v.x * OUT_W, dy = -v.y * OUT_W, c = Math.cos(-th), sn = Math.sin(-th);
  const px = src.width / 2 + (c * dx - sn * dy) / s, py = src.height / 2 + (sn * dx + c * dy) / s;
  const fw = OUT_W / s, fh = OUT_H / s, side = Math.max(fw, fh) * 1.6;
  const x0 = Math.max(0, px - side / 2), y0 = Math.max(0, py - side / 2), x1 = Math.min(src.width, px + side / 2), y1 = Math.min(src.height, py + side / 2);
  if (x1 - x0 < 8 || y1 - y0 < 8) return null;
  const k = Math.min(1, 1400 / Math.max(x1 - x0, y1 - y0)), cut = document.createElement("canvas");
  cut.width = Math.max(1, Math.round((x1 - x0) * k)); cut.height = Math.max(1, Math.round((y1 - y0) * k));
  cut.getContext("2d").drawImage(src, x0, y0, x1 - x0, y1 - y0, 0, 0, cut.width, cut.height);
  // (the whole picture's background, not round the cut's edge: on a page of cards packed close, that's other cards.
  // Those found on it as usual, and those cut apart along the lines of background between them)
  const bg = src.bg || (src.bg = backgroundOf(src));
  const near = findCards(cut, bg).concat(cutApart(cut, bg)).map(f => ({cx: x0 + f.cx / k, cy: y0 + f.cy / k, w: f.w / k, h: f.h / k, angle: f.angle}))
    .filter(f => f.w * f.h > fw * fh * .2 && f.w * f.h < fw * fh * 4)
    .sort((a, b) => Math.hypot(a.cx - px, a.cy - py) - Math.hypot(b.cx - px, b.cy - py));
  return near[0] || null;
}

// take: given a ref, it's handed a way to make the photo as framed (for a save from outside: () => a JPEG blob, or null)
export function Cropper({src, start, onSave, onAgain, saveLabel, canSave = true, take, children}) {
  const box = useRef(null), cv = useRef(null), pts = useRef(new Map());
  const [v, setV] = useState(() => Object.assign({z: 1, x: 0, y: 0, r: 0, a: 0}, start || {}));
  const [W, setW] = useState(0);
  useLayoutEffect(() => {
    const ro = new ResizeObserver(e => setW(Math.round(e[0].contentRect.width)));
    ro.observe(box.current);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    const c = cv.current;
    if (!c || !W) return;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    c.width = Math.round(W * dpr); c.height = Math.round(W * OUT_H / OUT_W * dpr);
    drawInto(c.getContext("2d"), c.width, c.height, src, v);
  }, [W, v, src]);
  // (zooming keeps the middle of the frame where it is; dx, dy: moved as well, in frame widths)
  const zoomBy = (k, dx, dy) => setV(o => { const z = clamp(o.z * k, ZMIN, ZMAX), f = z / o.z; return Object.assign({}, o, {z, x: o.x * f + (dx || 0), y: o.y * f + (dy || 0)}); });
  const zoomTo = z => setV(o => { const n = clamp(z, ZMIN, ZMAX), f = n / o.z; return Object.assign({}, o, {z: n, x: o.x * f, y: o.y * f}); });
  const moveBy = (dx, dy) => setV(o => Object.assign({}, o, {x: o.x + dx, y: o.y + dy}));
  const down = e => { e.currentTarget.setPointerCapture(e.pointerId); pts.current.set(e.pointerId, [e.clientX, e.clientY]); };
  const move = e => {
    const m = pts.current;
    if (!m.has(e.pointerId) || !W) return;
    const before = [...m.values()], [ox, oy] = m.get(e.pointerId);
    m.set(e.pointerId, [e.clientX, e.clientY]);
    if (m.size === 1) return moveBy((e.clientX - ox) / W, (e.clientY - oy) / W);
    const after = [...m.values()], d0 = Math.hypot(before[0][0] - before[1][0], before[0][1] - before[1][1]), d1 = Math.hypot(after[0][0] - after[1][0], after[0][1] - after[1][1]);
    if (d0 > 0) zoomBy(d1 / d0, (e.clientX - ox) / W / 2, (e.clientY - oy) / W / 2);
  };
  const up = e => pts.current.delete(e.pointerId);
  const wheel = e => { e.preventDefault(); zoomBy(Math.exp(-e.deltaY * 0.0015)); };
  const key = e => {
    const step = e.shiftKey ? 0.05 : 0.01, k = {ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step]}[e.key];
    if (k) { e.preventDefault(); moveBy(k[0], k[1]); } else if (e.key === "+" || e.key === "=") zoomBy(1.05); else if (e.key === "-") zoomBy(1 / 1.05);
  };
  const turn = () => setV(o => ({z: 1, x: 0, y: 0, r: (o.r + 1) % 4, a: 0}));
  // (upside down: the same card, the same size, turned round the frame's middle)
  const flip = () => setV(o => Object.assign({}, o, {r: (o.r + 2) % 4, x: -o.x, y: -o.y}));
  // (lined up for you: the card you've put in the frame, roughly, straightened and its edges put to the frame's)
  const lineUp = () => { const k = cardNear(src, v); if (k) setV(viewFor(src, k, OUT_W, OUT_H)); else toast("Couldn't find the card's edges there. Move it into the frame, or line it up by hand."); };
  const [saving, setSaving] = useState(false);
  if (take) take.current = async () => { const c = await renderPhoto(src, v); return new Promise(res => c.toBlob(res, "image/jpeg", QUALITY)); };
  const save = async () => {
    setSaving(true);
    const c = await renderPhoto(src, v);
    c.toBlob(b => { setSaving(false); if (b) onSave(b); else toast("Couldn't save that photo. Try again."); }, "image/jpeg", QUALITY);
  };
  return html`<div class="crop" ref=${box}>
      <canvas ref=${cv} class="crop-canvas" tabindex="0" role="img" aria-label="Your picture in a card-shaped frame. Drag or use the arrow keys to move it; pinch, scroll or use the slider to zoom."
        style=${W ? "height:" + Math.round(W * OUT_H / OUT_W) + "px" : ""}
        onPointerDown=${down} onPointerMove=${move} onPointerUp=${up} onPointerCancel=${up} onWheel=${wheel} onKeyDown=${key}></canvas></div>
    <p class="hint">Move the picture until the card's edges meet the frame's, or put the card in the frame and tap Line it up.</p>
    <label class="field"><span>Zoom</span><input type="range" min=${ZMIN} max=${Math.max(4, Math.ceil(((start && start.z) || 1) * 1.5))} step="0.01" value=${v.z} aria-label="Zoom" onInput=${e => zoomTo(+e.target.value)}/></label>
    ${children}
    <div class="btn-row"><button class="btn btn-ink" type="button" disabled=${!canSave || saving} onClick=${save}>${saving ? "Saving…" : saveLabel || "Save photo"}</button>
      <button class="btn" type="button" onClick=${lineUp}>Line it up</button>
      <button class="btn" type="button" onClick=${flip}>Upside down</button>
      <button class="btn" type="button" onClick=${turn}>Turn</button>
      ${onAgain ? html`<button class="btn btn-quiet" type="button" onClick=${onAgain}>Pick another</button>` : null}</div>`;
}
