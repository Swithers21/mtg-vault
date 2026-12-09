// Card Vault Wrapped: your year in cards, a screen at a time, like a story: the cards you added and what the
// collection's worth; your top addition and your rarest card; the boxes you opened and your best pull; master sets
// and checklists; the card you have most of; the decks your cards make; the shop's year. Then a picture of it all to
// share. Shown from December to the end of January (a banner on your cards), and any time from Settings.
import {html, useState, useEffect, useMemo, useRef, Icon, Sleeve, money, moneyBig, signed, plural, cleanName, shortRarity, round2} from "../ui.js";
import {useDb} from "../store.js";
import {useProducts, products, priceOf, copyValue, rarityRank, decksFor} from "../data.js";
import {checklistOf} from "./sets.js";
import {pulledValue, against} from "./opening.js";
import {ownedFor, deckName} from "./decks.js";
import {back} from "../nav.js";

const yearOf = iso => String(iso || "").slice(0, 4);
const monthName = m => new Date(2000, m, 1).toLocaleDateString("en-US", {month: "long"});
const dayWords = iso => new Date(String(iso).slice(0, 10) + "T12:00:00").toLocaleDateString("en-US", {month: "long", day: "numeric"});
// the Wrapped to show now: this year's in December, last year's in January; none otherwise (Settings still has it)
export function wrappedNow(d) {
  d = d || new Date();
  return d.getMonth() === 11 ? d.getFullYear() : d.getMonth() === 0 ? d.getFullYear() - 1 : null;
}
// the years to look back on (Settings): Wrapped season's, and each year you added cards in, newest first (three at most)
export function wrappedYears(items, d) {
  const now = wrappedNow(d), ys = new Set(items.map(x => +yearOf(x.added)).filter(Boolean));
  if (now) ys.add(now);
  if (!ys.size) ys.add((d || new Date()).getFullYear());
  return [...ys].sort((a, b) => b - a).slice(0, 3);
}
const SEEN = y => "mtgv.wrappedSeen." + y;
export const wrappedSeen = y => { try { return !!localStorage.getItem(SEEN(y)); } catch (e) { return false; } };
const markSeen = y => { try { localStorage.setItem(SEEN(y), "1"); } catch (e) { /* (storage off) */ } };

