// Getting cards graded. Your plan (cards you ticked, or "Get it graded" on a card); what sending them costs at each
// company (the cheapest level that takes each card's declared value, its wait, and what they'd be worth if they all
// came back 10s); starting it on the company's site and marking them sent; the cards at the graders, and their grades
// when they're back. A card's declared value is what a 10 would be worth (what the companies ask for).
import {html, useState, useMemo, Icon, Sleeve, money, moneyBig, signed, plural, cleanName, shortRarity, round2, today, fmtDate, toast, uid} from "../ui.js";
import {db, useDb, put, setSetting} from "../store.js";
import {useProducts, priceOf} from "../data.js";
import {psa10, tenFor, usePc} from "../pricecharting.js";
import {COMPANIES, companyName, feeTable, levelFor, levelFee, waitDays} from "../grading.js";

export function GradingView() {
  const store = useDb();
  usePc();
  const planIds = (store.settings.gradingPlan || []).filter(id => store.items.some(x => x.id === id && !x.grading && !x.grade));
  const plan = planIds.map(id => store.items.find(x => x.id === id));
  const away = store.items.filter(x => x.grading);
  const done = store.items.filter(x => x.grade && x.gradeResult).sort((a, b) => String(b.gradeResult.back).localeCompare(String(a.gradeResult.back))).slice(0, 12);
  const products = useProducts(plan.concat(away, done).map(x => x.pid));
  const [sending, setSending] = useState(null);
  const [backOf, setBackOf] = useState(null);
  const cards = plan.map(it => {
    const p = products.get(it.pid), pr = p && priceOf(p, it.ed), raw = pr ? pr.m : null;
    return {it, p, raw, ten: p ? psa10(p, it.ed, raw) : null};
  }).filter(c => c.p);
  const drop = id => setSetting("gradingPlan", (db.settings.gradingPlan || []).filter(x => x !== id));
  const compare = useMemo(() => compareCompanies(cards), [cards.map(c => c.it.id + (c.ten ? c.ten.v : "")).join(","), store.settings.gradeShip, JSON.stringify(store.settings.gradeLevels || {})]);
  return html`
    <section class="section-h" style="margin-top:0"><h2>Your plan</h2><span class="hint">${plan.length ? plural(plan.reduce((t, x) => t + 1, 0), "card") : ""}</span></section>
    ${cards.length ? html`<div class="rows">${cards.map(c => html`<div class="row" key=${c.it.id}>
        <span style="width:40px"><${Sleeve} p=${c.p}/></span>
        <span><div class="row-title">${cleanName(c.p.name)}</div><div class="row-sub">${c.p.number} · ${shortRarity(c.p.rarity)} · raw ${money(c.raw)} · 10: ${c.ten ? money(c.ten.v) + (c.ten.from === "estimate" ? " (est.)" : "") : "–"}</div></span>
        <button class="icon-btn" type="button" aria-label=${"Take " + cleanName(c.p.name) + " out of the plan"} onClick=${() => drop(c.it.id)}><${Icon} name="close"/></button></div>`)}</div>`
      : html`<p class="hint">No cards in the plan yet. Tick cards in <a href="#/insights/worth">Worth grading</a>, or tap “Get it graded” on a card's page.</p>`}
    ${cards.length ? html`<section class="section-h"><h2>What it costs at each company</h2></section>
      <p class="hint" style="margin:-6px 0 12px">Each card goes at the company's cheapest open level that takes its declared value (what a 10 would be worth), plus ${money(store.settings.gradeShip == null ? 20 : +store.settings.gradeShip)} shipping and insurance an order (Settings). Fees from each company's own price list.</p>
      <div class="graders">${compare.map((c, n) => html`<${CompanyCard} key=${c.co.id} c=${c} best=${n === 0 && c.ok} onSend=${() => setSending(c)}/>`)}</div>` : null}
    ${away.length ? html`<section class="section-h"><h2>At the graders</h2><span class="hint">${plural(away.length, "card")}</span></section>
      <div class="rows">${away.sort((a, b) => String(a.grading.sent).localeCompare(String(b.grading.sent))).map(it => { const p = products.get(it.pid), g = it.grading, wd = waitDays(g.days);
        const due = wd ? new Date(new Date(g.sent + "T12:00:00").getTime() + wd * 864e5).toISOString().slice(0, 10) : null; return html`<div class="row" key=${it.id}>
        <span style="width:40px"><${Sleeve} p=${p}/></span>
        <span><div class="row-title">${p ? cleanName(p.name) : "…"}</div><div class="row-sub">${companyName(g.co)}${g.level ? " " + g.level : ""} · sent ${fmtDate(g.sent)}${due ? " · back by about " + fmtDate(due) : ""}${g.order ? " · order " + g.order : ""}</div></span>
        <button class="btn btn-quiet" style="min-height:36px;padding:0 12px" type="button" onClick=${() => setBackOf(it)}>It's back</button></div>`; })}</div>` : null}
    ${done.length ? html`<section class="section-h"><h2>Back from grading</h2></section>
      <div class="rows">${done.map(it => { const p = products.get(it.pid), r = it.gradeResult; return html`<a class="row" key=${it.id} href=${"#/card/" + it.pid + "?copy=" + it.id}>
        <span style="width:40px"><${Sleeve} p=${p}/></span>
        <span><div class="row-title">${p ? cleanName(p.name) : "…"}</div><div class="row-sub">${fmtDate(r.back)}${r.cost != null ? " · cost " + money(r.cost) : ""}${r.raw != null ? " · raw then " + money(r.raw) : ""}</div></span>
        <span class="row-end slab-mini">${it.grade.co} ${it.grade.g}</span></a>`; })}</div>` : null}
    ${sending ? html`<${SendSheet} c=${sending} cards=${cards} onClose=${() => setSending(null)}/>` : null}
    ${backOf ? html`<${BackSheet} it=${backOf} p=${products.get(backOf.pid)} onClose=${() => setBackOf(null)}/>` : null}`;
}

// each company: per card the level, its fee; together the cost, the longest wait, and the value if all come back 10s
export function compareCompanies(cards) {
  const ship = db.settings.gradeShip == null ? 20 : +db.settings.gradeShip, n = cards.length;
  return COMPANIES.map(co => {
    const t = feeTable(co.id), per = [];
    let fees = 0, tens = 0, asPsa = false, est = false, raws = 0, ok = true, longest = 0, longestDays = "";
    for (const c of cards) {
      const declared = c.ten ? c.ten.v : (c.raw || 0) * 4;
      const l = levelFor(co.id, declared, n, (db.settings.gradeLevels || {})[co.id]);
      if (!l) { ok = false; per.push({c, l: null}); continue; }
      const fee = levelFee(l, declared), ten = tenFor(co.id, c.p, c.it.ed, c.raw);
      fees += fee; raws += c.raw || 0;
      if (ten) { tens += ten.v; if (ten.asPsa) asPsa = true; if (ten.from === "estimate") est = true; }
      const wd = waitDays(l.days) || 0;
      if (wd >= longest) { longest = wd; longestDays = l.days; }
      per.push({c, l, fee, declared});
    }
    const levels = {};
    for (const x of per) if (x.l) levels[x.l.name] = (levels[x.l.name] || 0) + 1;
    const cost = round2(fees + (ok && n ? ship : 0));
    return {co, t, per, ok, fees: round2(fees), cost, tens: round2(tens), raws: round2(raws), gain: round2(tens - raws - cost), levels, longestDays, asPsa, est};
  }).sort((a, b) => (b.ok - a.ok) || b.gain - a.gain);
}
function CompanyCard({c, best, onSend}) {
  const lv = Object.entries(c.levels).map(([name, k]) => (Object.keys(c.levels).length > 1 ? k + " at " : "") + name).join(", ");
  return html`<div class=${"grader" + (c.ok ? "" : " grader-off")}>
    <div class="grader-head"><b>${c.co.name}</b>${best ? html`<span class="grader-best">Best value</span>` : null}</div>
    ${c.ok ? html`
      <div class="grader-cost num">${money(c.cost)}</div>
      <div class="hint">${lv}${c.longestDays ? ", " + c.longestDays + " business days" : ""}</div>
      <div class="grader-line"><span>If they all come back 10s</span><b class="num">${moneyBig(c.tens)}</b></div>
      <div class="grader-line"><span>After the raw cards and grading</span><b class=${"num " + (c.gain >= 0 ? "gain" : "loss")}>${signed(c.gain)}</b></div>
      ${c.asPsa || c.est ? html`<div class="hint" style="font-size:.78rem">${c.est ? "Some 10s are estimates. " : ""}${c.asPsa ? "No " + c.co.id + " 10 sales on PriceCharting for some, so PSA 10 prices stand in." : ""}</div>` : null}
      <div class="btn-row" style="margin-top:10px"><a class="btn btn-quiet" style="min-height:38px" href=${c.co.start} target="_blank" rel="noopener">Start at ${c.co.id}</a>
        <button class="btn btn-ink" style="min-height:38px" type="button" onClick=${onSend}>Mark as sent</button></div>`
      : html`<p class="hint" style="margin:6px 0 0">Not taking these cards right now: no open level takes ${c.per.some(x => !x.l) ? "all their declared values" : "them"}.${c.t && c.t.note ? " " + c.t.note : ""}</p>
        <a class="hint" href=${c.co.prices} target="_blank" rel="noopener">Their price list</a>`}
  </div>`;
}

// marking the plan as sent: the date, the order number; a copy taken out of a stack becomes its own entry
function SendSheet({c, cards, onClose}) {
  const [sent, setSent] = useState(today());
  const [order, setOrder] = useState("");
  const send = () => {
    const recs = [];
    const each = round2(c.cost / Math.max(1, cards.length));
    for (const x of c.per) {
      if (!x.l) continue;
      const it = db.items.find(i => i.id === x.c.it.id);
      if (!it) continue;
      const g = {co: c.co.id, level: x.l.name, days: x.l.days || "", sent, order: order.trim(), cost: each, raw: x.c.raw};
      if (it.qty > 1) {
        recs.push(Object.assign({}, it, {qty: it.qty - 1}));
        recs.push(Object.assign({}, it, {id: uid(), qty: 1, grading: g, added: new Date().toISOString()}));
      } else recs.push(Object.assign({}, it, {grading: g}));
    }
    const u = put("items", recs);
    const was = db.settings.gradingPlan || [];
    setSetting("gradingPlan", []);
    toast("Marked " + plural(cards.length, "card") + " as sent to " + c.co.id, () => { u(); setSetting("gradingPlan", was); });
    onClose();
  };
  return html`<div class="scrim" onClick=${onClose}></div>
    <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="sendTitle">
      <div class="grabber"></div>
      <div class="sheet-head"><h2 id="sendTitle">Sent to ${c.co.name}</h2><button class="icon-btn" type="button" onClick=${onClose} aria-label="Close"><${Icon} name="close"/></button></div>
      <p class="hint" style="margin-top:0">${plural(cards.length, "card")}, ${money(c.cost)} in all. They show under “At the graders” until you enter their grades.</p>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px">
        <label class="field"><span>Sent on</span><input class="input" type="date" value=${sent} onInput=${e => setSent(e.target.value || today())}/></label>
        <label class="field"><span>Order number (optional)</span><input class="input" value=${order} onInput=${e => setOrder(e.target.value)}/></label></div>
      <button class="btn btn-ink btn-block" type="button" onClick=${send}>Mark as sent</button>
    </div>`;
}

// a card back from grading: its grade (and the cert number); it becomes a graded copy
const GRADES = ["10", "9.5", "9", "8.5", "8", "7"];
function BackSheet({it, p, onClose}) {
  const [g, setG] = useState("10");
  const [cert, setCert] = useState("");
  const save = () => {
    const r = it.grading;
    const rec = Object.assign({}, it, {grade: {co: r.co, g: String(g).trim(), cert: cert.trim()}, cond: "NM",
      gradeResult: {co: r.co, level: r.level, sent: r.sent, back: today(), cost: r.cost, raw: r.raw}});
    delete rec.grading;
    toast((p ? cleanName(p.name) : "The card") + " came back " + r.co + " " + rec.grade.g, put("items", rec));
    onClose();
  };
  return html`<div class="scrim" onClick=${onClose}></div>
    <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="backTitle">
      <div class="grabber"></div>
      <div class="sheet-head"><h2 id="backTitle">Back from ${it.grading.co}</h2><button class="icon-btn" type="button" onClick=${onClose} aria-label="Close"><${Icon} name="close"/></button></div>
      <p class="hint" style="margin-top:0">${p ? cleanName(p.name) + ", " + p.number : ""}</p>
      <div class="field"><span>Grade</span><div class="seg">${GRADES.map(x => html`<button type="button" class="chip" aria-pressed=${g === x} onClick=${() => setG(x)}>${x}</button>`)}
        <input class="input" style="width:90px;min-height:38px" aria-label="Another grade" placeholder="Other" value=${GRADES.includes(g) ? "" : g} onInput=${e => setG(e.target.value)}/></div></div>
      <label class="field"><span>Certificate number (optional)</span><input class="input" inputmode="numeric" value=${cert} onInput=${e => setCert(e.target.value)}/></label>
      <button class="btn btn-ink btn-block" type="button" disabled=${!String(g).trim()} onClick=${save}>Save the grade</button>
    </div>`;
}
