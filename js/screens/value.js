// Your collection's value over time: a line of what it was worth each day Card Vault was opened (on either device),
// and before that an estimate from TCGplayer's prices a day, a week and a month back for the cards you had then. Over
// a month, three months, a year or everything: how much it changed, how much of that is cards you added and how much
// prices moving, and the day-by-day numbers. Tap or drag along the line to read a day.
import {html, useState, useEffect, useRef, useMemo, money, moneyBig, signed, today, fmtDate, useWidth} from "../ui.js";
import {useDb, setSetting} from "../store.js";
import {priceOf, condFactor, copyValue} from "../data.js";
import {useOwned} from "./cards.js";

const DAY = 864e5;
const dayOf = iso => String(iso || "").slice(0, 10);
const plusDays = (iso, n) => { const d = new Date(iso + "T12:00:00"); d.setDate(d.getDate() + n); return dayOf(d.toISOString()); };
const daysBetween = (a, b) => Math.round((new Date(b + "T12:00:00") - new Date(a + "T12:00:00")) / DAY);
const RANGES = [["m1", "Month", 31], ["m3", "3 months", 92], ["y1", "Year", 366], ["all", "Everything", Infinity]];

// what the collection was worth n days back (1, 7 or 30: the days TCGplayer's past prices are for), for the cards you
// had then: each at its price that day (a graded copy, or one with no past price, at today's)
export function estimateAt(owned, n, now) {
  const day = plusDays(now || today(), -n), k = "d" + n;
  let v = 0, any = false;
  for (const o of owned) {
    if (!o.p || dayOf(o.item.added) > day) continue;
    const pr = priceOf(o.p, o.item.ed);
    const each = !o.item.grade && pr && pr[k] != null ? pr[k] * condFactor(o.item.cond) : o.value;
    if (each != null) { v += each * o.item.qty; any = true; }
  }
  return any ? Math.round(v * 100) / 100 : null;
}
// the line: [{day, v, est}] oldest first. The days noted (db.worth), today's value if it isn't noted yet (nowValue),
// and, before the first of them, the estimates
export function valueLine(worth, owned, now, nowValue) {
  now = now || today();
  const noted = Object.keys(worth || {}).filter(d => d <= now).sort().map(day => ({day, v: worth[day], est: false}));
  if (nowValue != null && (worth || {})[now] == null) noted.push({day: now, v: Math.round(nowValue * 100) / 100, est: false});
  const first = noted.length ? noted[0].day : now;
  const est = [30, 7, 1].map(n => ({day: plusDays(now, -n), n})).filter(x => x.day < first)
    .map(x => ({day: x.day, v: estimateAt(owned, x.n, now), est: true})).filter(x => x.v != null);
  return est.concat(noted);
}
// a change over the range: {from, to, change, added (today's value of the cards added since), prices (the rest)}
export function changeOf(line, owned, since) {
  const pts = line.filter(x => x.day >= since);
  if (pts.length < 2) return null;
  const a = pts[0], b = pts[pts.length - 1];
  let added = 0;
  for (const o of owned) if (dayOf(o.item.added) > a.day) added += o.total;
  added = Math.round(added * 100) / 100;
  return {from: a, to: b, change: Math.round((b.v - a.v) * 100) / 100, added, prices: Math.round((b.v - a.v - added) * 100) / 100};
}

