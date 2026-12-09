// Placeholders for a real binder: a master set's (or checklist's) pockets printed card-sized, nine to a sheet of Letter
// or A4 paper with cut lines between them, the way printable master sets look: each card's photo, its rarity on a
// white label and its number on a black one. In the binder's own order. When the binder has nine pockets a page and
// every card is printed, each sheet is a binder page (pack art and empty spots left blank to match); otherwise each
// placeholder says which page and pocket it goes in.
import {html, useState, useEffect, useRef, useMemo, Icon, cleanName, labelOf, photosOf, plural} from "../ui.js";
import {useDb} from "../store.js";
import {useProducts} from "../data.js";
import {useChecklist} from "./sets.js";
import {arrange, filled, perOf} from "./binder.js";
import {back} from "../nav.js";

// ---------- the sheet: inches, as printed ----------
const CELL_W = 2.52, CELL_H = 3.505;        // a placeholder, cut out: a hair over a card (2.5 x 3.5), to fill a pocket
export const PAPER = {letter: {w: 8.5, h: 11, name: "Letter"}, a4: {w: 8.27, h: 11.69, name: "A4"}};
const ONLY_KEY = "mtgv.phOnly", PAPER_KEY = "mtgv.phPaper";
const readLocal = (k, d) => { try { return localStorage.getItem(k) || d; } catch (e) { return d; } };
const keepLocal = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* (storage off: this visit only) */ } };

// the sheets: [[cell, ... up to 9]]; a cell is {s (the pocket), page, pocket} or {blank: words} (a pack art's or an
// empty spot's pocket, when the sheets are the binder's pages). only: "all" (every card's pocket) or "need" (the ones
// not filled yet). mirror: each sheet a binder page (nine pockets a page, every card).
export function sheetsOf(slots, full, have, only, per) {
  const at = slots.map((s, i) => ({s, page: Math.floor(i / per) + 1, pocket: i % per + 1}));
  const card = s => !!(s.card || s.center);
  const mirror = only === "all" && per === 9;
  const cells = mirror ? at.map(x => card(x.s) ? x : {blank: x.s.pack || x.s.hold ? "Pack art" : ""})
    : at.filter(x => card(x.s) && (only === "all" || !(x.s.card ? full.get(x.s.key) : have(x.s.center))));
  const sheets = [];
  for (let i = 0; i < cells.length; i += 9) sheets.push(cells.slice(i, i + 9));
  return {sheets, mirror, count: cells.filter(c => c.s).length};
}
// what the white label says: the printing's rarity, in full ("Quarter Century Secret Rare"); and how big, so the
// longest still fit across the card
export const rarityOf = (p, center) => center ? "Field Center" : !p ? "" : p.rarity || labelOf(p);
export const rarityPt = t => t.length <= 15 ? 13 : t.length <= 19 ? 11.5 : t.length <= 23 ? 10 : 8.5;