// ---------- the year, in facts ----------
// store: the database; prods: product id -> product; sets: [{name, have, total}] (checklists' progress); decks: the
// decks your cards make ({ready, closest}) or null. Every fact is null when the year has nothing for it.
export function wrapUp(year, store, prods, sets, decks) {
  const y = String(year);
  const items = store.items.filter(x => x.qty > 0);
  const mine = items.filter(x => !x.stock);
  const added = items.filter(x => yearOf(x.added) === y);
  const start = added.map(x => String(x.added).slice(0, 10)).sort()[0] || null;
  // (what the collection's worth: the cards you keep, not the shop's)
  let worth = 0;
  for (const x of mine) { const p = prods.get(x.pid), v = p ? copyValue(x, p) : null; if (v != null) worth += v * x.qty; }
  const days = Object.keys(store.worth || {}).filter(d => yearOf(d) === y).sort();
  const grew = days.length > 1 ? {from: days[0], v: round2(store.worth[days[days.length - 1]] - store.worth[days[0]])} : null;
  // (the best and the rarest card you added: each copy at today's price)
  const valued = added.filter(x => !x.stock).map(x => { const p = prods.get(x.pid); return {x, p, v: p ? copyValue(x, p) : null}; }).filter(o => o.p && o.p.kind !== "sealed");
  const top = valued.filter(o => o.v != null).sort((a, b) => b.v - a.v)[0] || null;
  const rarest = valued.slice().sort((a, b) => rarityRank(a.p.rarity) - rarityRank(b.p.rarity) || (b.v || 0) - (a.v || 0))[0] || null;
  // (boxes and packs opened, done this year)
  const opened = store.breaks.filter(b => b.done && yearOf(b.done) === y && !b.gone);
  let packs = 0, pulled = 0, bestBreak = null, bestPull = null;
  for (const b of opened) {
    packs += Math.min(b.opened, b.packsIn);
    const v = pulledValue(b, prods), vs = against(b), diff = vs ? round2(v.value - vs.v) : null;
    pulled += v.cards;
    if (!bestBreak || (diff != null && (bestBreak.diff == null || diff > bestBreak.diff))) bestBreak = {b, value: v.value, diff, vs};
    for (const x of b.pulls) { const p = prods.get(x.pid), pr = p && priceOf(p, x.ed); if (pr && pr.m != null && (!bestPull || pr.m > bestPull.v)) bestPull = {p, v: pr.m, b}; }
  }
  // (the card you have the most copies of, any printing)
  const byName = new Map();
  for (const x of mine) { const p = prods.get(x.pid); if (!p || p.kind === "sealed") continue; const k = cleanName(p.name); const o = byName.get(k) || {name: k, n: 0, p}; o.n += x.qty; byName.set(k, o); }
  const most = [...byName.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name))[0] || null;
  // (the shop's year)
  const sold = store.sales.filter(s => yearOf(s.date) === y);
  let revenue = 0, fees = 0, cost = 0, n = 0, best = null;
  const months = new Array(12).fill(0);
  for (const s of sold) {
    const t = s.price * s.qty;
    revenue += t; fees += s.fees || 0; cost += (s.cost || 0) * s.qty; n += s.qty;
    months[+String(s.date).slice(5, 7) - 1] += t;
    if (!best || s.price > best.price) best = s;
  }
  const bestMonth = sold.length ? months.indexOf(Math.max(...months)) : null;
  const finished = sets.filter(s => s.total && s.have >= s.total);
  const going = sets.filter(s => s.total && s.have < s.total).sort((a, b) => b.have / b.total - a.have / a.total);
  return {
    year: y, start, late: !!start && start.slice(5) > "01-31",
    added: added.length ? {copies: added.reduce((t, x) => t + x.qty, 0), printings: new Set(added.map(x => x.pid)).size, shop: added.filter(x => x.stock).reduce((t, x) => t + x.qty, 0)} : null,
    worth: mine.length ? {now: round2(worth), grew} : null,
    top, rarest: rarest && (!top || rarest.p.id !== top.p.id) ? rarest : null,
    opened: opened.length ? {n: opened.length, packs, pulled, best: bestBreak, pull: bestPull} : null,
    sets: sets.length ? {finished, going: going.slice(0, 3), all: sets.length} : null,
    most: most && most.n > 1 ? most : null,
    decks: decks && (decks.ready || decks.closest) ? decks : null,
    shop: sold.length ? {n, revenue: round2(revenue), profit: round2(revenue - fees - cost), best, bestMonth} : null,
  };
}