export function ValueView() {
  const store = useDb();
  const owned = useOwned();
  const [range, setRange] = useState(() => store.settings.valueRange || "m3");
  const [table, setTable] = useState(false);
  const now = today();
  const nowValue = owned.length && owned.every(o => o.p) ? owned.reduce((t, o) => t + o.total, 0) : null;
  const line = useMemo(() => valueLine(store.worth, owned, now, nowValue), [store.worth, owned, now, nowValue]);
  const r = RANGES.find(x => x[0] === range) || RANGES[1];
  const since = r[2] === Infinity ? "0000" : plusDays(now, -r[2]);
  const pts = line.filter(x => x.day >= since);
  const ch = changeOf(line, owned, since);
  const hi = pts.length ? pts.reduce((a, b) => b.v > a.v ? b : a) : null;
  if (!owned.length) return html`<p class="hint">Add cards to see their value over time.</p>`;
  return html`<div class="seg" role="group" aria-label="Over" style="margin:0 0 14px">${RANGES.map(([k, l]) => html`<button type="button" class="chip" aria-pressed=${range === k}
      onClick=${() => { setRange(k); setSetting("valueRange", k); }}>${l}</button>`)}</div>
    ${pts.length ? html`<div class="value-now"><b class="num">${moneyBig(pts[pts.length - 1].v)}</b>
      ${ch ? html`<span class=${"num " + (ch.change >= 0 ? "gain" : "loss")}>${signed(ch.change)}${ch.from.v ? " (" + (ch.change >= 0 ? "+" : "") + Math.round(100 * ch.change / ch.from.v) + "%)" : ""}</span>
        <span class="hint">since ${fmtDate(ch.from.day)}</span>` : null}</div>` : null}
    <${ValueChart} pts=${pts}/>
    ${pts.length < 2 ? html`<p class="hint">The line fills in as you open Card Vault each day.</p>` : null}
    ${ch ? html`<div class="facts value-facts">
      <div class="fact"><b class=${ch.added >= 0 ? "" : "loss"}>${signed(ch.added) || "$0.00"}</b><span>cards you added since ${fmtDate(ch.from.day)}</span></div>
      <div class="fact"><b class=${ch.prices >= 0 ? "gain" : "loss"}>${signed(ch.prices) || "$0.00"}</b><span>prices moving${ch.prices < 0 ? ", and cards that left" : ""}</span></div>
      ${hi ? html`<div class="fact"><b>${moneyBig(hi.v)}</b><span>its highest, ${fmtDate(hi.day)}</span></div>` : null}</div>` : null}
    ${line.some(x => x.est) ? html`<p class="hint value-note">The dashed part is an estimate: the cards you had then, at TCGplayer's prices from those days. From ${fmtDate((line.find(x => !x.est) || {day: now}).day)} on, it's what Card Vault worked out each day you opened it.</p>` : null}
    <p class="hint"><a href="#/insights/movers">Which cards moved it most</a></p>
    ${pts.length ? html`<button class="link" type="button" onClick=${() => setTable(!table)} aria-expanded=${table}>${table ? "Hide the numbers" : "Show the numbers"}</button>` : null}
    ${table ? html`<table class="value-table"><thead><tr><th scope="col">Day</th><th scope="col">Worth</th></tr></thead>
      <tbody>${pts.slice().reverse().map(x => html`<tr key=${x.day}><td>${fmtDate(x.day)}${x.est ? " (estimate)" : ""}</td><td class="num">${money(x.v)}</td></tr>`)}</tbody></table>` : null}`;
}

