// Point the camera at a card: line it up with the outline and tap the button; its set and number are read from the
// bottom left corner (cardread.js) and the printings with that number come up to pick from (English and Japanese).
// Or choose a photo you've taken.
// Used to add a card, and at a card show for the stack (where it stays open for the next card).
import {html, useState, useEffect, useRef, Icon, Sleeve, money, cleanName, labelOf} from "../ui.js";
import {search, allCodes, priceOf} from "../data.js";
import {reader, readerLoaded, guided, onPhoto, readCard} from "../cardread.js";

const imageOf = file => new Promise((ok, no) => { const u = URL.createObjectURL(file), im = new Image(); im.onload = () => { ok(im); setTimeout(() => URL.revokeObjectURL(u), 1000); }; im.onerror = () => no(new Error("not a picture")); im.src = u; });

export function CameraSheet({title, onPick, onClose, keepOpen}) {
  const video = useRef(null), view = useRef(null), guide = useRef(null), stream = useRef(null);
  const [phase, setPhase] = useState("starting");     // starting, live, nocam (no camera: a photo instead), reading, found, none
  const [found, setFound] = useState(null);           // {code, items}
  const [note, setNote] = useState("");
  const [ready, setReady] = useState(readerLoaded);
  const back = () => { setFound(null); setPhase(stream.current ? "live" : "nocam"); };
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error("no camera here");
        const s = await navigator.mediaDevices.getUserMedia({video: {facingMode: {ideal: "environment"}, width: {ideal: 1920}, height: {ideal: 1440}}, audio: false});
        if (!live) { s.getTracks().forEach(t => t.stop()); return; }
        stream.current = s;
        video.current.srcObject = s;
        await video.current.play().catch(() => {});
        setPhase("live");
      } catch (e) { if (live) setPhase("nocam"); }
    })();
    // (the reader and every card number, getting ready meanwhile)
    Promise.all([reader(), allCodes()]).then(() => live && setReady(true), () => {});
    const k = e => { if (e.key === "Escape") onClose(); };
    addEventListener("keydown", k);
    return () => { live = false; removeEventListener("keydown", k); if (stream.current) stream.current.getTracks().forEach(t => t.stop()); stream.current = null; };
  }, []);
  const read = async card => {
    setPhase("reading"); setNote("");
    try {
      const known = await allCodes();
      // (the code; or, when the reading couldn't be sure, the two or three it's nearest)
      const {code, maybe} = await readCard(card, known);
      const codes = code ? [code] : maybe || [];
      if (!codes.length) { setPhase("none"); return; }
      const items = [];
      for (const c of codes) { const r = await search(c, {limit: 40, cards: true}); items.push(...r.items.filter(p => String(p.number || "").toUpperCase() === c)); }
      setFound({code: codes.join(" or "), items, sure: !!code});
      setPhase(items.length ? "found" : "none");
    } catch (e) { setNote("The reader couldn't start (" + (e.message || e) + "). It loads again when you're online."); setPhase("none"); }
  };
  // (the frame, and the part of it inside the outline: the video fills its box, cut to fit)
  const snap = () => {
    const v = video.current, vw = v.videoWidth, vh = v.videoHeight;
    if (!vw || !vh) return;
    const frame = document.createElement("canvas");
    frame.width = vw; frame.height = vh;
    frame.getContext("2d").drawImage(v, 0, 0, vw, vh);
    const r = view.current.getBoundingClientRect(), g = guide.current.getBoundingClientRect();
    const s = Math.max(r.width / vw, r.height / vh), ox = (r.width - vw * s) / 2, oy = (r.height - vh * s) / 2;
    read(guided(frame, {x: (g.left - r.left - ox) / s, y: (g.top - r.top - oy) / s, w: g.width / s, h: g.height / s}));
  };
  const photo = async e => {
    const f = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!f) return;
    try { read(onPhoto(await imageOf(f))); } catch (err) { setNote("That file isn't a picture MTG Vault can open."); setPhase("none"); }
  };
  const pick = p => {
    onPick(p);
    if (keepOpen) { setNote("Added " + cleanName(p.name) + ". Next card?"); back(); } else onClose();
  };
  const shooting = phase === "live" || phase === "starting";
  return html`<div class="cam" role="dialog" aria-modal="true" aria-label=${title}>
    <div class="cam-view" ref=${view}>
      <video class="cam-video" ref=${video} playsinline muted autoplay aria-hidden="true"></video>
      ${phase === "starting" || stream.current ? html`<div class="cam-guide" ref=${guide} aria-hidden="true"><i></i><i></i><i></i><i></i></div>` : null}
      ${phase === "nocam" ? html`<div class="cam-nocam"><b>The camera isn't available here.</b><span>Take a photo of the card (just the one, filling most of the photo) and choose it.</span></div>` : null}
    </div>
    <div class="cam-top"><button class="icon-btn" type="button" onClick=${onClose} aria-label="Close the camera"><${Icon} name="close"/></button><h2>${title}</h2></div>
    <div class="cam-panel" aria-live="polite">
      ${shooting || phase === "nocam" ? html`
        <p class="cam-hint">${note || (phase === "nocam" ? "" : "Fill the outline with the card, the set and number in its bottom left corner showing, and hold steady.")}</p>
        <div class="cam-bar">
          <label class="btn cam-photo"><input type="file" accept="image/*" capture="environment" onChange=${photo}/>${phase === "nocam" ? "Take or choose a photo" : "A photo instead"}</label>
          ${phase !== "nocam" ? html`<button class="cam-shutter" type="button" onClick=${snap} disabled=${phase !== "live"} aria-label="Read the card's set and number"></button>` : null}
          <span class="cam-spacer"></span></div>` : null}
      ${phase === "reading" ? html`<p class="cam-status" role="status"><b>Reading the set and number…</b>${ready ? null : html`<span>Getting the reader ready, the first time only.</span>`}</p>` : null}
      ${phase === "none" ? html`<div class="cam-result"><b>Couldn't read the set and number${found ? ": " + found.code + " isn't a card" : ""}.</b>
        <span>${note || "Fill the outline with the card, hold it flat and steady in good light, and try again."}</span>
        <div class="btn-row"><button class="btn btn-ink" type="button" onClick=${back}>Try again</button><button class="btn btn-quiet" type="button" onClick=${onClose}>Type it instead</button></div></div>` : null}
      ${phase === "found" ? html`<div class="cam-result"><b class="num">${found.code}</b><span>${!found.sure ? "Couldn't be sure of the number. Is it one of these?" : found.items.length > 1 ? "Which one is it?" : "Is this it?"}</span>
        <div class="rows cam-picks">${found.items.map(p => { const pr = priceOf(p); return html`<button type="button" class="row cam-pick" key=${p.id} onClick=${() => pick(p)}>
          <span class="cam-pick-pic"><${Sleeve} p=${p}/></span><span><div class="row-title">${cleanName(p.name)}</div><div class="row-sub">${found.sure ? labelOf(p) : String(p.number || "").toUpperCase() + " · " + labelOf(p)}</div></span>
          <span class="row-end num">${pr ? money(pr.m) : "–"}</span></button>`; })}</div>
        <div class="btn-row"><button class="btn btn-quiet" type="button" onClick=${back}>Not it: try again</button></div></div>` : null}
    </div>
  </div>`;
}
