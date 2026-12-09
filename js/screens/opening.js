// Opening sealed product: a box you have (or a tin, or a few loose packs), opened for its cards. Say how many packs are
// in it, then put in what you pulled: pack by pack, or all together (and how many packs you opened). Each card goes into
// your collection as you put it in, and when you're done the packs you didn't open go back in as sealed packs, with
// their share of what you paid. It shows what you pulled is worth at today's prices against what you paid (or, with
// nothing written down, against what the box sold for when you opened it). Kept as a "break" (store.js), and synced.
import {html, useState, useEffect, useRef, Icon, Sleeve, money, moneyBig, signed, plural, cleanName, shortRarity, toast, uid, round2, fmtDate} from "../ui.js";
import {db, useDb, put, remove, setSetting} from "../store.js";
import {useProducts, priceOf, editionsOf, setMarket, setCards, search, inSet} from "../data.js";
import {back, go} from "../nav.js";
import {PlacePicker} from "./add.js";
import {CameraSheet} from "./camera.js";

// ---------- what's in it ----------
// what a sealed product is (pack, box, case, other: a tin, a tuck box...) and the single pack of its set, for the
// packs you don't open: {kind, pack}
async function whatsInside(p) {
  const m = await setMarket(p.set);
  const me = m.sealed.find(x => x.id === p.id);
  const kind = me ? me.sealedKind : /\bcase\b/i.test(p.name) ? "case" : /\bpack\b/i.test(p.name) ? "pack" : /box|display/i.test(p.name) ? "box" : "other";
  if (kind === "pack" || kind === "sleeved") return {kind, pack: p};
  // (a Collector Booster display's packs are Collector Boosters; a Play Booster display's, Play Boosters)
  const boost = name => (/(collector|play|draft|set|jumpstart) booster/i.exec(name) || [])[1] || "";
  const want = boost(p.name).toLowerCase(), packs = m.sealed.filter(x => x.sealedKind === "pack" && !/sample|omega/i.test(x.name));
  return {kind, pack: packs.find(x => boost(x.name).toLowerCase() === want) || packs[0] || null};
}
// the finish most of the cards in it have, from its name: a Collector Booster's are foil
const edOfName = name => /collector/i.test(name) ? "Foil" : "Normal";
// a pulled card's edition: the opening's, if the card comes in it
const edFor = (b, p) => { const eds = editionsOf(p); return eds.includes(b.ed) ? b.ed : eds[0] || ""; };
const loose = kind => kind === "pack" || kind === "sleeved";

// ---------- what it came to ----------
// what was pulled, at today's prices: {value, cards}; and each pack's ({pack: value})
export function pulledValue(b, prods) {
  let value = 0, cards = 0;
  const packs = {};
  for (const x of b.pulls) {
    const p = prods.get(x.pid), pr = p && priceOf(p, x.ed), v = pr && pr.m != null ? pr.m * x.qty : 0;
    value += v; cards += x.qty;
    packs[x.pack] = (packs[x.pack] || 0) + v;
  }
  return {value: round2(value), cards, packs};
}
// what the packs opened cost: their share of what you paid
export const paidFor = b => b.paid == null ? null : round2(b.paid * Math.min(b.opened, b.packsIn) / b.packsIn);
// what it's set against: what you paid, else what it sold for when you opened it (the packs opened's share)
export function against(b) {
  const paid = paidFor(b);
  if (paid != null) return {v: paid, words: "paid"};
  return b.market != null ? {v: round2(b.market * Math.min(b.opened, b.packsIn) / b.packsIn), words: "its price"} : null;
}
const productsOf = b => [b.pid].concat(b.pulls.map(x => x.pid), b.pack ? [b.pack] : []);