// ---------- the screen ----------
export function WrappedScreen({year}) {
  const store = useDb();
  const y = +year || wrappedNow() || new Date().getFullYear();
  const pids = useMemo(() => [...new Set(store.items.map(x => x.pid).concat(store.breaks.flatMap(b => (b.pulls || []).map(x => x.pid))))], [store.items, store.breaks]);
  const prods = useProducts(pids);
  const [looked, setLooked] = useState("");   // (the printings looked up: the ones the card list has, the rest skipped)
  useEffect(() => { let live = true; const k = pids.join(","); products(pids).then(() => live && setLooked(k)); return () => { live = false; }; }, [pids]);
  const [sets, setSets] = useState(null);
  const [decks, setDecks] = useState(undefined);
  // (each checklist's progress: the cards in it you have)
  useEffect(() => {
    let live = true;
    const have = new Set(store.items.filter(x => !x.stock && x.qty > 0).map(x => x.pid));
    Promise.all(store.lists.map(l => checklistOf(l).then(cards => ({name: l.name, have: cards.filter(p => have.has(p.id)).length, total: cards.length})).catch(() => null)))
      .then(r => { if (live) setSets(r.filter(Boolean)); });
    return () => { live = false; };
  }, [store.lists, store.items]);
  // (the decks your cards make: as the Decks tab counts them)
  useEffect(() => {
    let live = true;
    decksFor(ownedFor(store.items, true)).then(r => {
      if (!live) return;
      const ready = r.decks.filter(d => d.have === d.need).length;
      const closest = r.decks.filter(d => d.have < d.need).sort((a, b) => b.have / b.need - a.have / a.need || (a.need - a.have) - (b.need - b.have))[0];
      setDecks({ready, closest: closest ? {name: deckName(closest.type), have: closest.have, need: closest.need, format: r.formats[closest.f].name} : null});
    }, () => live && setDecks(null));
    return () => { live = false; };
  }, [store.items]);
  useEffect(() => markSeen(y), [y]);
  const loading = sets === null || decks === undefined || looked !== pids.join(",");
  // (once worked out, kept on the screen while anything changes underneath: worked out again when it's all in)
  const [facts, setFacts] = useState(null);
  useEffect(() => { if (!loading) setFacts(wrapUp(y, store, prods, sets, decks)); }, [loading, y, store.items, store.sales, store.breaks, store.worth, sets, decks]);
  if (!facts || facts.year !== String(y)) return html`<div class="wrapped"><div class="wrap-slide wrap-loading" role="status"><b>${y}</b><span>Putting your year together…</span></div></div>`;
  return html`<${Story} facts=${facts}/>`;
}