// a card's photo, the sharpest TCGplayer has (then the others, as on the screen); a drawn stand-in if none loads.
// onDone: once it has loaded or there's nothing more to try
function PhPhoto({p, onDone}) {
  const list = photosOf(p, "big");
  const [n, setN] = useState(0);
  const src = list[n] ? list[n][0] : null;
  useEffect(() => { if (!src) onDone(); }, [src]);
  return src ? html`<img class="ph-photo" key=${src} src=${src} alt="" decoding="async" onLoad=${onDone} onError=${() => setN(n + 1)}/>`
    : html`<div class="ph-photo ph-stand-in"><b>${p ? cleanName(p.name) : "Card"}</b>${p && p.number ? html`<small>${p.number}</small>` : null}</div>`;
}
// (each placeholder in its own fixed spot on the sheet, the size of a cut-out: never pushed bigger by its photo)
function Cell({c, at, prods, where, onDone}) {
  if (!c.s) return html`<div class="ph-cell ph-blank" style=${at}>${c.blank ? html`<span>${c.blank}</span>` : null}</div>`;
  const p = c.s.card || prods.get(c.s.center) || null, rarity = rarityOf(p, !!c.s.center);
  return html`<div class="ph-cell" style=${at}><div class="ph-card">
    <${PhPhoto} key=${p ? p.id : "-"} p=${p} onDone=${onDone}/>
    ${rarity ? html`<span class="ph-rarity" style=${"font-size:" + rarityPt(rarity) + "pt"}>${rarity}</span>` : null}
    ${p && p.number ? html`<span class="ph-code">${p.number}</span>` : null}
    ${where ? html`<span class="ph-where">Page ${c.page} · ${c.pocket}</span>` : null}</div></div>`;
}
function Sheet({cells, n, of, title, mirror, paper, prods, onDoneFor}) {
  const P = PAPER[paper], left = (P.w - 3 * CELL_W) / 2, top = (P.h - 3 * CELL_H) / 2, inch = v => v.toFixed(4) + "in";
  const lines = [0, 1, 2, 3];
  return html`<section class="ph-sheet" style=${"width:" + inch(P.w) + ";height:" + inch(P.h - 0.02)} aria-label=${"Sheet " + n + " of " + of}>
    ${lines.map(k => html`<i class="ph-cut ph-cut-v" style=${"left:" + inch(left + k * CELL_W)}></i>`)}
    ${lines.map(k => html`<i class="ph-cut ph-cut-h" style=${"top:" + inch(top + k * CELL_H)}></i>`)}
    ${cells.map((c, i) => html`<${Cell} key=${i} c=${c} prods=${prods} where=${!mirror} onDone=${onDoneFor(n + ":" + i + ":" + (c.s ? c.s.key : ""))}
      at=${"left:" + inch(left + (i % 3) * CELL_W) + ";top:" + inch(top + Math.floor(i / 3) * CELL_H) + ";width:" + inch(CELL_W) + ";height:" + inch(CELL_H)}/>`)}
    <span class="ph-side ph-side-l" style=${"width:" + inch(P.h) + ";left:" + inch(left / 2)}>${title}</span>
    <span class="ph-side ph-side-r" style=${"width:" + inch(P.h) + ";left:" + inch(P.w - left / 2)}>${mirror ? "Binder page " + n : "Sheet " + n + " of " + of}</span>
  </section>`;
}

