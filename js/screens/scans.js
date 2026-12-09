// Photos from scans: choose a pile of scans (several cards laid on the scanner's glass, or one card each), and each
// card found on them comes up in turn, lined up straight. Say which card it is (its number, or its name; what you have
// first), save, and on to the next. A file named for its card's number ("DSK-107.jpg") is matched already; after a
// card, its set's code is there to start the next one's number. A card it didn't find can be cut out by hand: the card
// you're on saved first if you've picked which it is, or kept for after.
import {html, useState, useEffect, useRef, Icon, Sleeve, toast, cleanName, labelOf, plural} from "../ui.js";
import {useDb} from "../store.js";
import {search} from "../data.js";
import {ownPhoto, savePhoto} from "../photos.js";
import {back} from "../nav.js";
import {Cropper, readPicture, dropFull, OUT_W, OUT_H} from "./photo.js";
import {findCards, viewFor} from "../scan.js";

const SCAN_SIDE = 3200;   // (a whole scanner's glass of cards, kept this big: each card still big enough to keep)
// a card's number in a file's name: "DSK-107", "dsk_107", "dsk 0107" (the set code, then the number)
export const numberInName = name => { const m = /([a-z][a-z0-9]{1,5})[-_ ]?(\d{1,4}[a-z]?)(?![a-z0-9])/i.exec(String(name).replace(/\.[a-z0-9]+$/i, "")); return m ? (m[1] + "-" + (+m[2].replace(/[a-z]$/i, "")) + (m[2].match(/[a-z]$/i) || [""])[0]).toUpperCase() : ""; };
// the set's code of a number, for the next card: "DSK-107" -> "DSK-"
export const prefixOf = number => String(number || "").replace(/\d+[a-z]?$/i, "");