// the slides that have something to say, in order
function slidesOf(f) {
  const out = [["intro", Intro]];
  if (f.added || f.worth) out.push(["collection", Collection]);
  if (f.top) out.push(["top", Top]);
  if (f.rarest) out.push(["rarest", Rarest]);
  if (f.opened) out.push(["opened", Opened]);
  if (f.sets) out.push(["sets", Sets]);
  if (f.most) out.push(["most", Most]);
  if (f.decks) out.push(["decks", Decks]);
  if (f.shop) out.push(["shop", Shop]);
  out.push(["share", Share]);
  return out;
}
function Story({facts}) {
  const slides = slidesOf(facts);
  const [at, setAt] = useState(0);
  const go = n => setAt(Math.max(0, Math.min(slides.length - 1, n)));
  useEffect(() => {
    const k = e => { if (e.key === "ArrowRight" || e.key === " ") { e.preventDefault(); go(at + 1); } else if (e.key === "ArrowLeft") go(at - 1); else if (e.key === "Escape") back("cards"); };
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, [at, slides.length]);
  const [key, Slide] = slides[at];
  const tap = e => { if (e.target.closest("a, button")) return; const r = e.currentTarget.getBoundingClientRect(); go(e.clientX - r.left < r.width * 0.3 ? at - 1 : at + 1); };
  return html`<div class="wrapped" role="dialog" aria-modal="true" aria-label=${"Your " + facts.year + " in cards"}>
    <div class="wrap-bars" aria-hidden="true">${slides.map((s, i) => html`<i class=${i < at ? "done" : i === at ? "now" : ""} key=${s[0]}></i>`)}</div>
    <button class="icon-btn wrap-close" type="button" aria-label="Close" onClick=${() => back("cards")}><${Icon} name="close"/></button>
    <div class=${"wrap-slide wrap-at-" + key} key=${key} onClick=${tap} aria-live="polite"><${Slide} f=${facts}/></div>
    <div class="wrap-nav">
      <button class="btn wrap-btn" type="button" onClick=${() => go(at - 1)} disabled=${at === 0} aria-label="Back a screen"><${Icon} name="back"/></button>
      <span class="wrap-count">${at + 1} of ${slides.length}</span>
      <button class="btn wrap-btn" type="button" onClick=${() => go(at + 1)} disabled=${at === slides.length - 1} aria-label="Next screen"><${Icon} name="chevron"/></button></div>
  </div>`;
}

// ---------- each screen ----------
const Big = ({children, cls}) => html`<div class=${"wrap-big " + (cls || "")}>${children}</div>`;
function Intro({f}) {
  return html`<div class="wrap-kicker">Card Vault Wrapped</div><${Big} cls="foil-text">${f.year}<//>
    <h1 class="wrap-title">Your year in cards</h1>
    ${f.late ? html`<p class="wrap-p">Since you started Card Vault on ${dayWords(f.start)}.</p>` : null}
    <p class="wrap-hint">Tap to go on</p>`;
}
function Collection({f}) {
  return html`${f.added ? html`<p class="wrap-p">You added</p><${Big}>${f.added.copies.toLocaleString("en-US")}<//>
      <h2 class="wrap-title">${f.added.copies === 1 ? "card" : "cards"}</h2>
      <p class="wrap-p">${plural(f.added.printings, "different printing")}${f.added.shop ? ", " + plural(f.added.shop, "card") + " of them for the shop" : ""}.</p>` : null}
    ${f.worth ? html`<div class="wrap-card"><span>Your collection is worth</span><b class="foil-text">${moneyBig(f.worth.now)}</b>
      ${f.worth.grew && Math.abs(f.worth.grew.v) >= 0.01 ? html`<span class=${f.worth.grew.v > 0 ? "wrap-up" : "wrap-down"}>${signed(f.worth.grew.v)} since ${dayWords(f.worth.grew.from)}</span>` : null}</div>` : null}`;
}
function Featured({o, kicker, title, words}) {
  return html`<div class="wrap-kicker">${kicker}</div>
    <div class="wrap-feature"><${Sleeve} p=${o.p} size="big" eager/></div>
    <h2 class="wrap-title">${title}</h2>
    <p class="wrap-p">${words}</p>`;
}
const Top = ({f}) => html`<${Featured} o=${f.top} kicker="Your top addition" title=${cleanName(f.top.p.name)}
  words=${[f.top.p.number, f.top.p.rarity].filter(Boolean).join(" · ") + " · worth " + money(f.top.v)}/>`;
const Rarest = ({f}) => html`<${Featured} o=${f.rarest} kicker="Your rarest card" title=${cleanName(f.rarest.p.name)}
  words=${"A " + (f.rarest.p.rarity || "rare card") + (f.rarest.p.number ? ", " + f.rarest.p.number : "") + "."}/>`;
function Opened({f}) {
  const o = f.opened, b = o.best;
  return html`<p class="wrap-p">You opened</p><${Big}>${o.n}<//><h2 class="wrap-title">${o.n === 1 ? "box or pack" : "boxes and packs"}</h2>
    <p class="wrap-p">${plural(o.packs, "pack")}, ${plural(o.pulled, "card")} pulled.</p>
    ${b ? html`<div class="wrap-card"><span>Your best opening</span><b>${b.b.name}</b>
      <span>${moneyBig(b.value)} pulled${b.diff != null ? html`, <em class=${b.diff >= 0 ? "wrap-up" : "wrap-down"}>${signed(b.diff)}</em> on ${b.vs.words === "paid" ? "what you paid" : "its price"}` : ""}</span></div>` : null}
    ${o.pull ? html`<div class="wrap-pull"><span class="wrap-pull-pic"><${Sleeve} p=${o.pull.p}/></span><span><small>Best pull</small><b>${cleanName(o.pull.p.name)}</b><small>${shortRarity(o.pull.p.rarity)} · ${money(o.pull.v)}</small></span></div>` : null}`;
}
function Sets({f}) {
  const s = f.sets;
  return html`<div class="wrap-kicker">Master sets and checklists</div>
    <${Big}>${s.finished.length}<//><h2 class="wrap-title">${s.finished.length === 1 ? "finished" : "finished"}</h2>
    <p class="wrap-p">${s.finished.length ? s.finished.slice(0, 3).map(x => x.name).join(", ") + (s.finished.length > 3 ? " and more" : "") + "." : "Not one yet: here's where they stand."}</p>
    ${s.going.length ? html`<div class="wrap-sets">${s.going.map(x => html`<div class="wrap-set"><span><b>${x.name}</b><small>${x.have} of ${x.total}</small></span>
      <i class="wrap-meter"><i style=${"width:" + Math.round(100 * x.have / x.total) + "%"}></i></i></div>`)}</div>` : null}`;
}
function Most({f}) {
  return html`<div class="wrap-kicker">The card you have the most of</div>
    <div class="wrap-feature wrap-feature-s"><${Sleeve} p=${f.most.p} size="big" eager qty=${f.most.n}/></div>
    <${Big}>${f.most.n}<//><h2 class="wrap-title">copies of ${f.most.name}</h2>`;
}
function Decks({f}) {
  const d = f.decks;
  return html`<div class="wrap-kicker">From your cards alone</div>
    <${Big}>${d.ready}<//><h2 class="wrap-title">tournament ${d.ready === 1 ? "deck" : "decks"} you could build</h2>
    ${d.closest ? html`<div class="wrap-card"><span>${d.ready ? "Next closest" : "Your closest"}</span><b>${d.closest.name}</b><span>${d.closest.format} · ${d.closest.have} of ${d.closest.need} cards</span></div>` : null}`;
}
function Shop({f}) {
  const s = f.shop;
  return html`<div class="wrap-kicker">Withering TCG</div>
    <${Big}>${s.n.toLocaleString("en-US")}<//><h2 class="wrap-title">${s.n === 1 ? "card sold" : "cards sold"}</h2>
    <div class="wrap-duo"><div><span>In sales</span><b>${moneyBig(s.revenue)}</b></div><div><span>Profit</span><b class=${s.profit >= 0 ? "wrap-up" : "wrap-down"}>${moneyBig(s.profit)}</b></div></div>
    <p class="wrap-p">Best sale: ${s.best.name ? cleanName(s.best.name) : "a card"} for ${money(s.best.price)}${s.bestMonth != null ? ". Best month: " + monthName(s.bestMonth) : ""}.</p>`;
}
function Share({f}) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const share = async () => {
    setBusy(true); setMsg("");
    try {
      const blob = await sharePicture(f), name = "Card Vault Wrapped " + f.year + ".png";
      const file = typeof File === "function" ? new File([blob], name, {type: "image/png"}) : null;
      if (file && navigator.canShare && navigator.canShare({files: [file]})) {
        await navigator.share({files: [file], title: "My " + f.year + " in cards"});
      } else {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob); a.download = name;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
        setMsg("Saved the picture.");
      }
    } catch (e) { if (e && e.name !== "AbortError") setMsg("Couldn't make the picture here."); }
    setBusy(false);
  };
  return html`<div class="wrap-kicker">That was ${f.year}</div>
    <div class="wrap-summary">${summaryLines(f).map(([k, v]) => html`<div><span>${k}</span><b>${v}</b></div>`)}</div>
    <div class="btn-row wrap-share"><button class="btn btn-ink wrap-share-btn" type="button" onClick=${share} disabled=${busy}>${busy ? "Making the picture…" : "Share your year"}</button></div>
    ${msg ? html`<p class="wrap-hint" role="status">${msg}</p>` : null}`;
}
// the year in a few lines: on the last screen, and on the picture
export function summaryLines(f) {
  const out = [];
  if (f.added) out.push(["Cards added", f.added.copies.toLocaleString("en-US")]);
  if (f.worth) out.push(["Collection worth", moneyBig(f.worth.now)]);
  if (f.top) out.push(["Top addition", cleanName(f.top.p.name)]);
  if (f.opened) out.push(["Boxes and packs opened", String(f.opened.n)]);
  if (f.opened && f.opened.pull) out.push(["Best pull", cleanName(f.opened.pull.p.name)]);
  if (f.sets) out.push(["Master sets finished", String(f.sets.finished.length)]);
  if (f.most) out.push(["Most copies", f.most.n + " × " + f.most.name]);
  if (f.decks) out.push(["Decks you could build", String(f.decks.ready)]);
  if (f.shop) out.push(["Cards sold", f.shop.n.toLocaleString("en-US")]);
  return out;
}

