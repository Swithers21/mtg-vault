// Adding cards: find a printing by its name or the code under its picture (CORI-EN001), then say which edition,
// what condition, how many and where they're kept. The search stays put, so a run of cards goes in quickly.
import {html, useState, useEffect, useRef, Icon, Sleeve, money, cleanName, tileSub, toast, uid, round2, plural} from "../ui.js";
import {db, useDb, put, setSetting} from "../store.js";
import {search, priceOf, editionsOf, CONDITIONS, useDataInfo, priceFrom} from "../data.js";
import {back} from "../nav.js";
import {CameraSheet} from "./camera.js";

// Where a copy is kept: a drop-down of every place written on your copies (the collection's and the shop's), A to Z,
// with "Add a new place" to write one in (one written the same as a place you have, in other capitals, is that place).
// What's being written is the copy's place already, so adding the card straight away keeps it; Cancel puts back the one before.
const NEW_PLACE = "\u0000new";
export const placesOf = items => [...new Set(items.map(x => String(x.place || "").trim()).filter(Boolean))]
  .sort((a, b) => a.localeCompare(b, "en", {sensitivity: "base", numeric: true}));
// The code on your copy, when it isn't the printing's: an old European print (LOB-E045 for LOB-045), one in another
// language (MRD-G065), and so on; shown for that copy instead of the printing's own. ("" when it's the same.)
export const printCode = t => String(t || "").trim().toUpperCase().replace(/\s+/g, "");
export function PrintCode({value, onChange, number}) {
  const [open, setOpen] = useState(!!value);
  return open ? html`<label class="field"><span>Code on your card</span>
      <input class="input" value=${value} placeholder=${"If it isn't " + (number || "the printing's") + ", like LOB-E045"} autocapitalize="characters" spellcheck="false"
        onInput=${e => onChange(e.target.value)}/></label>`
    : html`<p class="hint" style="margin:-4px 0 14px"><button class="link" type="button" onClick=${() => setOpen(true)}>A different code on your card? (a European print, another language…)</button></p>`;
}
let pickerN = 0;
export function PlacePicker({value, onChange, label, placeholder}) {
  const store = useDb();
  const [added, setAdded] = useState([]);   // (places written in here, on no copy yet)
  const [writing, setWriting] = useState(false);
  const [draft, setDraft] = useState("");
  const [before, setBefore] = useState("");
  const [id] = useState(() => "place" + ++pickerN);
  const places = placesOf(store.items.concat(added.map(place => ({place}))));
  const known = placesOf(store.items.concat(added.concat(value || []).map(place => ({place}))));
  const tidy = t => { const v = t.trim().replace(/\s+/g, " "); return v ? places.find(x => x.toLowerCase() === v.toLowerCase()) || v : ""; };
  const write = t => { setDraft(t); onChange(tidy(t) || before); };
  const done = () => { const v = tidy(draft); if (v && !places.includes(v)) setAdded(added.concat(v)); onChange(v || before); setWriting(false); };
  const cancel = () => { onChange(before); setWriting(false); };
  return html`<div class="field"><span id=${id}>${label}</span>
    ${writing ? html`<div class="place-new">
        <input class="input" aria-labelledby=${id} aria-label="New place" placeholder=${placeholder} value=${draft} autofocus onInput=${e => write(e.target.value)}
          onKeyDown=${e => { if (e.key === "Enter") { e.preventDefault(); done(); } else if (e.key === "Escape") { e.stopPropagation(); cancel(); } }}/>
        <button class="btn" type="button" onClick=${done}>Done</button>
        <button class="btn btn-quiet" type="button" onClick=${cancel}>Cancel</button></div>`
      : html`<select class="input" aria-labelledby=${id} value=${value || ""} data-place
          onChange=${e => { if (e.target.value === NEW_PLACE) { setBefore(value || ""); setDraft(""); setWriting(true); } else onChange(e.target.value); }}>
          <option value="">No place</option>
          ${known.map(x => html`<option value=${x}>${x}</option>`)}
          <option value=${NEW_PLACE}>+ Add a new place…</option></select>`}</div>`;
}

