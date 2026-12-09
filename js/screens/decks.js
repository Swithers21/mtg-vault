// Decks: real tournament deck lists (decks.json: the top 8s of MTGO's Challenges and Melee's events over the last month,
// read each night), and your own lists, pasted in (from Moxfield, Archidekt, Arena or MTGO; Commander too), held against
// your cards. Three views: every tournament deck (a format's decks; or every format, to pick one), what you can build
// (the fewest cards away first, each archetype once), and your decks. A deck's page: how much of it you have, what's
// missing and what that costs, the whole list as cards, and the missing ones onto your want list in one go.
import {html, useState, useEffect, useMemo, Icon, Sleeve, CardGrid, money, moneyBig, plural, cleanName, fmtDate, toast, uid, tcgplayerUrl} from "../ui.js";
import {db, useDb, put, remove} from "../store.js";
import {decksFor, deckFor, decksWith, listDeck, products, productNow, useDataInfo} from "../data.js";
import {back, go} from "../nav.js";

// ---------- what counts: your copies of a card, any printing (graded ones stay in their slabs: not counted) ----------
const STOCK_KEY = "mtgv.deckStock", FORMAT_KEY = "mtgv.deckFormat", VIEW_KEY = "mtgv.deckView";
const readLocal = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } };
const keepLocal = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* (storage off: this visit only) */ } };
// [[product id, copies]]: your copies, with your shop's stock or without
export function ownedFor(items, withStock) {
  const n = new Map();
  for (const x of items) if (!x.grade && !x.grading && (withStock || !x.stock) && x.qty > 0) n.set(x.pid, (n.get(x.pid) || 0) + x.qty);
  return [...n].sort((a, b) => a[0] - b[0]);
}
const ownedKey = owned => owned.map(x => x[0] + ":" + x[1]).join(",");
function useOwned(withStock) {
  const store = useDb();
  return useMemo(() => ownedFor(store.items, withStock), [store.items, withStock]);
}
// every deck against your cards (the last answer kept, so coming back to the list is instant)
let last = {key: null, data: null};
function useDeckList(withStock) {
  const info = useDataInfo();
  const owned = useOwned(withStock), key = ownedKey(owned);
  const [st, setSt] = useState(() => last.data ? {data: last.data} : {});
  useEffect(() => {
    if (last.key === key && last.data) { setSt({data: last.data}); return; }
    let live = true;
    decksFor(owned).then(data => { last = {key, data}; if (live) setSt({data}); }, e => { if (live) setSt(s => s.data ? s : {error: e.message}); });
    return () => { live = false; };
  }, [key, info.ready]);
  return Object.assign({owned}, st);
}