// the line itself: time along, value up; the estimated stretch dashed; a crosshair and the day's value where you touch
const H = 210, PAD = {l: 8, r: 52, t: 14, b: 26};
// (the scale's labels, in the gutter on the right: whole dollars, thousands as "$1.7k")
const tick = v => v >= 1000 ? "$" + (v / 1000).toFixed(v >= 1e4 ? 0 : 1) + "k" : "$" + Math.round(v);
export function ValueChart({pts}) {
  const box = useRef(null), w = useWidth(box) || 320;
  const [at, setAt] = useState(null);
  useEffect(() => setAt(null), [pts.length, pts.length ? pts[0].day : ""]);
  const geo = useMemo(() => {
    if (pts.length < 2) return null;
    const t0 = pts[0].day, span = Math.max(1, daysBetween(t0, pts[pts.length - 1].day));
    let lo = Math.min(...pts.map(p => p.v)), hi = Math.max(...pts.map(p => p.v));
    if (hi - lo < Math.max(1, hi * 0.02)) { const m = (hi + lo) / 2, d = Math.max(1, hi * 0.02); lo = m - d; hi = m + d; }
    const pad = (hi - lo) * 0.08;
    lo = Math.max(0, lo - pad); hi += pad;
    const x = d => PAD.l + (w - PAD.l - PAD.r) * daysBetween(t0, d) / span, y = v => PAD.t + (H - PAD.t - PAD.b) * (1 - (v - lo) / (hi - lo));
    const xy = pts.map(p => [x(p.day), y(p.v)]);
    const path = l => l.map(([a, b], i) => (i ? "L" : "M") + a.toFixed(1) + " " + b.toFixed(1)).join(" ");
    const cut = pts.findIndex(p => !p.est);   // (the estimates, then the days noted: joined, the join dashed)
    const dashed = cut < 0 ? xy : cut > 0 ? xy.slice(0, cut + 1) : [];
    const solid = cut < 0 ? [] : xy.slice(cut);
    const grid = [0.25, 0.5, 0.75].map(f => ({v: lo + (hi - lo) * (1 - f), y: PAD.t + (H - PAD.t - PAD.b) * f}));
    return {xy, solid: path(solid), dashed: path(dashed), grid, area: solid.length > 1 ? path(solid) + " L" + solid[solid.length - 1][0].toFixed(1) + " " + (H - PAD.b) + " L" + solid[0][0].toFixed(1) + " " + (H - PAD.b) + " Z" : ""};
  }, [pts, w]);
  if (!geo) return html`<div class="value-chart" ref=${box} style=${"height:" + H + "px"}></div>`;
  const near = cx => { let best = 0; geo.xy.forEach(([a], i) => { if (Math.abs(a - cx) < Math.abs(geo.xy[best][0] - cx)) best = i; }); return best; };
  const move = e => { const r = box.current.getBoundingClientRect(); setAt(near(e.clientX - r.left)); };
  const keys = e => {
    if (e.key === "ArrowLeft") { setAt(i => Math.max(0, (i == null ? pts.length : i) - 1)); e.preventDefault(); }
    else if (e.key === "ArrowRight") { setAt(i => Math.min(pts.length - 1, (i == null ? -1 : i) + 1)); e.preventDefault(); }
    else if (e.key === "Escape") setAt(null);
  };
  const p = at != null ? pts[at] : null, [cx, cy] = at != null ? geo.xy[at] : [0, 0];
  const last = pts[pts.length - 1];
  return html`<div class="value-chart" ref=${box} style=${"height:" + H + "px"} tabindex="0" role="img"
      aria-label=${"Your collection's value from " + fmtDate(pts[0].day) + " (" + money(pts[0].v) + ") to " + fmtDate(last.day) + " (" + money(last.v) + "). Use the arrow keys to read each day."}
      onPointerDown=${move} onPointerMove=${e => (e.pointerType !== "mouse" || e.buttons || at != null) && move(e)} onPointerLeave=${e => e.pointerType === "mouse" && setAt(null)} onKeyDown=${keys}>
    <svg width=${w} height=${H} viewBox=${"0 0 " + w + " " + H} aria-hidden="true">
      ${geo.grid.map(g => html`<line class="value-grid" x1=${PAD.l} x2=${w - PAD.r} y1=${g.y} y2=${g.y}/>`)}
      <line class="value-base" x1=${PAD.l} x2=${w - PAD.r} y1=${H - PAD.b} y2=${H - PAD.b}/>
      ${geo.area ? html`<path class="value-area" d=${geo.area}/>` : null}
      ${geo.dashed ? html`<path class="value-line value-est" d=${geo.dashed}/>` : null}
      ${geo.solid ? html`<path class="value-line" d=${geo.solid}/>` : null}
      ${p ? html`<line class="value-cross" x1=${cx} x2=${cx} y1=${PAD.t - 6} y2=${H - PAD.b}/><circle class="value-dot" cx=${cx} cy=${cy} r="5"/>` : null}
    </svg>
    ${geo.grid.map(g => html`<span class="value-tick" style=${"top:" + (g.y - 7) + "px"}>${tick(g.v)}</span>`)}
    <span class="value-day value-day-l">${fmtDate(pts[0].day)}</span><span class="value-day value-day-r" style=${"right:" + PAD.r + "px"}>${fmtDate(last.day)}</span>
    ${p ? html`<div class="value-tip" style=${"left:" + Math.min(Math.max(cx, 70), w - 70) + "px"} role="status"><b class="num">${money(p.v)}</b><span>${fmtDate(p.day)}${p.est ? " · estimate" : ""}</span></div>` : null}
  </div>`;
}