// ---------- opening it: on a sealed product's page ----------
export function OpenSheet({p, copy, onClose}) {
  const store = useDb();
  const [inside, setInside] = useState(null);
  const before = store.breaks.filter(b => b.pid === p.id && !b.loose).sort((a, b) => String(b.started).localeCompare(String(a.started)))[0];
  const [count, setCount] = useState("");
  const [paid, setPaid] = useState(copy.paid == null ? "" : String(copy.paid));
  const [ed, setEd] = useState(edOfName(p.name));
  const [place, setPlace] = useState((store.settings.lastAdd || {}).place || "");
  const [mode, setMode] = useState(store.settings.openMode === "packs" ? "packs" : "all");
  useEffect(() => {
    let live = true;
    whatsInside(p).then(x => {
      if (!live) return;
      setInside(x);
      // (a box: how many packs it had last time, else the usual 24; loose packs: one, to start)
      setCount(String(loose(x.kind) ? 1 : (before && before.packsIn) || (store.settings.packsIn || {})[p.id] || (x.kind === "box" ? 24 : "")));
    });
    return () => { live = false; };
  }, [p.id]);
  const isLoose = inside && loose(inside.kind);
  const n = Math.floor(+count || 0), ok = inside && inside.kind !== "case" && n >= 1 && (!isLoose || n <= copy.qty);
  const open = () => {
    if (!ok) return;
    const units = isLoose ? n : 1, each = paid === "" ? null : round2(Math.max(0, +paid)), pr = priceOf(p, copy.ed);
    const b = {id: uid(), pid: p.id, name: cleanName(p.name), loose: !!isLoose, packsIn: n, opened: mode === "all" ? n : 1, paid: each == null ? null : round2(each * units),
      mode, ed: ed || "", place: place.trim(), pack: inside.pack ? inside.pack.id : null, market: pr && pr.m != null ? round2(pr.m * units) : null,
      from: Object.assign({}, copy, {qty: units}), started: new Date().toISOString(), done: null, pulls: []};
    put("breaks", b);
    if (copy.qty > units) put("items", Object.assign({}, copy, {qty: copy.qty - units})); else remove("items", copy.id);
    setSetting("openMode", mode);
    if (!isLoose) setSetting("packsIn", Object.assign({}, store.settings.packsIn || {}, {[p.id]: n}));
    setSetting("lastAdd", Object.assign({}, store.settings.lastAdd || {}, {place: place.trim()}));
    onClose();
    go("open/" + b.id);
  };
  const what = isLoose ? "packs" : "it";
  return html`<div class="scrim" onClick=${onClose}></div>
    <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="openTitle">
      <div class="grabber"></div>
      <div class="sheet-head"><h2 id="openTitle">Open ${isLoose ? "packs" : "it"}</h2><button class="icon-btn" type="button" onClick=${onClose} aria-label="Close"><${Icon} name="close"/></button></div>
      <p class="hint" style="margin-top:0">${cleanName(p.name)}</p>
      ${!inside ? html`<p class="hint">One moment…</p>`
      : inside.kind === "case" ? html`<p class="hint">A case holds boxes, not packs. Add its boxes to your collection, then open them one at a time.</p>`
      : html`
        ${isLoose ? html`<div class="field"><span>How many packs are you opening?</span><div class="stepper">
            <button type="button" aria-label="One fewer" onClick=${() => setCount(String(Math.max(1, n - 1)))}>−</button><output aria-live="polite">${n}</output>
            <button type="button" aria-label="One more" disabled=${n >= copy.qty} onClick=${() => setCount(String(Math.min(copy.qty, n + 1)))}>+</button></div>
            <span class="hint">You have ${copy.qty}.</span></div>`
          : html`<label class="field"><span>Packs in it</span><input class="input" type="number" min="1" max="500" step="1" inputmode="numeric" value=${count}
            onInput=${e => setCount(e.target.value)} aria-label="Packs in it" style="max-width:9rem"/></label>`}
        <label class="field"><span>${isLoose ? "What you paid a pack" : "What you paid for it"} (optional)</span><input class="input" type="number" min="0" step="0.01" inputmode="decimal" placeholder="$"
          value=${paid} onInput=${e => setPaid(e.target.value)} style="max-width:12rem"/></label>
        <div class="field"><span>Most of the cards are</span><div class="seg">${["Normal", "Foil"].map(e => html`<button type="button" class="chip" aria-pressed=${ed === e} onClick=${() => setEd(e)}>${e === "Normal" ? "Non-foil" : "Foil"}</button>`)}</div></div>
        <p class="hint" style="margin:-6px 0 14px">A foil pulled from a non-foil pack: tap “Next one's foil” before you put it in.</p>
        <${PlacePicker} value=${place} onChange=${setPlace} label="Where the cards you pull go (optional)" placeholder="Like Duskmourn binder"/>
        <div class="field"><span>Putting in what you pulled</span><div class="seg" role="group" aria-label="Putting in what you pulled">
          <button type="button" class="chip" aria-pressed=${mode === "all"} onClick=${() => setMode("all")}>All together</button>
          <button type="button" class="chip" aria-pressed=${mode === "packs"} onClick=${() => setMode("packs")}>Pack by pack</button></div>
          <span class="hint">${mode === "all" ? "Every card in one list, and how many packs you opened." : "Each pack's cards on their own, so you see what every pack was worth."}</span></div>
        <button class="btn btn-ink btn-block" type="button" disabled=${!ok} onClick=${open}>Open ${what}</button>
        <p class="hint">${isLoose ? "The packs come out of your collection; any you don't open go back in when you're done." : "It comes out of your collection; packs you don't open go back in as sealed packs when you're done."}</p>`}
    </div>`;
}