// ---------- words ----------
export const FORMATS = ["Standard", "Pioneer", "Modern", "Legacy", "Vintage", "Pauper"];
// a deck's name as people say it
export const deckName = t => String(t || "").replace(/\s{2,}/g, " ").trim() || "Deck";
// where it placed: 1 -> "1st"
export function placeText(p) {
  const t = String(p == null ? "" : p).trim(), n = +t;
  if (!t) return "";
  if (!/^\d+$/.test(t) || n <= 0) return t;
  return n + (n % 100 > 10 && n % 100 < 14 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th");
}
export const formatSub = f => "Top 8s of the last month" + (f.date ? ", to " + fmtDate(f.date) : "");
// the formats, in the order players think of them
export function formatGroups(formats) {
  const f = formats.filter(x => x.n).sort((a, b) => (FORMATS.indexOf(a.name) + 1 || 99) - (FORMATS.indexOf(b.name) + 1 || 99) || a.name.localeCompare(b.name));
  return f.length ? [["Tournament formats", f]] : [];
}
const sourceOf = d => d.src === "mtgo" && /^[\w#-]+$/.test(d.ref) ? ["MTGO", "https://www.mtgo.com/decklist/" + d.ref]
  : d.src === "melee" && /^[\w-]+$/.test(d.ref) ? ["Melee", "https://melee.gg/Decklist/View/" + d.ref] : null;
const away = d => d.need - d.have;
// where it placed, as a number to sort by (no placing last)
const placeN = d => /^\d+$/.test(String(d.place)) ? +d.place : /winner/i.test(d.place) ? 1 : /runner/i.test(d.place) ? 2 : +(/\d+/.exec(d.place) || [999])[0];
// what's left to get: "$12.40 to finish", "2 cards not found"
function toFinish(d) {
  if (!away(d)) return html`<span class="deck-ready">Ready to build</span>`;
  const priced = away(d) - d.unpriced;
  return [priced ? moneyBig(d.cost) + (d.unpriced - d.foreign > 0 ? "+" : "") + " to finish" : "", d.foreign ? plural(d.foreign, "card") + " not found" : "",
    !priced && d.unpriced > d.foreign ? "No price yet" : ""].filter(Boolean).join(" · ");
}
const pct = d => d.need ? Math.round(100 * d.have / d.need) : 0;
const matches = (d, t) => !t || deckName(d.type).toLowerCase().includes(t) || d.event.toLowerCase().includes(t);

// ---------- the Decks tab ----------
export function DecksScreen({view}) {
  const [stock, setStock] = useState(() => readLocal(STOCK_KEY, true));
  const [fmt, setFmt] = useState(() => readLocal(FORMAT_KEY, ""));
  const [picking, setPicking] = useState(false);
  const [find, setFind] = useState("");
  const v = view === "build" || view === "all" || view === "mine" ? view : readLocal(VIEW_KEY, "all");
  useEffect(() => keepLocal(VIEW_KEY, v), [v]);
  const st = useDeckList(stock);
  const data = st.data;
  const f = data && fmt ? data.formats.find(x => x.name === fmt && x.n) || null : null;   // (a format no longer listed: every format)
  const pick = name => { setFmt(name); keepLocal(FORMAT_KEY, name); setPicking(false); setFind(""); window.scrollTo(0, 0); };
  const stockOn = on => { setStock(on); keepLocal(STOCK_KEY, on); };
  const t = find.trim().toLowerCase();
  return html`<header class="top"><h1>Decks</h1></header>
    <div class="seg deck-views" role="group" aria-label="Which decks">
      <button type="button" class="chip" aria-pressed=${v === "all"} onClick=${() => go("decks/all")}>Every deck</button>
      <button type="button" class="chip" aria-pressed=${v === "build"} onClick=${() => go("decks/build")}>What I can build</button>
      <button type="button" class="chip" aria-pressed=${v === "mine"} onClick=${() => go("decks/mine")}>My decks</button></div>
    ${v === "mine" ? html`<${MineView} owned=${st.owned}/>` : html`<div class="deck-tools">
      <button type="button" class="chip format-pick" aria-haspopup="dialog" onClick=${() => setPicking(true)} disabled=${!data}>
        <span>${f ? f.name : "Every format"}</span><${Icon} name="down"/></button>
      <div class="search"><${Icon} name="search"/><input class="input" type="search" placeholder="Find a deck" value=${find}
        onInput=${e => setFind(e.target.value)} aria-label="Find a deck"/></div></div>
    ${!data ? html`<p class="hint" role="status">${st.error ? (/404|decks\.json/.test(st.error) ? "The tournament decks aren't here yet. They come with the nightly card update; open Decks again tomorrow."
        : "The deck lists couldn't load (" + st.error + "). They load again when you reopen MTG Vault online.") : "Loading every format's deck lists…"}</p>`
      : v === "build" ? html`<${BuildView} data=${data} f=${f} t=${t} owned=${st.owned}/>`
      : html`<${AllView} data=${data} f=${f} t=${t} onPick=${pick}/>`}`}
    ${data ? html`<div class="deck-foot hint">
      <p>Counting every printing of a card you have${stock ? ", your shop's stock included" : ", not your shop's stock"}. Graded copies aren't counted.
        <button class="link" type="button" onClick=${() => stockOn(!stock)}>${stock ? "Leave out shop stock" : "Count shop stock too"}</button></p>
      <p>Basic lands count as yours once you have any cards.</p>
      ${v !== "mine" ? html`<p>Real decks from tournaments: the top 8s of MTGO's Challenges, Qualifiers and Showcases and of Melee's events over the last month, from the open MTGODecklistCache project, with archetypes named by MTGOFormatData. Read again every night${data.generated ? ", last on " + fmtDate(data.generated) : ""}. What's missing is priced at each card's cheapest copy on TCGplayer.</p>` : null}</div>` : null}
    ${picking && data ? html`<${FormatSheet} data=${data} current=${f} onPick=${pick} onClose=${() => setPicking(false)}/>` : null}`;
}

// ---------- every deck ----------
// a format's decks, the most played deck types first (each type's lists together, the best placed first); with no
// format picked, the formats themselves, to pick one (and a search looks through every format's decks)
function AllView({data, f, t, onPick}) {
  const [more, setMore] = useState(0);
  useEffect(() => setMore(0), [f && f.name, t]);
  const groups = useMemo(() => formatGroups(data.formats), [data]);
  const best = useMemo(() => {
    const b = new Map();
    for (const d of data.decks) if (!b.has(d.f) || pct(d) > b.get(d.f)) b.set(d.f, pct(d));
    return b;
  }, [data]);
  if (!f && !t) return html`${groups.map(([label, list]) => html`<section class="section-h"><h2>${label}</h2><span class="hint">${plural(list.length, "format")}</span></section>
    <div class="rows">${list.map(x => html`<button type="button" class="row format-row" key=${x.i} onClick=${() => onPick(x.name)}>
      <span><div class="row-title">${x.name}</div><div class="row-sub">${formatSub(x)}</div></span>
      <span class="row-end"><div class="num">${plural(x.n, "deck")}</div><div class="hint">${best.get(x.i) ? "Up to " + best.get(x.i) + "% yours" : ""}</div></span></button>`)}</div>`)}`;
  const order = new Map(groups.flatMap(g => g[1]).map((x, n) => [x.i, n]));
  const pool = data.decks.filter(d => (!f || d.f === f.i) && matches(d, t));
  const played = new Map();
  for (const d of pool) { const k = d.f + "|" + deckName(d.type).toLowerCase(); played.set(k, (played.get(k) || 0) + 1); }
  const kOf = d => d.f + "|" + deckName(d.type).toLowerCase();
  pool.sort((a, b) => (order.get(a.f) ?? 999) - (order.get(b.f) ?? 999) || played.get(kOf(b)) - played.get(kOf(a)) || deckName(a.type).localeCompare(deckName(b.type)) ||
    placeN(a) - placeN(b) || String(b.date).localeCompare(String(a.date)));
  const cap = 150 + more;
  return html`<section class="section-h deck-count"><h2>${f ? f.name : "Decks found"}</h2><span class="hint">${plural(pool.length, "deck")}${f ? " · " + formatSub(f) : ""}</span></section>
    ${pool.length ? html`<div class="rows">${pool.slice(0, cap).map(d => html`<${DeckRow} key=${d.key} d=${d} f=${f ? null : data.formats[d.f]}/>`)}</div>`
      : html`<p class="hint">No deck${f ? " in " + f.name : ""} matches “${t}”.</p>`}
    ${pool.length > cap ? html`<div class="btn-row"><button class="btn" type="button" onClick=${() => setMore(more + 150)}>Show ${Math.min(150, pool.length - cap)} more</button></div>` : null}`;
}
// one deck in a list: its name, where it placed, and how much of it you have
function DeckRow({d, f, lists}) {
  const done = !away(d);
  return html`<a class="row deck-row" href=${"#/deck/" + encodeURIComponent(d.key)}>
    <span class="deck-row-text"><div class="row-title">${deckName(d.type)}</div>
      <div class="row-sub">${[f ? f.name : "", d.event, placeText(d.place), d.date && !d.event ? fmtDate(d.date) : "", lists > 1 ? plural(lists, "list") : ""].filter(Boolean).join(" · ")}</div>
      <div class=${"bar" + (done ? " done" : "")} aria-hidden="true"><i style=${"width:" + pct(d) + "%"}></i></div></span>
    <span class="row-end"><div class="num deck-n" aria-label=${d.have + " of " + d.need + " cards"}>${d.have}/${d.need}</div><div class="hint deck-cost">${toFinish(d)}</div></span></a>`;
}

// ---------- what you can build ----------
// each deck type once (its closest list), the fewest cards away first, then the cheapest to finish
const BANDS = [["Ready to build", 0, 0, "Every card is in your collection."], ["5 cards or fewer away", 1, 5, ""], ["6 to 15 cards away", 6, 15, ""], ["Further off", 16, 1e9, "The most of it yours first."]];
function BuildView({data, f, t, owned}) {
  const [more, setMore] = useState(0);
  useEffect(() => setMore(0), [f && f.name, t]);
  const ranked = useMemo(() => {
    const best = new Map(), lists = new Map();
    for (const d of data.decks) {
      if ((f && d.f !== f.i) || !matches(d, t)) continue;
      const k = d.f + "|" + deckName(d.type).toLowerCase(), b = best.get(k);
      lists.set(k, (lists.get(k) || 0) + 1);
      if (!b || away(d) < away(b) || (away(d) === away(b) && (d.unpriced - b.unpriced || d.cost - b.cost) < 0)) best.set(k, d);
    }
    // (of decks as close, the ones you can price in full first)
    return [...best].map(([k, d]) => ({d, lists: lists.get(k)})).sort((a, b) => away(a.d) - away(b.d) || (a.d.unpriced > 0) - (b.d.unpriced > 0) || a.d.cost - b.d.cost || b.d.have - a.d.have);
  }, [data, f, t]);
  if (!owned.length) return html`<div class="empty"><h2>Add cards first</h2><p>Once your cards are in MTG Vault, this shows which tournament decks they make in every format, how close each is, and what's missing.</p>
    <a class="btn btn-ink" href="#/add"><${Icon} name="plus"/>Add cards</a></div>`;
  if (!ranked.length) return html`<p class="hint">No deck${f ? " in " + f.name : ""} matches “${t}”.</p>`;
  const ready = ranked.filter(x => !away(x.d)).length, near = ranked.filter(x => away(x.d) > 0 && away(x.d) <= 5).length;
  const closest = ranked[0].d;
  const farCap = 40 + more;
  return html`<div class="facts deck-facts">
      <div class="fact"><b>${ready}</b><span>${ready === 1 ? "deck you can build now" : "decks you can build now"}</span></div>
      <div class="fact"><b>${near}</b><span>5 cards or fewer away</span></div>
      <div class="fact"><b>${pct(closest)}%</b><span>your closest: ${deckName(closest.type)}</span></div></div>
    ${BANDS.map(([label, lo, hi, note]) => {
      const rows = ranked.filter(x => away(x.d) >= lo && away(x.d) <= hi);
      // (further off: the most of it yours first, a 40-card deck and a 20-card one alike)
      if (hi > 1e8) rows.sort((a, b) => pct(b.d) - pct(a.d) || a.d.cost - b.d.cost);
      if (!rows.length) return null;
      const shown = hi > 1e8 ? rows.slice(0, farCap) : rows;
      return html`<section class="section-h"><h2>${label}</h2><span class="hint">${plural(rows.length, "deck")}</span></section>
        ${note ? html`<p class="hint" style="margin:-6px 0 10px">${note}</p>` : null}
        <div class="rows">${shown.map(x => html`<${DeckRow} key=${x.d.key} d=${x.d} f=${f ? null : data.formats[x.d.f]} lists=${x.lists}/>`)}</div>
        ${rows.length > shown.length ? html`<div class="btn-row"><button class="btn" type="button" onClick=${() => setMore(more + 40)}>Show ${Math.min(40, rows.length - shown.length)} more</button></div>` : null}`;
    })}`;
}

// ---------- picking a format ----------
function FormatSheet({data, current, onPick, onClose}) {
  const [q, setQ] = useState("");
  const t = q.trim().toLowerCase();
  const groups = formatGroups(data.formats).map(([label, list]) => [label, list.filter(x => !t || x.name.toLowerCase().includes(t) || x.era.toLowerCase().includes(t) || x.date.startsWith(t))]).filter(g => g[1].length);
  useEffect(() => { const k = e => { if (e.key === "Escape") onClose(); }; addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, []);
  return html`<div class="scrim" onClick=${onClose}></div>
    <div class="sheet format-sheet" role="dialog" aria-modal="true" aria-labelledby="formatTitle">
      <div class="grabber"></div>
      <div class="sheet-head"><h2 id="formatTitle">Format</h2><button class="icon-btn" type="button" onClick=${onClose} aria-label="Close"><${Icon} name="close"/></button></div>
      <div class="search" style="margin-bottom:12px"><${Icon} name="search"/><input class="input" type="search" placeholder="Modern, Pauper…" value=${q} onInput=${e => setQ(e.target.value)} aria-label="Find a format"/></div>
      ${!t ? html`<div class="rows"><button type="button" class="row format-row" aria-current=${!current ? "true" : null} onClick=${() => onPick("")}>
        <span><div class="row-title">Every format</div><div class="row-sub">${plural(data.formats.filter(x => x.n).length, "format")}, ${plural(data.decks.length, "deck")}</div></span>
        <span class="row-end">${!current ? html`<b>Showing</b>` : null}</span></button></div>` : null}
      ${groups.map(([label, list]) => html`<h3 class="format-group">${label}</h3>
        <div class="rows">${list.map(x => html`<button type="button" class="row format-row" key=${x.i} aria-current=${current === x ? "true" : null} onClick=${() => onPick(x.name)}>
          <span><div class="row-title">${x.name}</div><div class="row-sub">${formatSub(x)}</div></span>
          <span class="row-end"><div class="num">${x.n}</div><div class="hint">${x.n === 1 ? "deck" : "decks"}</div></span></button>`)}</div>`)}
      ${t && !groups.length ? html`<p class="hint">No format matches “${q}”.</p>` : null}
    </div>`;
}

// ---------- one deck ----------
export function DeckScreen({id}) {
  const info = useDataInfo();
  const [stock] = useState(() => readLocal(STOCK_KEY, true));
  const owned = useOwned(stock), key = ownedKey(owned);
  const [got, setGot] = useState(null);
  useEffect(() => {
    let live = true;
    deckFor(id, owned).then(r => live && setGot({for: id, r}), e => live && setGot({for: id, error: e.message}));
    return () => { live = false; };
  }, [id, key, info.ready]);
  const r = got && got.for === id ? got.r : undefined;
  const head = html`<header class="top"><button class="icon-btn back" type="button" onClick=${() => back("decks")} aria-label="Back"><${Icon} name="back"/></button>
    <h1>${r ? deckName(r.deck.type) : "Deck"}</h1></header>`;
  if (got && got.for === id && got.error) return html`${head}<p class="hint">The deck lists couldn't load (${got.error}).</p>`;
  if (r === undefined) return html`${head}<p class="hint" role="status">Loading…</p>`;
  if (r === null) return html`${head}<p class="hint">That deck isn't in the lists any more: they're read again each night, and older events make way for new ones.</p>
    <div class="btn-row"><a class="btn" href="#/decks">See every deck</a></div>`;
  return html`${head}<${DeckPage} r=${r}/>`;
}
function DeckPage({r, mine}) {
  const {deck: d, format: f, cards} = r;
  const store = useDb();
  const main = cards.filter(c => !c.extra), extra = cards.filter(c => c.extra);
  const missing = cards.filter(c => c.have < c.n), copies = away(d), src = sourceOf(d);
  const [known, setKnown] = useState(0);   // (your wants' printings, once they're looked up: which cards they are)
  useEffect(() => { let live = true; products(store.wants.map(w => w.pid)).then(() => live && setKnown(k => k + 1)); return () => { live = false; }; }, [store.wants]);
  const wanted = useMemo(() => new Set(store.wants.map(w => productNow(w.pid)).filter(Boolean).map(p => cleanName(p.name).toLowerCase())), [store.wants, known]);
  const toWant = missing.filter(c => c.p && !wanted.has(cleanName(c.p.name).toLowerCase()));
  const wantAll = async () => {
    await products(db.wants.map(w => w.pid));
    const have = new Set(db.wants.map(w => productNow(w.pid)).filter(Boolean).map(p => cleanName(p.name).toLowerCase()));
    const add = missing.filter(c => c.p && !have.has(cleanName(c.p.name).toLowerCase()));
    if (!add.length) { toast("They're all on your want list already"); return; }
    const undo = put("wants", add.map(c => ({id: uid(), pid: c.p.id, target: null, note: "For " + deckName(d.type) + (f.name ? " (" + f.name + ")" : "")})));
    toast("Added " + plural(add.length, "card") + " to your want list", undo);
  };
  const copy = () => {
    const sum = l => l.reduce((t, c) => t + c.n, 0);
    // (the way Arena, MTGO and Moxfield read a list in)
    const text = ["Deck", ...main.map(c => c.n + " " + c.name)].concat(extra.length ? ["", "Sideboard", ...extra.map(c => c.n + " " + c.name)] : []).join("\n");
    const done = () => toast("Deck list copied"), fail = () => toast("Couldn't copy here");
    try { navigator.clipboard.writeText(text).then(done, fail); } catch (e) { fail(); }
  };
  const done = !copies;
  return html`<p class="hint deck-where">${mine ? mine.where : [f.name, d.event, placeText(d.place), d.date ? fmtDate(d.date) : ""].filter(Boolean).join(" · ")}</p>
    <div class="deck-have">
      <div class="deck-have-n"><b class="num">${d.have}</b> of ${d.need} cards are yours <span class="hint">${pct(d)}%</span></div>
      <div class=${"bar" + (done ? " done" : "")} aria-hidden="true"><i style=${"width:" + pct(d) + "%"}></i></div>
      <p>${done ? "You have every card in it. Time to sleeve it up."
        : html`${missingWords(d)}${copies - d.unpriced > 0 ? html`, about <b>${moneyBig(d.cost)}</b>${d.unpriced > d.foreign ? "+" : ""} to finish at the cheapest copies` : ""}.${foreignWords(d)}`}</p>
      <div class="btn-row">
        ${toWant.length ? html`<button class="btn btn-ink" type="button" onClick=${wantAll}>Add ${toWant.length === missing.length ? "what's missing" : plural(toWant.length, "missing card")} to your want list</button>`
          : missing.some(c => c.p) ? html`<span class="hint deck-wanted">What's missing is on your want list.</span>` : null}
        <button class="btn" type="button" onClick=${copy}>Copy the list</button>
        ${src ? html`<a class="btn btn-quiet" href=${src[1]} target="_blank" rel="noopener">See it on ${src[0]}</a>` : null}
        ${mine ? mine.actions : null}</div></div>
    ${missing.length ? html`<section class="section-h"><h2>What you're missing</h2><span class="hint">${plural(copies, "card")}</span></section>
      <div class="rows">${missing.map(c => html`<${MissingRow} key=${c.name} c=${c}/>`)}</div>` : null}
    <${DeckGrid} title=${mine && mine.commander ? "Deck" : "Main deck"} cards=${main}/>
    ${extra.length ? html`<${DeckGrid} title="Sideboard" cards=${extra}/>` : null}`;
}
// "Missing 3 cards", "Missing 5 cards (3 different ones)", "Missing 2 copies of one card"
const missingWords = d => d.short === away(d) ? "Missing " + plural(away(d), "card") : d.short === 1 ? "Missing " + away(d) + " copies of one card" : "Missing " + away(d) + " cards (" + d.short + " different ones)";
const foreignWords = d => !d.foreign ? "" : d.foreign === away(d) ? (d.foreign === 1 ? " It isn't" : " They aren't") + " in the card list (check the spelling)." : " " + d.foreign + " of them " + (d.foreign === 1 ? "isn't" : "aren't") + " in the card list (check the spelling).";
function MissingRow({c}) {
  const need = c.n - c.have;
  return html`<div class="row">
    ${c.p ? html`<a href=${"#/card/" + c.p.id} style="width:40px;display:block"><${Sleeve} p=${c.p}/></a>` : html`<span class="deck-nopic" aria-hidden="true"></span>`}
    <span style="min-width:0">${c.p ? html`<a href=${"#/card/" + c.p.id} style="text-decoration:none"><div class="row-title">${c.name}</div></a>` : html`<div class="row-title">${c.name}</div>`}
      <div class="row-sub">${!c.english ? "Not in the card list" : "Need " + need + (c.have ? " more (you have " + c.have + " of " + c.n + ")" : c.n > 1 ? " (plays " + c.n + ")" : "")}</div></span>
    <span class="row-end">${c.m != null ? html`<div class="num">${money(c.m * need)}</div>${need > 1 ? html`<div class="hint">${money(c.m)} each</div>` : null}` : c.english ? html`<div class="hint">No price</div>` : null}
      ${c.p ? html`<a class="hint" href=${tcgplayerUrl(c.p)} target="_blank" rel="noopener">Buy</a>` : null}</span></div>`;
}
// the list as cards: how many it plays on each; the ones you're short of dimmed
function DeckGrid({title, cards}) {
  const n = cards.reduce((t, c) => t + c.n, 0), have = cards.reduce((t, c) => t + c.have, 0);
  return html`<section class="section-h"><h2>${title} (${n})</h2><span class="hint">${have === n ? "All yours" : have + " of " + n + " yours"}</span></section>
    <${CardGrid} items=${cards} min=${70} keyOf=${c => c.name} renderItem=${c => {
      const short = c.have < c.n;
      const pic = c.p ? html`<${Sleeve} p=${c.p} qty=${c.n}/>` : html`<div class="sleeve"><span class="stand-in">${c.name}</span>${c.n > 1 ? html`<span class="qty-badge">×${c.n}</span>` : null}</div>`;
      const inner = html`${pic}<div class="tile-meta"><div class="tile-name">${c.name}</div>
        <div class=${"tile-sub" + (short ? " deck-short" : "")}>${!short ? (c.n > 1 ? "Have all " + c.n : "Have it") : !c.english ? "Not found" : c.have ? "Have " + c.have + " of " + c.n : "Missing"}</div></div>`;
      return c.p ? html`<a class=${"tile deck-tile" + (short ? " short" : "")} href=${"#/card/" + c.p.id}>${inner}</a>` : html`<div class=${"tile deck-tile" + (short ? " short" : "")}>${inner}</div>`;
    }}/>`;
}

// ---------- on a card's page: the decks it's played in ----------
// how many tournament decks play it, how many copies they play, and the archetypes (Standard first), each to its
// best-placed list; with how many you have against what decks play, for deciding what to keep and what to sell
export function InDecks({p}) {
  const info = useDataInfo();
  const owned = useOwned(readLocal(STOCK_KEY, true)), key = ownedKey(owned);
  const [got, setGot] = useState(null);
  const [all, setAll] = useState(false);
  useEffect(() => {
    let live = true;
    decksWith(p.id, owned).then(r => live && setGot({for: p.id, r}), () => live && setGot(null));
    return () => { live = false; };
  }, [p.id, key, info.ready]);
  useEffect(() => setAll(false), [p.id]);
  const r = got && got.for === p.id ? got.r : null;
  const rows = useMemo(() => {
    if (!r) return [];
    const order = new Map(formatGroups(r.formats).flatMap(g => g[1]).map((x, n) => [x.i, n])), by = new Map();
    for (const d of r.decks) {
      const k = d.f + "|" + deckName(d.type).toLowerCase(), b = by.get(k);
      if (!b) by.set(k, {d, lists: 1, lo: d.k, hi: d.k});
      else { b.lists++; b.lo = Math.min(b.lo, d.k); b.hi = Math.max(b.hi, d.k); if (placeN(d) < placeN(b.d)) b.d = d; }
    }
    return [...by.values()].sort((a, b) => (order.get(a.d.f) ?? 999) - (order.get(b.d.f) ?? 999) || b.lists - a.lists || deckName(a.d.type).localeCompare(deckName(b.d.type)));
  }, [r]);
  if (!r) return null;
  if (!r.decks.length) return html`<div class="section-h"><h2>In tournament decks</h2></div>
    <p class="hint in-decks-none">Not played in any of the ${r.total.toLocaleString("en-US")} tournament decks in Decks.</p>`;
  const ks = r.decks.map(d => d.k), lo = Math.min(...ks), hi = Math.max(...ks), nf = new Set(r.decks.map(d => d.f)).size;
  const tally = new Map();
  for (const k of ks) tally.set(k, (tally.get(k) || 0) + 1);
  const most = [...tally].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0];
  const copies = n => n === 1 ? "1 copy" : n + " copies";
  const shown = all ? rows : rows.slice(0, 5);
  return html`<div class="section-h"><h2>In tournament decks</h2><span class="hint">${plural(r.decks.length, "deck")}</span></div>
    <p class="in-decks-sum">Played in ${plural(r.decks.length, "deck")} across ${plural(nf, "format")}, ${lo === hi ? "always " + copies(hi) : lo + " to " + copies(hi) + ", most often " + most}.
      ${r.have ? html`<span class="hint"> You have ${copies(r.have)} (every printing)${r.have > hi ? ", " + (r.have - hi) + " more than any deck plays" : r.have < hi ? "; decks play up to " + hi : ", as many as decks play"}.</span>` : null}</p>
    <div class="rows">${shown.map(x => html`<a class="row in-deck-row" key=${x.d.key} href=${"#/deck/" + encodeURIComponent(x.d.key)}>
      <span><div class="row-title">${deckName(x.d.type)}</div>
        <div class="row-sub">${[r.formats[x.d.f].name, x.lists > 1 ? plural(x.lists, "list") : [x.d.event, placeText(x.d.place)].filter(Boolean).join(", ")].filter(Boolean).join(" · ")}</div></span>
      <span class="row-end"><div class="num">×${x.lo === x.hi ? x.hi : x.lo + "–" + x.hi}</div></span></a>`)}</div>
    ${rows.length > 5 ? html`<div class="btn-row"><button class="btn" type="button" onClick=${() => setAll(!all)}>${all ? "Show fewer" : "Show all " + rows.length + " archetypes"}</button></div>` : null}`;
}

// ---------- your decks ----------
export const MY_FORMATS = ["Commander", "Standard", "Pioneer", "Modern", "Legacy", "Vintage", "Pauper", "Other"];
// each of your decks against your cards: {id -> listDeck's answer}, worked out again when your cards or the deck change
function useMyDecks(owned) {
  const store = useDb(), info = useDataInfo();
  const [got, setGot] = useState({});
  const key = ownedKey(owned) + "|" + store.decks.map(d => d.id + ":" + d.mod).join(",");
  useEffect(() => {
    let live = true;
    Promise.all(store.decks.map(d => listDeck(d.text, owned).then(r => [d.id, r], () => [d.id, null]))).then(l => live && setGot(Object.fromEntries(l)));
    return () => { live = false; };
  }, [key, info.ready]);
  return got;
}
function MineView({owned}) {
  const store = useDb();
  const got = useMyDecks(owned);
  const [adding, setAdding] = useState(false);
  const decks = store.decks.slice().sort((a, b) => (b.added || 0) - (a.added || 0));
  return html`${!decks.length ? html`<div class="empty"><h2>Your own decks</h2><p>Paste a deck list from Moxfield, Archidekt, Arena, MTGO or MTGGoldfish (Commander decks too), and see how much of it your cards make, what's missing and what that costs.</p>
      <button class="btn btn-ink" type="button" onClick=${() => setAdding(true)}><${Icon} name="plus"/>Add a deck</button></div>`
    : html`<div class="btn-row" style="margin:4px 0 14px"><button class="btn btn-ink" type="button" onClick=${() => setAdding(true)}><${Icon} name="plus"/>Add a deck</button></div>
      <div class="rows">${decks.map(d => {
        const r = got[d.id], st = r && r.status;
        const row = st ? Object.assign({key: "mine:" + d.id, type: d.name}, st) : null;
        return html`<a class="row deck-row" key=${d.id} href=${"#/deck/mine:" + encodeURIComponent(d.id)}>
          <span class="deck-row-text"><div class="row-title">${d.name || "Deck"}</div>
            <div class="row-sub">${[d.format, r && r.commander && r.commander.length ? r.commander.join(" & ") : "", r ? plural(r.count.main, "card") + (r.count.side ? " + " + r.count.side + " sideboard" : "") : ""].filter(Boolean).join(" · ")}</div>
            ${row ? html`<div class=${"bar" + (!away(row) ? " done" : "")} aria-hidden="true"><i style=${"width:" + pct(row) + "%"}></i></div>` : null}</span>
          <span class="row-end">${row ? html`<div class="num deck-n">${row.have}/${row.need}</div><div class="hint deck-cost">${toFinish(row)}</div>` : html`<div class="hint">…</div>`}</span></a>`;
      })}</div>`}
    ${adding ? html`<${DeckEditor} onClose=${() => setAdding(false)}/>` : null}`;
}
// adding or changing one of your decks: its name, format and the list
function DeckEditor({deck, onClose}) {
  const [name, setName] = useState(deck ? deck.name : "");
  const [format, setFormat] = useState(deck ? deck.format : "Commander");
  const [text, setText] = useState(deck ? deck.text : "");
  useEffect(() => { const k = e => { if (e.key === "Escape") onClose(); }; addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, []);
  const lines = text.split("\n").filter(l => /^\s*(sb:\s*)?\d{1,3}\s*x?\s+\S/i.test(l)).length;
  const save = () => {
    const id = deck ? deck.id : uid();
    put("decks", Object.assign({}, deck || {added: Date.now()}, {id, name: name.trim() || "My deck", format, text}));
    toast(deck ? "Deck saved" : "Deck added");
    onClose();
    if (!deck) location.hash = "#/deck/mine:" + encodeURIComponent(id);
  };
  return html`<div class="scrim" onClick=${onClose}></div>
    <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="deckEdTitle">
      <div class="grabber"></div>
      <div class="sheet-head"><h2 id="deckEdTitle">${deck ? "Change the deck" : "Add a deck"}</h2><button class="icon-btn" type="button" onClick=${onClose} aria-label="Close"><${Icon} name="close"/></button></div>
      <label class="field"><span>Name</span><input class="input" value=${name} placeholder="Atraxa superfriends" onInput=${e => setName(e.target.value)}/></label>
      <div class="field"><span>Format</span><div class="seg">${MY_FORMATS.map(f => html`<button type="button" class="chip" aria-pressed=${format === f} onClick=${() => setFormat(f)}>${f}</button>`)}</div></div>
      <label class="field"><span>The list</span><textarea class="input deck-paste" rows="12" spellcheck="false" placeholder=${"1 Atraxa, Grand Unifier\n1 Sol Ring\n1 Arcane Signet\n…\n\nOr Arena's way:\nDeck\n4 Lightning Bolt\n…\nSideboard\n2 Pyroblast"}
        value=${text} onInput=${e => setText(e.target.value)}></textarea></label>
      <p class="hint">Paste it as Moxfield, Archidekt, Arena, MTGO or MTGGoldfish export it. Headings like Commander and Sideboard are read; set codes and foil marks after a name are fine. ${lines ? plural(lines, "line") + " read as cards." : ""}</p>
      <div class="btn-row"><button class="btn btn-ink" type="button" disabled=${!lines} onClick=${save}>${deck ? "Save" : "Add the deck"}</button>
        <button class="btn btn-quiet" type="button" onClick=${onClose}>Cancel</button></div>
    </div>`;
}
export function MyDeckScreen({id}) {
  const store = useDb(), info = useDataInfo();
  const [stock] = useState(() => readLocal(STOCK_KEY, true));
  const owned = useOwned(stock), key = ownedKey(owned);
  const deck = store.decks.find(d => d.id === id);
  const [got, setGot] = useState(null);
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    if (!deck) return;
    let live = true;
    listDeck(deck.text, owned).then(r => live && setGot({mod: deck.mod, r}), e => live && setGot({mod: deck.mod, error: e.message}));
    return () => { live = false; };
  }, [id, deck && deck.mod, key, info.ready]);
  const head = html`<header class="top"><button class="icon-btn back" type="button" onClick=${() => back("decks/mine")} aria-label="Back"><${Icon} name="back"/></button>
    <h1>${deck ? deck.name : "Deck"}</h1></header>`;
  if (!deck) return html`${head}<p class="hint">That deck isn't here any more.</p><div class="btn-row"><a class="btn" href="#/decks/mine">Your decks</a></div>`;
  if (got && got.error) return html`${head}<p class="hint">The card list couldn't load (${got.error}).</p>`;
  if (!got) return html`${head}<p class="hint" role="status">Loading…</p>`;
  const r = got.r;
  const drop = () => { back("decks/mine"); const undo = remove("decks", [deck.id]); toast("Deck removed", undo); };
  const page = {deck: Object.assign({type: deck.name, key: "mine:" + deck.id}, r.status), format: {name: deck.format}, cards: r.cards};
  const actions = html`<button class="btn btn-quiet" type="button" onClick=${() => setEditing(true)}>Change the list</button>
    <button class="btn btn-quiet" type="button" onClick=${drop}><${Icon} name="trash"/>Remove</button>`;
  const where = [deck.format, r.commander.length ? "Commander: " + r.commander.join(" & ") : "", plural(r.count.main, "card") + (r.count.side ? " + " + r.count.side + " in the sideboard" : "")].filter(Boolean).join(" · ");
  return html`${head}
    ${r.unknown.length ? html`<p class="hint deck-unknown">Not found in the card list: ${r.unknown.slice(0, 8).join(", ")}${r.unknown.length > 8 ? " and " + (r.unknown.length - 8) + " more" : ""}. Check the spelling in the list.</p>` : null}
    <${DeckPage} r=${page} mine=${{where, actions, commander: r.commander.length > 0}}/>
    ${editing ? html`<${DeckEditor} deck=${deck} onClose=${() => setEditing(false)}/>` : null}`;
}