export function AddScreen({q}) {
  const [text, setText] = useState(q.get("q") || "");
  const [res, setRes] = useState({sets: [], items: []});
  const [busy, setBusy] = useState(false);
  const [pick, setPick] = useState(null);
  const [cam, setCam] = useState(false);
  const info = useDataInfo();
  const forShop = q.get("to") === "shop";
  useEffect(() => {
    const t = text.trim();
    if (!t) { setRes({sets: [], items: []}); return; }
    let live = true;
    setBusy(true);
    const k = setTimeout(() => search(t, {limit: 48}).then(r => { if (live) { setRes(r); setBusy(false); } }), 120);
    return () => { live = false; clearTimeout(k); };
  }, [text, info.ready]);
  return html`
    <header class="top"><button class="icon-btn back" type="button" onClick=${() => back(forShop ? "shop" : "cards")} aria-label="Back"><${Icon} name="back"/></button>
      <h1>${forShop ? "Add to shop stock" : "Add cards"}</h1></header>
    <div class="search search-with-cam" style="margin:4px 0 18px"><${Icon} name="search"/>
      <input class="input" type="search" enterkeyhint="search" autocomplete="off" autocapitalize="off" spellcheck="false" autofocus
        placeholder="Card name or code, like CORI-EN001" aria-label="Card name or code" value=${text} onInput=${e => setText(e.target.value)}/>
      <button class="icon-btn search-cam" type="button" aria-label="Read a card's code with the camera" onClick=${() => setCam(true)}><${Icon} name="camera"/></button></div>
    ${!info.ready ? html`<p class="hint">${info.error ? "The card list couldn't load (" + info.error + "). Check the connection and reopen Card Vault." : "Loading the card list…"}</p>` : null}
    ${res.sets.length ? html`<div class="seg" style="margin:0 0 16px">${res.sets.map(s => html`<a class="chip" style="display:inline-flex;align-items:center;text-decoration:none" href=${"#/new-set/set?code=" + encodeURIComponent(s.code) + "&id=" + s.id}>${s.code}: ${s.name}</a>`)}</div>` : null}
    ${text.trim() && !busy && info.ready && !res.items.length ? html`<p class="hint">Nothing matches “${text.trim()}”. Try fewer words, or the code under the card's picture.</p>` : null}
    ${!text.trim() && !forShop ? html`<p class="hint"><a href="#/scans">Add photos of your cards from scans</a></p>` : null}
    <div class="cards" style="--cols:var(--add-cols,3)">
      ${res.items.map(p => html`<button type="button" class="tile" key=${p.id} onClick=${() => setPick(p)}>
        <${Sleeve} p=${p}/>
        <div class="tile-meta"><div class="tile-name">${cleanName(p.name)}</div>
          <div class="tile-sub">${tileSub(p)}</div><div class="tile-price">${money(priceOf(p)?.m)}</div></div></button>`)}
    </div>
    ${pick ? html`<${AddSheet} p=${pick} forShop=${forShop} onClose=${() => setPick(null)}/>` : null}
    ${cam ? html`<${CameraSheet} title=${forShop ? "Add to shop stock" : "Add a card"} onPick=${p => setPick(p)} onClose=${() => setCam(false)}/>` : null}`;
}

// how many, which edition, what condition, where: then into the collection (or the shop's stock)
export function AddSheet({p, forShop, onClose}) {
  const store = useDb();
  const last = store.settings.lastAdd || {};
  const eds = editionsOf(p);
  const [ed, setEd] = useState(eds.includes(last.ed) ? last.ed : eds[0] || "");
  const [cond, setCond] = useState(last.cond || "NM");
  const [qty, setQty] = useState(1);
  const [paid, setPaid] = useState("");
  const [place, setPlace] = useState(forShop ? (last.shopPlace || "") : (last.place || ""));
  const [print, setPrint] = useState("");
  const pr = priceOf(p, ed);
  const ref = useRef(null);
  useEffect(() => { const k = e => e.key === "Escape" && onClose(); addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, []);
  const add = () => {
    const each = paid === "" ? null : round2(Math.max(0, +paid));
    const code = printCode(print) === String(p.number || "").toUpperCase() ? "" : printCode(print);
    const same = store.items.find(x => x.pid === p.id && x.ed === ed && x.cond === cond && (x.place || "") === place.trim() && !!x.stock === !!forShop && x.paid === each && (x.print || "") === code);
    const rec = same ? Object.assign({}, same, {qty: same.qty + qty})
      : Object.assign({id: uid(), pid: p.id, ed, cond, qty, paid: each, place: place.trim(), stock: !!forShop, note: "", added: new Date().toISOString()}, code ? {print: code} : {});
    const undo = put("items", rec);
    setSetting("lastAdd", Object.assign({}, last, {ed, cond}, forShop ? {shopPlace: place.trim()} : {place: place.trim()}));
    toast("Added " + cleanName(p.name) + (qty > 1 ? " ×" + qty : "") + (forShop ? " to the shop" : ""), undo);
    onClose();
  };
  return html`<div class="scrim" onClick=${onClose}></div>
    <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="addTitle" ref=${ref}>
      <div class="grabber"></div>
      <div class="sheet-head"><h2 id="addTitle">${cleanName(p.name)}</h2><button class="icon-btn" type="button" onClick=${onClose} aria-label="Close"><${Icon} name="close"/></button></div>
      <div style="display:grid;grid-template-columns:96px minmax(0,1fr);gap:16px;align-items:center;margin-bottom:18px">
        <${Sleeve} p=${p} eager/>
        <div><div class="num" style="font-size:1rem">${p.number || p.setCode}</div><div class="hint">${p.rarity || (p.kind === "sealed" ? "Sealed" : "")} · ${p.setName}</div>
          <div style="font:800 1.8rem/1 var(--cond);margin-top:8px" class="num">${money(pr && pr.m)}</div><div class="hint">${priceFrom(p, pr)}</div></div>
      </div>
      ${eds.length > 1 ? html`<div class="field"><span>Edition</span><div class="seg">${eds.map(e => html`<button type="button" class="chip" aria-pressed=${ed === e} onClick=${() => setEd(e)}>${e}</button>`)}</div></div>` : null}
      ${p.kind !== "sealed" ? html`<div class="field"><span>Condition</span><div class="seg">${CONDITIONS.map(([k, l]) => html`<button type="button" class="chip" aria-pressed=${cond === k} onClick=${() => setCond(k)} title=${l}>${k}</button>`)}</div></div>` : null}
      <div style="display:grid;grid-template-columns:auto minmax(0,1fr);gap:16px;align-items:end">
        <div class="field"><span>How many</span><div class="stepper"><button type="button" aria-label="One fewer" onClick=${() => setQty(Math.max(1, qty - 1))}>−</button><output aria-live="polite">${qty}</output><button type="button" aria-label="One more" onClick=${() => setQty(qty + 1)}>+</button></div></div>
        <label class="field"><span>Paid each (optional)</span><input class="input" type="number" min="0" step="0.01" inputmode="decimal" placeholder="$" value=${paid} onInput=${e => setPaid(e.target.value)}/></label>
      </div>
      <${PlacePicker} value=${place} onChange=${setPlace} label=${forShop ? "Where it's kept (optional)" : "Where it's kept, like a binder (optional)"}
        placeholder=${forShop ? "Like Shop box" : "Like CORI binder"}/>
      ${p.kind !== "sealed" && !p.twinOf ? html`<${PrintCode} value=${print} onChange=${setPrint} number=${p.number}/>` : null}
      ${p.twinOf ? html`<p class="hint" style="margin:-4px 0 14px">A European print: its photo and price are the North American card's (${p.twinNumber}).</p>` : null}
      <button class="btn btn-ink btn-block" type="button" onClick=${add}>${forShop ? "Add to shop stock" : "Add to collection"}${qty > 1 ? " (" + qty + ")" : ""}</button>
    </div>`;
}
