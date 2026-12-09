// Insights: your collection's value over time (value.js), your cards' biggest movers (today, this week, this month), and the ones worth grading: where a PSA 10
// beats the raw card plus grading by more than you set. Graded prices come from PriceCharting when your key is in
// Settings (looked up a card a second, the dearest cards first), else an estimate, and it says which.
import {html, useState, useEffect, useMemo, Icon, Sleeve, money, moneyBig, signed, plural, cleanName, shortRarity, round2} from "../ui.js";
import {db, useDb, setSetting} from "../store.js";
import {useProducts, priceOf, condFactor} from "../data.js";
import {pcKeyNow, pcLookup, pcKnown, psa10, usePc} from "../pricecharting.js";
import {levelFor, levelFee, companyName, onFees} from "../grading.js";
import {back} from "../nav.js";
import {GradingView} from "./graders.js";
import {OpeningsView} from "./opening.js";
import {ValueView} from "./value.js";

const VIEWS = [["value", "Value over time"], ["movers", "Biggest movers"], ["worth", "Worth grading"], ["grading", "Grading"], ["openings", "Box openings"]];
export function InsightsScreen({view}) {
  const v = VIEWS.some(([k]) => k === view) ? view : "value";
  return html`<header class="top"><button class="icon-btn back" type="button" onClick=${() => back("cards")} aria-label="Back"><${Icon} name="back"/></button><h1>Insights</h1></header>
    <div class="seg" role="tablist" aria-label="Insights" style="margin:0 0 18px">${VIEWS.map(([k, l]) => html`<a class="chip" role="tab" style="display:inline-flex;align-items:center;text-decoration:none"
      aria-pressed=${v === k} aria-selected=${v === k} href=${"#/insights/" + k}>${l}</a>`)}</div>
    ${v === "value" ? html`<${ValueView}/>` : v === "movers" ? html`<${Movers}/>` : v === "worth" ? html`<${WorthGrading}/>` : v === "openings" ? html`<${OpeningsView}/>` : html`<${GradingView}/>`}`;
}

// ---------- biggest movers ----------
const PERIODS = [["d1", "Today", "since yesterday"], ["d7", "This week", "this week"], ["d30", "This month", "this month"]];
function Movers() {
  const store = useDb();
  const [period, setPeriod] = useState(() => store.settings.moverPeriod || "d7");
  const items = store.items.filter(x => !x.stock && !x.grade);
  const products = useProducts(items.map(x => x.pid));
  const rows = useMemo(() => {
    const out = [];
    for (const it of items) {
      const p = products.get(it.pid), pr = p && priceOf(p, it.ed);
      if (!pr || pr.m == null || pr[period] == null || !pr[period]) continue;
      const f = condFactor(it.cond), each = (pr.m - pr[period]) * f;
      out.push({it, p, now: pr.m * f, each, total: round2(each * it.qty), pct: (pr.m - pr[period]) / pr[period]});
    }
    return out;
  }, [items, products, period]);
  const up = rows.filter(r => r.total >= 0.01).sort((a, b) => b.total - a.total).slice(0, 10);
  const down = rows.filter(r => r.total <= -0.01).sort((a, b) => a.total - b.total).slice(0, 10);
  const net = round2(rows.reduce((t, r) => t + r.total, 0)), words = PERIODS.find(x => x[0] === period)[2];
  const list = (title, rs) => rs.length ? html`<section class="section-h"><h2>${title}</h2></section>
    <div class="rows">${rs.map(r => html`<a class="row" key=${r.it.id} href=${"#/card/" + r.p.id + "?copy=" + r.it.id}>
      <span style="width:44px"><${Sleeve} p=${r.p}/></span>
      <span><div class="row-title">${cleanName(r.p.name)}</div><div class="row-sub">${r.p.number} · ${shortRarity(r.p.rarity)}${r.it.qty > 1 ? " · " + r.it.qty + " copies" : ""}</div></span>
      <span class="row-end"><div class=${"num " + (r.total > 0 ? "gain" : "loss")}>${signed(r.total)}</div><div class="hint">${money(r.now)} (${(r.pct > 0 ? "+" : "") + Math.round(r.pct * 100)}%)</div></span></a>`)}</div>` : null;
  return html`<div class="seg" role="group" aria-label="Over" style="margin:0 0 14px">${PERIODS.map(([k, l]) => html`<button type="button" class="chip" aria-pressed=${period === k}
      onClick=${() => { setPeriod(k); setSetting("moverPeriod", k); }}>${l}</button>`)}</div>
    ${up.length || down.length ? html`<p class="worth-sub" style="margin:0 0 6px">Your cards moved <b class=${net >= 0 ? "gain" : "loss"}>${signed(net)}</b> ${words}.</p>` : null}
    ${list("Up", up)}${list("Down", down)}
    ${!up.length && !down.length ? html`<p class="hint">${items.length ? "No price changes " + words + " for your cards." : "Add cards to see how their prices move."}</p>` : null}`;
}