// ---------- finding the card you pulled: the set's cards, by name, number ("107" for DSK-107) or rarity ----------
const bare = s => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
export function findIn(list, text) {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const hit = p => words.every(w => {
    if (/^\d+$/.test(w)) { const m = /(\d+)\D*$/.exec(p.number || ""); return !!m && +m[1] === +w; }
    return cleanName(p.name).toLowerCase().includes(w) || bare(p.number).includes(bare(w)) || String(p.rarity || "").toLowerCase().includes(w);
  });
  return list.filter(hit).sort(inSet);
}

// ---------- one more (or fewer) of a pulled card: in the opening, and in your collection (the copy it went into, or a
// near mint one of yours just like it, where the pulls go) ----------
function changePull(id, key, delta) {
  const b = db.breaks.find(x => x.id === id);
  if (!b) return null;
  const pulls = b.pulls.slice(), i = pulls.findIndex(x => x.pid === key.pid && x.ed === key.ed && x.pack === key.pack);
  const pull = i >= 0 ? pulls[i] : {id: uid(), pid: key.pid, ed: key.ed, pack: key.pack, qty: 0, item: null};
  const qty = pull.qty + delta;
  if (qty < 0) return null;
  let item = pull.item ? db.items.find(x => x.id === pull.item) : null;
  if (!item && delta > 0) item = db.items.find(x => x.pid === key.pid && x.ed === key.ed && x.cond === "NM" && (x.place || "") === (b.place || "") && !x.stock &&
    x.paid == null && !x.print && !x.grade && !x.grading) || null;
  const undos = [];
  if (item) {
    const n = item.qty + delta;
    undos.push(n > 0 ? put("items", Object.assign({}, item, {qty: n})) : remove("items", item.id));
  } else if (delta > 0) {
    item = {id: uid(), pid: key.pid, ed: key.ed, cond: "NM", qty: delta, paid: null, place: b.place || "", stock: false, note: "", added: new Date().toISOString()};
    undos.push(put("items", item));
  }
  const next = Object.assign({}, pull, {qty, item: item ? item.id : pull.item});
  if (i >= 0) { if (qty > 0) pulls[i] = next; else pulls.splice(i, 1); } else if (qty > 0) pulls.push(next);
  undos.push(put("breaks", Object.assign({}, b, {pulls})));
  return () => undos.reverse().forEach(u => u());
}