// ---------- the screen: what to print, a look at the sheets, and Print ----------
export function PrintScreen({id}) {
  const store = useDb();
  const list = store.lists.find(l => l.id === id);
  const cards = useChecklist(list);
  const [only, setOnly] = useState(() => readLocal(ONLY_KEY, "all") === "need" ? "need" : "all");
  const [paper, setPaper] = useState(() => readLocal(PAPER_KEY, "letter") === "a4" ? "a4" : "letter");
  const slots = useMemo(() => arrange(cards, list && list.layout), [cards, list && list.layout]);
  const prods = useProducts(slots.filter(s => s.center).map(s => s.center));
  const counts = useMemo(() => { const m = new Map(); for (const x of store.items) if (!x.stock && x.qty > 0) m.set(x.pid, (m.get(x.pid) || 0) + x.qty); return m; }, [store.items]);
  const full = useMemo(() => filled(slots, counts), [slots, counts]);
  const per = perOf(list);
  const {sheets, mirror, count} = useMemo(() => sheetsOf(slots, full, pid => (counts.get(pid) || 0) > 0, only, per), [slots, full, counts, only, per]);
  // (the pictures: how many of these sheets' have loaded, so Print waits for them)
  const gen = only + "|" + paper + "|" + sheets.map(sh => sh.map(c => c.s ? c.s.key : "-").join(",")).join(";");
  const done = useRef(new Map());
  const [, bump] = useState(0);
  const seen = () => done.current.get(gen) || new Set();
  const loaded = seen().size;
  const total = sheets.reduce((t, sh) => t + sh.filter(c => c.s).length, 0);
  const onDoneFor = key => () => {
    let d = done.current.get(gen);
    if (!d) { done.current = new Map([[gen, d = new Set()]]); }
    if (!d.has(key)) { d.add(key); bump(x => x + 1); }
  };
  // (printing: just the sheets, at their size, on paper of their size)
  useEffect(() => {
    document.documentElement.classList.add("ph-print");
    const st = document.createElement("style");
    st.id = "ph-page";
    document.head.appendChild(st);
    return () => { document.documentElement.classList.remove("ph-print"); st.remove(); };
  }, []);
  useEffect(() => { const st = document.getElementById("ph-page"); if (st) st.textContent = "@page{size:" + (paper === "a4" ? "A4" : "letter") + " portrait;margin:0}"; }, [paper]);
  // (the sheets on the screen: shrunk to fit it)
  const box = useRef(null);
  const [scale, setScale] = useState(0.4);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const f = () => setScale(Math.min(1, el.getBoundingClientRect().width / (PAPER[paper].w * 96)));
    f();
    if (typeof ResizeObserver !== "function") return;
    const ro = new ResizeObserver(f);
    ro.observe(el);
    return () => ro.disconnect();
  }, [paper, !!cards]);
  const [waiting, setWaiting] = useState(false);
  const print = () => {
    if (loaded >= total) { window.print(); return; }
    setWaiting(true);
    const t0 = Date.now(), tick = () => { if (seen().size >= total || Date.now() - t0 > 20000) { setWaiting(false); window.print(); } else setTimeout(tick, 250); };
    tick();
  };
  const head = html`<header class="top ph-tools"><button class="icon-btn back" type="button" onClick=${() => back("set/" + id)} aria-label="Back"><${Icon} name="back"/></button><h1>Placeholders</h1></header>`;
  if (!list) return html`${head}<p class="hint">This checklist was removed.</p>`;
  const title = list.name + (list.kind === "set" ? " master set" : "");
  const P = PAPER[paper];
  return html`${head}
    <div class="ph-tools">
      <p class="hint ph-intro">For the pockets of your ${list.name} binder: each card's photo with its rarity and number, card-sized, nine to a sheet with cut lines. In the binder's order.</p>
      <div class="seg" role="group" aria-label="Which cards">
        <button type="button" class="chip" aria-pressed=${only === "all"} onClick=${() => { setOnly("all"); keepLocal(ONLY_KEY, "all"); }}>Every card</button>
        <button type="button" class="chip" aria-pressed=${only === "need"} onClick=${() => { setOnly("need"); keepLocal(ONLY_KEY, "need"); }}>Just the ones I still need</button></div>
      <div class="seg" role="group" aria-label="Paper">${Object.entries(PAPER).map(([k, v]) => html`<button type="button" class="chip" aria-pressed=${paper === k} onClick=${() => { setPaper(k); keepLocal(PAPER_KEY, k); }}>${v.name}</button>`)}</div>
      ${cards ? html`<p class="ph-sum"><b>${plural(count, "placeholder")}</b> on ${plural(sheets.length, "sheet")} of ${P.name} paper.
        ${mirror ? " Each sheet is a page of your binder, pack art and empty spots left blank." : " Each says which binder page and pocket it goes in" + (per !== 9 && only === "all" ? " (your binder has " + per + " pockets a page)." : ".")}</p>` : html`<p class="hint" role="status">Laying out the sheets…</p>`}
      ${cards && count ? html`<div class="btn-row"><button class="btn btn-ink" type="button" onClick=${print} disabled=${waiting}><${Icon} name="print"/>${waiting ? "Getting the pictures ready… " + loaded + " of " + total : "Print"}</button>
        ${loaded < total && !waiting ? html`<span class="hint ph-loading" role="status">Pictures: ${loaded} of ${total}</span>` : null}</div>
        <p class="hint">Print at actual size (100%), not "fit to page", so they come out the size of a card. To keep a file instead, choose Save as PDF in the print window.</p>` : null}
      ${cards && !count ? html`<p class="hint">${only === "need" ? "Nothing to print: every card is in." : "No cards in this checklist yet."}</p>` : null}
    </div>
    <div class="ph-sheets" ref=${box} style=${"--ph-s:" + scale}>
      ${sheets.map((cells, n) => html`<div class="ph-wrap" key=${only + paper + n} style=${"height:calc(" + (P.h * 96) + "px * var(--ph-s))"}>
        <${Sheet} cells=${cells} n=${n + 1} of=${sheets.length} title=${title} mirror=${mirror} paper=${paper} prods=${prods} onDoneFor=${onDoneFor}/></div>`)}
    </div>`;
}