// ---------- worth grading ----------
// The cost of grading one card at a company: its fee at the level that takes this declared value, plus your share of
// the order's shipping and insurance
export function gradeCost(co, declared, cards) {
  const l = levelFor(co, declared, cards, (db.settings.gradeLevels || {})[co]);
  if (!l) return null;
  const ship = db.settings.gradeShip == null ? 20 : +db.settings.gradeShip;
  return {level: l, fee: levelFee(l, declared), each: round2(levelFee(l, declared) + ship / Math.max(1, cards || 1))};
}
// near-mint, ungraded copies of yours (and the shop's), each with what grading would gain
export function useGradeCandidates() {
  const store = useDb();
  usePc();
  const [, force] = useState(0);
  useEffect(() => onFees(() => force(v => v + 1)), []);
  const items = store.items.filter(x => !x.grade && !x.grading && x.cond === "NM");
  const products = useProducts(items.map(x => x.pid));
  const co = store.settings.gradeCo || "PSA";
  return items.map(it => {
    const p = products.get(it.pid);
    if (!p || p.kind !== "card") return null;
    const pr = priceOf(p, it.ed), raw = pr ? pr.m : null;
    if (raw == null) return null;
    const ten = psa10(p, it.ed, raw), cost = ten ? gradeCost(co, ten.v, 1) : null;
    return {it, p, raw, ten, cost, gain: ten && cost ? round2(ten.v - raw - cost.each) : null};
  }).filter(Boolean);
}
function WorthGrading() {
  const store = useDb();
  const pc = usePc();
  const all = useGradeCandidates();
  const key = pcKeyNow(), co = store.settings.gradeCo || "PSA", min = store.settings.gradeMin == null ? 25 : +store.settings.gradeMin;
  const plan = new Set(store.settings.gradingPlan || []);
  // (PriceCharting, the dearest cards first, a card a second: what isn't known yet; each answer updates the list)
  const todo = useMemo(() => key ? all.filter(c => c.raw >= 3 && !pcKnown(c.p, c.it.ed)).sort((a, b) => b.raw - a.raw).slice(0, 60) : [], [key, all.length]);
  const [looked, setLooked] = useState({done: 0, of: 0});
  useEffect(() => {
    if (!todo.length) return;
    let live = true;
    setLooked({done: 0, of: todo.length});
    (async () => {
      let n = 0;
      for (const c of todo) {
        if (!live) return;
        try { await pcLookup(c.p, c.it.ed); } catch (e) { if (e.badKey || e.noKey) return; }
        n++;
        if (live) setLooked({done: n, of: todo.length});
      }
    })();
    return () => { live = false; };
  }, [todo.map(c => c.it.id).join(",")]);
  const shown = all.filter(c => c.gain != null && c.gain >= min).sort((a, b) => b.gain - a.gain);
  const toggle = id => { const next = new Set(plan); if (next.has(id)) next.delete(id); else next.add(id); setSetting("gradingPlan", [...next]); };
  const fromPc = all.filter(c => c.ten && c.ten.from === "PriceCharting").length;
  return html`
    <p class="hint" style="margin:0 0 6px">Your near-mint cards where a ${co === "PSA" ? "PSA" : companyName(co)} 10 would be worth more than the raw card and grading together, by at least ${money(min)}. Grading is costed at ${companyName(co)}'s cheapest level that takes the card, plus your shipping (Settings).</p>
    ${!key ? html`<p class="verdict" style="margin:10px 0 14px">These use an estimate of a PSA 10 (four times the raw price, plus $25). <a href="#/settings">Add your PriceCharting key</a> for what graded copies really sell for.</p>`
      : pc.bad ? html`<p class="verdict verdict-high" style="margin:10px 0 14px">PriceCharting didn't accept your key. <a href="#/settings">Check it in Settings</a>.</p>`
      : looked.of && looked.done < looked.of ? html`<p class="hint" role="status">Looking up graded prices on PriceCharting: ${looked.done} of ${looked.of} (a card a second).</p>`
      : html`<p class="hint">${plural(fromPc, "card")} priced from PriceCharting's graded sales${all.length - fromPc ? ", " + (all.length - fromPc) + " estimated" : ""}.</p>`}
    ${shown.length ? html`<div class="rows" style="margin-top:12px">${shown.map(c => html`<div class="row grade-row" key=${c.it.id}>
      <label class="tick"><input type="checkbox" checked=${plan.has(c.it.id)} onChange=${() => toggle(c.it.id)} aria-label=${"Add " + cleanName(c.p.name) + " to the grading plan"}/></label>
      <a href=${"#/card/" + c.p.id + "?copy=" + c.it.id} style="text-decoration:none;min-width:0;display:grid;grid-template-columns:40px minmax(0,1fr);gap:10px;align-items:center">
        <${Sleeve} p=${c.p}/><span><div class="row-title">${cleanName(c.p.name)}</div><div class="row-sub">${c.p.number} · ${shortRarity(c.p.rarity)} · raw ${money(c.raw)} · 10: ${money(c.ten.v)}${c.ten.from === "estimate" ? " (est.)" : ""}</div></span></a>
      <span class="row-end"><div class="num gain">${signed(c.gain)}</div><div class="hint">after ${money(c.cost.each)}</div></span></div>`)}</div>
      <div class="btn-row"><a class="btn btn-ink" href="#/insights/grading">${plan.size ? "Compare companies for " + plural(plan.size, "card") : "Tick cards, then compare companies"}</a></div>`
      : html`<p class="hint" style="margin-top:12px">${all.length ? "None of your near-mint cards clears " + money(min) + " after grading right now." : "Near-mint cards you own show here."}</p>`}`;
}