// ---------- the opening: putting in what you pulled ----------
export function OpeningScreen({id}) {
  const store = useDb();
  const b = store.breaks.find(x => x.id === id);
  const prods = useProducts(b ? productsOf(b) : []);
  const box = b ? prods.get(b.pid) : null;
  const [at, setAt] = useState(null);           // (pack by pack: the pack being filled; the newest one unless chosen)
  const [text, setText] = useState("");
  const [everywhere, setEverywhere] = useState(false);
  const [missed, setMissed] = useState(false);  // (done: putting in a card you missed)
  const [setList, setSetList] = useState(null);
  const [found, setFound] = useState([]);
  const [foilNext, setFoilNext] = useState(false);   // (the next card put in is a foil)
  const [cam, setCam] = useState(false);
  const input = useRef(null);
  useEffect(() => {
    if (!box) return;
    let live = true;
    setCards(box.set).then(l => live && setSetList(l.filter(x => x.kind !== "sealed")));
    return () => { live = false; };
  }, [box && box.set]);
  useEffect(() => {
    const t = text.trim();
    if (!t) { setFound([]); return; }
    if (!everywhere) { setFound(setList ? findIn(setList, t).slice(0, 40) : []); return; }
    let live = true;
    const k = setTimeout(() => search(t, {limit: 40, cards: true}).then(r => live && setFound(r.items)), 150);
    return () => { live = false; clearTimeout(k); };
  }, [text, everywhere, setList]);
  const head = html`<header class="top"><button class="icon-btn back" type="button" onClick=${() => back(b ? "card/" + b.pid : "insights/openings")} aria-label="Back"><${Icon} name="back"/></button>
    <h1>${b && b.done ? "Opened" : "Opening"}</h1></header>`;
  if (!b) return html`${head}<p class="hint">This opening was removed.</p>`;
  const byPack = b.mode === "packs", cur = byPack ? Math.min(at || b.opened, b.opened) : 0;
  const sum = pulledValue(b, prods), vs = against(b), diff = vs ? round2(sum.value - vs.v) : null;
  // (while opening, the newest first: the card just put in is at the top; once done, the dearest first)
  const mine = b.pulls.filter(x => !byPack || x.pack === cur);
  const shown = b.done ? mine.sort((x, y) => (valueOf(y, prods) - valueOf(x, prods)) || x.pid - y.pid) : mine.reverse();
  const save = changes => put("breaks", Object.assign({}, db.breaks.find(x => x.id === b.id), changes));
  const add = (p, quiet) => {
    // (the next one's foil: a foil from a non-foil pack, its foil finish if it has one; then back to the pack's)
    const ed = foilNext && editionsOf(p).includes("Foil") ? "Foil" : edFor(b, p);
    if (foilNext) setFoilNext(false);
    const undo = changePull(b.id, {pid: p.id, ed, pack: cur}, 1);
    if (quiet) return;                                  // (from the camera: it says so itself, and stays open)
    toast("Added " + cleanName(p.name) + (ed === "Foil" && b.ed !== "Foil" ? " (foil)" : "") + (byPack ? " to pack " + cur : ""), undo);
    setText("");
    if (input.current) input.current.focus();
  };
  const step = (x, d) => changePull(b.id, {pid: x.pid, ed: x.ed, pack: x.pack}, d);
  const nextPack = () => { if (cur < b.opened) { setAt(cur + 1); return; } if (b.opened < b.packsIn) { save({opened: b.opened + 1}); setAt(b.opened + 1); } };
  const curEmpty = byPack && !b.pulls.some(x => x.pack === cur);
  // done: the packs not opened go back in, as sealed packs, with their share of what you paid
  const finish = () => {
    const left = Math.max(0, b.packsIn - b.opened), undos = [];
    let leftOver = left ? {pid: b.pack, qty: left, item: null} : null;
    const packP = b.pack ? prods.get(b.pack) : null;
    if (left && b.pack) {
      const f = b.from || {}, each = b.paid != null ? round2(b.paid / b.packsIn) : null;
      const eds = packP ? editionsOf(packP) : [], ed = b.loose ? f.ed || "" : eds.includes(b.ed) ? b.ed : eds[0] || f.ed || "";
      const same = db.items.find(x => x.pid === b.pack && (x.ed || "") === ed && x.cond === (f.cond || "NM") && (x.place || "") === (f.place || "") && !!x.stock === !!f.stock && x.paid === each);
      const rec = same ? Object.assign({}, same, {qty: same.qty + left})
        : {id: uid(), pid: b.pack, ed, cond: f.cond || "NM", qty: left, paid: each, place: f.place || "", stock: !!f.stock, note: "", added: new Date().toISOString()};
      undos.push(put("items", rec));
      leftOver.item = rec.id;
    }
    undos.push(put("breaks", Object.assign({}, b, {done: new Date().toISOString(), left: leftOver, value: sum.value})));
    toast("Done" + (left ? ": " + plural(left, "unopened pack") + (b.pack ? " back in your collection" : "") : ""), () => undos.reverse().forEach(u => u()));
    scrollTo(0, 0);
  };
  // (opened by mistake: back in your collection, as it was)
  const putBack = () => {
    const f = b.from, there = db.items.find(x => x.id === f.id);
    const u1 = there ? put("items", Object.assign({}, there, {qty: there.qty + f.qty})) : put("items", f);
    const u2 = remove("breaks", b.id);
    toast("Put back unopened", () => { u2(); u1(); });
    go("card/" + b.pid);
  };
  const forget = () => { toast("Opening removed. The cards stay in your collection.", remove("breaks", b.id)); go("insights/openings"); };
  const top = b.done ? b.pulls.slice().sort((x, y) => valueOf(y, prods) - valueOf(x, prods)).slice(0, 5) : [];
  const best = byPack && b.opened > 1 ? Object.entries(sum.packs).sort((x, y) => y[1] - x[1])[0] : null;
  return html`${head}
    <a class="open-what" href=${"#/card/" + b.pid}>${box ? html`<${Sleeve} p=${box}/>` : html`<span></span>`}
      <span><b>${b.name}</b><span class="hint">${b.loose ? plural(b.packsIn, "pack") : plural(b.packsIn, "pack") + " in it"} · opened ${fmtDate(b.started)}${b.done && b.done.slice(0, 10) !== b.started.slice(0, 10) ? ", done " + fmtDate(b.done) : ""}</span></span></a>
    <section class="worth open-worth" aria-label="What you pulled is worth">
      <div class="worth-value">${moneyBig(sum.value)}</div>
      <div class="worth-sub">${plural(sum.cards, "card")} pulled from ${plural(Math.min(b.opened, b.packsIn), "pack")}, at today's prices</div>
      ${vs ? html`<div class="worth-sub">${money(vs.v)} ${vs.words === "paid" ? "paid" + (b.opened < b.packsIn ? " for those packs" : "") : "is what it sold for then"} ·
        <b class=${diff > 0 ? "gain" : diff < 0 ? "loss" : ""}>${signed(diff) || "even"}</b>${vs.v > 0 ? html` <span class="num">(${Math.round(100 * sum.value / vs.v)}%)</span>` : null}</div>`
        : html`<div class="worth-sub">Write down what you paid for the next one to see how it came out.</div>`}
      ${b.paid != null && b.packsIn > 1 ? html`<div class="worth-sub">${money(b.paid / b.packsIn)} a pack${best ? html` · best pack ${best[0]}: <b>${money(best[1])}</b>` : null}</div>`
        : best ? html`<div class="worth-sub">Best pack ${best[0]}: <b>${money(best[1])}</b></div>` : null}
    </section>
    ${top.length && top.some(x => valueOf(x, prods) > 0) ? html`<div class="section-h"><h2>Best pulls</h2></div>
      <div class="cards best-pulls">${top.filter(x => prods.get(x.pid)).map(x => { const p = prods.get(x.pid); return html`<a class="tile" key=${x.id} href=${"#/card/" + p.id}>
        <${Sleeve} p=${p} qty=${x.qty}/><div class="tile-meta"><div class="tile-name">${cleanName(p.name)}</div><div class="tile-sub">${p.number} · ${shortRarity(p.rarity)}</div>
        <div class="tile-price">${money(valueOf(x, prods))}</div></div></a>`; })}</div>` : null}
    ${byPack ? html`<div class="pack-chips" role="group" aria-label="Packs">${Array.from({length: b.opened}, (_, i) => i + 1).map(k => html`<button type="button" class="pack-chip" aria-pressed=${k === cur}
        aria-label=${"Pack " + k} onClick=${() => setAt(k)}><b>${k}</b><small class="num">${sum.packs[k] ? money(sum.packs[k]) : "–"}</small></button>`)}</div>
      <div class="pack-now"><h2>Pack ${cur}<span class="hint"> of ${b.done ? b.opened + " opened" : b.packsIn}</span></h2>
        ${!b.done ? html`<span class="pack-now-btns">${curEmpty && cur === b.opened && b.opened > 1 ? html`<button class="btn btn-quiet" type="button" onClick=${() => { save({opened: b.opened - 1}); setAt(b.opened - 1); }}>Didn't open it</button>` : null}
          <button class="btn" type="button" disabled=${cur >= b.packsIn} onClick=${nextPack}>Next pack<${Icon} name="chevron"/></button></span>` : null}</div>`
    : !b.done ? html`<div class="field"><span>Packs you opened</span><div class="stepper">
        <button type="button" aria-label="One fewer pack" onClick=${() => save({opened: Math.max(1, b.opened - 1)})}>−</button><output aria-live="polite">${b.opened}</output>
        <button type="button" aria-label="One more pack" disabled=${b.opened >= b.packsIn} onClick=${() => save({opened: Math.min(b.packsIn, b.opened + 1)})}>+</button></div>
        <span class="hint">of ${b.packsIn}${b.packsIn - b.opened ? "; the other " + plural(b.packsIn - b.opened, "pack") + " go back in your collection when you're done" : ""}</span></div>` : null}
    ${b.done && !missed ? html`<p class="hint" style="margin:14px 0 0"><button class="link" type="button" onClick=${() => setMissed(true)}>Put in a card you missed</button></p>` : html`
    <div class="search search-with-cam" style="margin:14px 0 10px"><${Icon} name="search"/><input class="input" type="search" ref=${input} enterkeyhint="search" autocomplete="off" autocapitalize="off" spellcheck="false"
      autofocus=${missed} placeholder=${everywhere ? "Any card: name or number" : "Card name or number, like 107"} aria-label="Find a card you pulled" value=${text} onInput=${e => setText(e.target.value)}/>
      <button class="icon-btn search-cam" type="button" aria-label="Read a pulled card's code with the camera" onClick=${() => setCam(true)}><${Icon} name="camera"/></button></div>
    ${b.ed !== "Foil" ? html`<div class="seg" style="margin:0 0 8px"><button type="button" class="chip" aria-pressed=${foilNext} onClick=${() => setFoilNext(!foilNext)}>Next one's foil</button></div>` : null}
    <p class="hint" style="margin:0 0 10px">${everywhere ? html`Searching every set. <button class="link" type="button" onClick=${() => setEverywhere(false)}>Just ${box ? box.setName : "this set"}</button>`
      : html`Searching ${box ? box.setName : "this set"}. <button class="link" type="button" onClick=${() => setEverywhere(true)}>Search every set</button>`}</p>`}
    ${found.length ? html`<div class="rows pull-found">${found.map(p => html`<button type="button" class="row" key=${p.id} onClick=${() => add(p)} aria-label=${"Add " + cleanName(p.name) + " " + (p.number || "") + " " + (p.rarity || "")}>
        <span class="pull-pic"><${Sleeve} p=${p}/></span><span><div class="row-title">${cleanName(p.name)}</div><div class="row-sub">${p.number} · ${shortRarity(p.rarity)}</div></span>
        <span class="row-end num">${money((priceOf(p, edFor(b, p)) || {}).m)}<${Icon} name="plus"/></span></button>`)}</div>`
      : text.trim() ? html`<p class="hint">${!everywhere && !setList ? "Loading the set's cards…" : "Nothing matches “" + text.trim() + "”."}</p>` : null}
    <div class="section-h"><h2>${byPack ? "In pack " + cur : "What you pulled"}</h2><span class="hint">${plural(shown.reduce((t, x) => t + x.qty, 0), "card")} · ${money(shown.reduce((t, x) => t + valueOf(x, prods), 0))}</span></div>
    ${shown.length ? html`<div class="rows">${shown.map(x => { const p = prods.get(x.pid); return html`<div class="row pull-row" key=${x.id}>
        <a class="pull-pic" href=${p ? "#/card/" + p.id : null}>${p ? html`<${Sleeve} p=${p}/>` : null}</a>
        <span><div class="row-title">${p ? cleanName(p.name) : "…"}</div><div class="row-sub">${p ? p.number + " · " + shortRarity(p.rarity) + " · " : ""}<span class="num">${money(valueOf(x, prods))}</span></div></span>
        <div class="stepper stepper-s"><button type="button" aria-label=${"One fewer " + (p ? cleanName(p.name) : "")} onClick=${() => step(x, -1)}>−</button><output>${x.qty}</output>
          <button type="button" aria-label=${"One more " + (p ? cleanName(p.name) : "")} onClick=${() => step(x, 1)}>+</button></div></div>`; })}</div>`
      : html`<p class="hint">${byPack ? "Find each card from this pack above, and tap it." : "Find each card you pulled above, and tap it. Two of the same: tap it again, or use +."}</p>`}
    ${!b.done ? html`<p class="hint">Each card goes into your collection${b.place ? " (" + b.place + ")" : ""} as you put it in.</p>` : null}
    <div class="btn-row" style="margin-top:22px">
      ${!b.done ? html`<button class="btn btn-ink" type="button" onClick=${finish}>Done opening</button>` : null}
      ${!b.done && !b.pulls.length ? html`<button class="btn btn-quiet" type="button" onClick=${putBack}>Put it back unopened</button>` : null}
      ${b.done ? html`<button class="btn btn-quiet" type="button" onClick=${forget}><${Icon} name="trash"/>Remove this opening</button>` : null}
    </div>
    ${b.done && b.left && b.left.qty ? html`<p class="hint">${plural(b.left.qty, "pack")} left unopened${b.left.item ? ", back in your collection" : " (MTG Vault has no single pack of this set to put back)"}.</p>` : null}
    ${cam ? html`<${CameraSheet} title=${byPack ? "Pack " + cur + ": what you pulled" : "What you pulled"} keepOpen onPick=${p => add(p, true)} onClose=${() => setCam(false)}/>` : null}`;
}
const valueOf = (x, prods) => { const p = prods.get(x.pid), pr = p && priceOf(p, x.ed); return pr && pr.m != null ? round2(pr.m * x.qty) : 0; };

// ---------- every opening: in Insights ----------
export function OpeningsView() {
  const store = useDb();
  const list = store.breaks.slice().sort((a, b) => String(b.started).localeCompare(String(a.started)));
  const prods = useProducts([...new Set(list.flatMap(productsOf))]);
  if (!list.length) return html`<div class="empty" style="padding-top:12px"><h2>No openings yet</h2>
    <p>Bought a box to open? Find it in your collection, tap it, then <b>Open it</b>. Put in what you pull (pack by pack, or all together) and see what it was worth against what you paid.</p></div>`;
  const sums = list.map(b => ({b, s: pulledValue(b, prods), vs: against(b)}));
  const paidOnes = sums.filter(x => x.b.paid != null), paid = round2(paidOnes.reduce((t, x) => t + paidFor(x.b), 0)), got = round2(paidOnes.reduce((t, x) => t + x.s.value, 0));
  return html`${paidOnes.length ? html`<section class="worth" aria-label="All your openings">
      <div class="worth-value">${moneyBig(got)}</div>
      <div class="worth-sub">pulled from ${plural(paidOnes.length, "opening")} you paid ${money(paid)} for · <b class=${got > paid ? "gain" : got < paid ? "loss" : ""}>${signed(round2(got - paid)) || "even"}</b></div></section>` : null}
    <div class="rows">${sums.map(({b, s, vs}) => { const d = vs ? round2(s.value - vs.v) : null; return html`<a class="row" key=${b.id} href=${"#/open/" + b.id}>
      <span class="code">${Math.min(b.opened, b.packsIn)}<small>/${b.packsIn}</small></span>
      <span><div class="row-title">${b.name}</div><div class="row-sub">${fmtDate(b.started)} · ${b.done ? plural(s.cards, "card") : "Still opening"}</div></span>
      <span class="row-end"><div class="num">${money(s.value)}</div>${d != null ? html`<div class=${"num " + (d > 0 ? "gain" : d < 0 ? "loss" : "")} style="font-size:.85rem">${signed(d) || "even"}</div>` : null}</span></a>`; })}</div>`;
}

// ---------- on a sealed product's page: opening it (a copy you have), and its openings ----------
export function OpenButton({p, copy}) {
  const [open, setOpen] = useState(false);
  if (!copy || !(copy.qty > 0)) return null;
  return html`<button class="btn btn-ink" type="button" onClick=${() => setOpen(true)}><${Icon} name="open"/>Open it</button>
    ${open ? html`<${OpenSheet} p=${p} copy=${copy} onClose=${() => setOpen(false)}/>` : null}`;
}
export function OpeningsOf({p}) {
  const store = useDb();
  const mine = store.breaks.filter(b => b.pid === p.id).sort((a, b) => String(b.started).localeCompare(String(a.started)));
  const prods = useProducts([...new Set(mine.flatMap(productsOf))]);
  if (!mine.length) return null;
  return html`<div class="section-h"><h2>Your openings</h2><span class="hint">${plural(mine.length, "time")}</span></div>
    <div class="rows">${mine.map(b => { const s = pulledValue(b, prods); return html`<a class="row" key=${b.id} href=${"#/open/" + b.id}>
      <span class="code">${Math.min(b.opened, b.packsIn)}<small>/${b.packsIn}</small></span>
      <span><div class="row-title">${fmtDate(b.started)}</div><div class="row-sub">${b.done ? plural(s.cards, "card") + " pulled" : "Still opening: tap to carry on"}</div></span>
      <span class="row-end num">${money(s.value)}</span></a>`; })}</div>`;
}

// ---------- open or sell sealed: what your finished openings of a set have pulled, a pack (at today's prices) ----------
// {packs, value, perPack, openings} from these openings; null: none
export function setPulls(breaks, prods) {
  let packs = 0, value = 0;
  for (const b of breaks) { packs += Math.min(b.opened, b.packsIn); value += pulledValue(b, prods).value; }
  return packs ? {packs, value: round2(value), perPack: value / packs, openings: breaks.length} : null;
}
// your finished openings of a set (its index): {s: setPulls, ...} or null, with the products they need
function useSetPulls(set) {
  const store = useDb();
  const done = store.breaks.filter(b => b.done);
  const prods = useProducts([...new Set(done.flatMap(productsOf))]);
  const mine = done.filter(b => { const x = prods.get(b.pid); return x && x.set === set; });
  return mine.length ? {s: setPulls(mine, prods), mine} : null;
}
// on a sealed product's page: opening it, going by what this set has pulled for you, against selling it sealed
export function OpenOrSell({p}) {
  const store = useDb();
  const got = useSetPulls(p.set);
  const [inside, setInside] = useState(null);
  useEffect(() => { let live = true; whatsInside(p).then(x => live && setInside(x)); return () => { live = false; }; }, [p.id]);
  if (!got || !got.s || !inside) return null;
  const {s, mine} = got, pr = priceOf(p), sealed = pr && pr.m != null ? pr.m : null;
  const last = mine.filter(b => b.pid === p.id && !b.loose).sort((a, b) => String(b.started).localeCompare(String(a.started)))[0];
  const packs = loose(inside.kind) ? 1 : inside.kind === "case" ? null : (last && last.packsIn) || (store.settings.packsIn || {})[p.id] || (inside.kind === "box" ? 24 : null);
  const opened = packs ? round2(s.perPack * packs) : null, diff = opened != null && sealed != null ? round2(opened - sealed) : null;
  return html`<div class="section-h"><h2>Open or sell?</h2></div>
    <p class="open-sell">Opened, a pack of this set has pulled <b>${money(s.perPack)}</b> for you, at today's prices: ${plural(s.packs, "pack")} from ${plural(s.openings, "opening")}.</p>
    ${opened != null && sealed != null ? html`<div class="facts open-sell-facts">
        <div class="fact"><b>${money(opened)}</b><span>Opened${packs > 1 ? ", " + packs + " packs" : ""}</span></div>
        <div class="fact"><b>${money(sealed)}</b><span>Sealed</span></div></div>
      <p class="open-sell"><b class=${diff > 0 ? "gain" : ""}>${diff > 0 ? "Opening it has come out " + money(diff) + " ahead" : diff < 0 ? "Selling it sealed comes out " + money(-diff) + " ahead" : "About even either way"}</b>.</p>` : null}
    <p class="hint">Prices only: fees, and the work of selling singles, aren't counted. The more packs you put in, the better the guess.</p>`;
}
// on a set's market page: what a pack has pulled for you, against the pack's price
export function SetPullsNote({set, pack}) {
  const got = useSetPulls(set);
  if (!got || !got.s) return null;
  const pr = pack ? priceOf(pack) : null;
  return html`<p class="hint set-pulls">Your openings: <b>${money(got.s.perPack)}</b> a pack pulled (${plural(got.s.packs, "pack")}, at today's prices)${pr && pr.m != null ? ", against " + money(pr.m) + " for a pack" : ""}.</p>`;
}