export function ScansScreen() {
  const [files, setFiles] = useState([]);
  const [fileAt, setFileAt] = useState(0);
  const [scan, setScan] = useState(null);       // {name, src, cards: [{start} or {}], at}
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);      // (every scan gone through)
  const [saved, setSaved] = useState(0);
  const [skipped, setSkipped] = useState(0);
  const [prefix, setPrefix] = useState("");
  const picker = useRef(null);
  const open = async (list, i) => {
    setBusy(true);
    let next = null;
    for (; i < list.length && !next; i++) {
      try {
        const src = await readPicture(list[i], SCAN_SIDE), found = findCards(src);
        next = {name: list[i].name, src, cards: found.length ? found.map(c => ({start: viewFor(src, c, OUT_W, OUT_H), box: c})) : [{}], at: 0, file: i};
      } catch (e) { toast("MTG Vault can't open " + list[i].name + " as a picture: skipped"); }
    }
    setBusy(false);
    if (scan) dropFull(scan.src);   // (the scan before, full size: let go)
    if (next) { setFileAt(next.file); setScan(next); } else { setScan(null); setDone(true); }
  };
  const choose = list => {
    list = [...list].filter(f => !f.type || f.type.startsWith("image/") || /\.(jpe?g|png|webp|gif|bmp|tiff?)$/i.test(f.name));
    if (!list.length) return;
    setFiles(list); setSaved(0); setSkipped(0); setDone(false); open(list, 0);
  };
  const next = () => {
    if (scan.at + 1 < scan.cards.length) setScan(Object.assign({}, scan, {at: scan.at + 1}));
    else open(files, fileAt + 1);
  };
  // (another: one it didn't find to cut out by hand next, from the whole scan)
  const keep = (p, blob, another) => {
    savePhoto(p, blob);
    setSaved(n => n + 1);
    if (p.number) setPrefix(prefixOf(p.number));
    if (another) { const cards = scan.cards.slice(); cards.splice(scan.at + 1, 0, {}); setScan(Object.assign({}, scan, {cards, at: scan.at + 1})); }
    else next();
  };
  const skip = () => { setSkipped(n => n + 1); next(); };
  // (one it didn't find, cut out by hand from the whole scan now; the card you were on, not picked yet, comes after it)
  const byHand = () => { const cards = scan.cards.slice(); cards.splice(scan.at, 0, {}); setScan(Object.assign({}, scan, {cards})); };
  const head = html`<header class="top"><button class="icon-btn back" type="button" onClick=${() => back("cards")} aria-label="Back"><${Icon} name="back"/></button><h1>Photos from scans</h1></header>`;

  if (!scan) return html`<div>${head}
    <input type="file" accept="image/*" multiple hidden ref=${picker} data-scans onChange=${e => { choose(e.target.files); e.target.value = ""; }}/>
    ${done ? html`<div class="scan-done" role="status"><h2>${saved ? "Saved " + plural(saved, "photo") : "No photos saved"}</h2>
        <p class="hint">${skipped ? plural(skipped, "card") + " skipped. " : ""}They're the pictures shown for those printings everywhere in MTG Vault.</p></div>` : null}
    <div class="drop" onDragOver=${e => { e.preventDefault(); e.currentTarget.classList.add("over"); }} onDragLeave=${e => e.currentTarget.classList.remove("over")}
      onDrop=${e => { e.preventDefault(); e.currentTarget.classList.remove("over"); choose(e.dataTransfer.files); }}>
      <p>Choose your scans, as many as you like. Each card on them comes up in turn, lined up straight; say which card it is and save.</p>
      <button class="btn btn-ink" type="button" disabled=${busy} onClick=${() => picker.current.click()}>${busy ? "Finding cards…" : done ? "Choose more scans" : "Choose scans"}</button>
      <p class="hint">Or drop them here.</p>
    </div>
    <p class="hint">For the best photos: scan at 300 dpi or more, with the lid closed, and leave a little space between cards. A scan of one card works too.
      A file named for its card's number, like DSK-107.jpg, is matched for you.</p>
    ${done ? html`<p><a class="btn btn-quiet" href="#/">Back to your cards</a></p>` : null}
  </div>`;

  const card = scan.cards[scan.at], whole = !card.start;
  return html`<div class="scans">${head}
    <p class="hint" role="status">Scan ${fileAt + 1} of ${files.length}${files.length > 1 || scan.cards.length > 1 ? html` · card ${scan.at + 1} of ${scan.cards.length}` : null}
      ${saved ? " · " + plural(saved, "photo") + " saved" : ""}</p>
    <${Overview} scan=${scan} onPick=${at => setScan(Object.assign({}, scan, {at}))}/>
    ${whole ? html`<p class="hint">${scan.cards.length > 1 ? "Move and zoom to the card you want." : "No card found on this scan by itself: move and zoom to the card."}</p>` : null}
    <${Step} key=${scan.name + ":" + scan.at + ":" + scan.cards.length} scan=${scan} card=${card} prefix=${prefix} onSave=${keep} onSkip=${skip} onByHand=${byHand}/>
  </div>`;
}

// one card: lined up, then which card it is. Cutting out another by hand saves this one first, once it's picked
function Step({scan, card, prefix, onSave, onSkip, onByHand}) {
  const fromName = scan.cards.length === 1 ? numberInName(scan.name) : "";
  const [q, setQ] = useState(fromName || prefix);
  const [picked, setPicked] = useState(null);
  const [saving, setSaving] = useState(false);
  const take = useRef(null);
  const another = async () => {
    if (!picked) return onByHand();
    setSaving(true);
    const blob = await take.current();
    if (blob) onSave(picked, blob, true); else { setSaving(false); toast("Couldn't save that photo. Try again."); }
  };
  return html`<${Cropper} src=${scan.src} start=${card.start} canSave=${!!picked} saveLabel=${picked ? "Save and next" : "Pick the card first"} take=${take}
      onSave=${blob => onSave(picked, blob)}>
      <${WhichCard} q=${q} setQ=${setQ} picked=${picked} onPick=${setPicked} auto=${!!fromName}/>
    </${Cropper}>
    <div class="btn-row" style="margin-top:6px">
      <button class="btn btn-quiet" type="button" onClick=${onSkip}>Skip this card</button>
      <button class="btn btn-quiet" type="button" disabled=${saving} onClick=${another}>${picked ? "Save this one, then cut out another" : "Cut out another card from this scan"}</button></div>`;
}

// which card it is: found by its number or name; what you have first
function WhichCard({q, setQ, picked, onPick, auto}) {
  const store = useDb();
  const [found, setFound] = useState([]);
  const box = useRef(null);
  useEffect(() => { const el = box.current; if (el && !auto) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } }, []);
  const mine = new Set(store.items.map(x => x.pid));
  useEffect(() => {
    let live = true;
    const t = setTimeout(async () => {
      const r = q.trim().length > 1 ? await search(q.trim(), {limit: 40}) : {items: []};
      if (!live) return;
      const list = r.items.slice().sort((a, b) => (mine.has(b.id) ? 1 : 0) - (mine.has(a.id) ? 1 : 0));
      setFound(list);
      // (a file named for its number: the one you have, or the only one there is)
      if (auto && !picked) { const yours = list.filter(p => mine.has(p.id)); if (yours.length === 1) onPick(yours[0]); else if (list.length === 1) onPick(list[0]); }
    }, 120);
    return () => { live = false; clearTimeout(t); };
  }, [q]);
  return html`<label class="field"><span>Which card is it?</span>
      <input class="input" type="search" ref=${box} value=${q} placeholder="Its number, like DSK 107, or its name" aria-label="Which card is it?"
        onInput=${e => { setQ(e.target.value); onPick(null); }}/></label>
    ${found.length ? html`<div class="rows which" role="listbox" aria-label="Cards">${found.slice(0, 12).map(p => html`<button type="button" class="row" role="option" key=${p.id}
        aria-selected=${!!picked && picked.id === p.id} onClick=${() => onPick(p)}>
        <span style="width:40px;display:block"><${Sleeve} p=${p}/></span>
        <span style="min-width:0"><div class="row-title">${cleanName(p.name)}</div><div class="row-sub">${[p.number, labelOf(p), p.setName].filter(Boolean).join(" · ")}</div></span>
        <span class="row-end hint">${[mine.has(p.id) ? "Yours" : "", ownPhoto(p.id) ? "Has your photo" : ""].filter(Boolean).join(" · ")}</span></button>`)}</div>`
      : q.trim().length > 1 ? html`<p class="hint">No card matches “${q.trim()}”.</p>` : null}`;
}

// the whole scan, small, each card found outlined and numbered (the one being done stands out); tap one to go to it
function Overview({scan, onPick}) {
  const cv = useRef(null);
  const k = Math.min(1, 220 / scan.src.height, 600 / scan.src.width);
  useEffect(() => {
    const c = cv.current, dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = Math.round(scan.src.width * k * dpr); c.height = Math.round(scan.src.height * k * dpr);
    const g = c.getContext("2d"), s = k * dpr;
    g.drawImage(scan.src, 0, 0, c.width, c.height);
    scan.cards.forEach((card, i) => {
      if (!card.box) return;
      const b = card.box, on = i === scan.at;
      g.save();
      g.translate(b.cx * s, b.cy * s); g.rotate(b.angle);
      g.lineWidth = (on ? 4 : 2) * dpr; g.strokeStyle = on ? "#f5b400" : "rgba(30,120,255,.9)";
      g.strokeRect(-b.w * s / 2, -b.h * s / 2, b.w * s, b.h * s);
      g.rotate(-b.angle);
      g.fillStyle = on ? "#f5b400" : "rgba(30,120,255,.9)";
      g.font = "700 " + Math.round(15 * dpr) + "px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
      g.beginPath(); g.arc(0, 0, 13 * dpr, 0, Math.PI * 2); g.fill();
      g.fillStyle = "#111"; g.fillText(String(i + 1), 0, 1);
      g.restore();
    });
  }, [scan]);
  const tap = e => {
    const r = e.currentTarget.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * scan.src.width, y = (e.clientY - r.top) / r.height * scan.src.height;
    const i = scan.cards.findIndex(c => c.box && Math.hypot(x - c.box.cx, y - c.box.cy) < Math.min(c.box.w, c.box.h) / 2);
    if (i >= 0) onPick(i);
  };
  return html`<canvas ref=${cv} class="scan-overview" onClick=${tap} role="img" aria-label=${plural(scan.cards.filter(c => c.box).length, "card") + " found on " + scan.name}
    style=${"width:" + Math.round(scan.src.width * k) + "px"}></canvas>`;
}