// ---------- the picture to share: drawn, so it's yours to post (story-sized, 1080 x 1920) ----------
export async function sharePicture(f) {
  const W = 1080, H = 1920, c = document.createElement("canvas");
  c.width = W; c.height = H;
  const g = c.getContext("2d");
  try { await Promise.all(["800 120px 'Barlow Condensed'", "500 40px Barlow", "700 40px Barlow"].map(s => document.fonts.load(s))); } catch (e) { /* (the phone's own font, then) */ }
  const bg = g.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, "#14161C"); bg.addColorStop(1, "#22252E");
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  // (a foil sheen at the top, fading out)
  const foil = g.createLinearGradient(0, 0, W, 0);
  ["#ff9fd8", "#ffe27a", "#8ff5c9", "#86c4ff", "#c9a2ff"].forEach((col, i) => foil.addColorStop(i / 4, col));
  const sheen = document.createElement("canvas"), sg = sheen.getContext("2d");
  sheen.width = W; sheen.height = 760;
  const fade = sg.createLinearGradient(0, 0, 0, 760);
  fade.addColorStop(0, "rgba(255,255,255,1)"); fade.addColorStop(1, "rgba(255,255,255,0)");
  sg.fillStyle = fade; sg.fillRect(0, 0, W, 760);
  sg.globalCompositeOperation = "source-in"; sg.fillStyle = foil; sg.fillRect(0, 0, W, 760);
  g.globalAlpha = 0.2; g.drawImage(sheen, 0, 0); g.globalAlpha = 1;
  g.fillStyle = "#AEB4C0"; g.font = "600 46px Barlow, sans-serif"; g.textBaseline = "alphabetic";
  g.fillText("Card Vault Wrapped", 96, 230);
  g.fillStyle = foil; g.font = "800 300px 'Barlow Condensed', sans-serif";
  g.fillText(f.year, 88, 500);
  g.fillStyle = "#F5F6F8"; g.font = "700 74px 'Barlow Condensed', sans-serif";
  g.fillText("My year in cards", 96, 610);
  // (seven lines: the ones that say most, if the year has more)
  const ORDER = ["Cards added", "Collection worth", "Top addition", "Best pull", "Master sets finished", "Cards sold", "Most copies", "Boxes and packs opened", "Decks you could build"];
  const all = summaryLines(f), lines = ORDER.map(k => all.find(l => l[0] === k)).filter(Boolean).slice(0, 7);
  let y = 780;
  for (const [k, v] of lines) {
    g.fillStyle = "#9AA1AE"; g.font = "500 38px Barlow, sans-serif"; g.fillText(k, 96, y);
    g.fillStyle = "#F5F6F8"; g.font = "800 64px 'Barlow Condensed', sans-serif";
    let t = v;
    while (g.measureText(t).width > W - 192 && t.length > 4) t = t.slice(0, -2).trimEnd() + "…";
    g.fillText(t, 96, y + 70);
    g.strokeStyle = "rgba(255,255,255,.1)"; g.lineWidth = 2; g.beginPath(); g.moveTo(96, y + 104); g.lineTo(W - 96, y + 104); g.stroke();
    y += 140;
  }
  g.fillStyle = "#6F7686"; g.font = "500 34px Barlow, sans-serif"; g.fillText("Made with Card Vault", 96, H - 96);
  return new Promise((resolve, reject) => c.toBlob(b => b ? resolve(b) : reject(new Error("no picture")), "image/png"));
}

// ---------- the banner on your cards, while it's Wrapped season ----------
export function WrappedBanner() {
  const y = wrappedNow();
  const [hidden, setHidden] = useState(() => y == null || wrappedSeen(y));
  if (hidden) return null;
  return html`<div class="wrap-banner"><a href=${"#/wrapped/" + y}><span class="foil-text">${y}</span><b>Your year in cards is ready</b><small>Card Vault Wrapped</small></a>
    <button class="icon-btn" type="button" aria-label="Hide" onClick=${() => { markSeen(y); setHidden(true); }}><${Icon} name="close"/></button></div>`;
}
