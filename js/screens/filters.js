// Filters for your cards: narrow down what's shown (only Japanese cards, only Secret Rares, only what's in Binder 2),
// whatever order it's in. Kept between visits (settings.cardsFilter); each one in use shows as a chip to take it off.
//   {lang: [...], rar: [...], set: [...], place: [...], ed: [...], cond: [...], min, max, flags: [...]}
// Within one kind, any of what's picked; across kinds, all of them ("Japanese" and "Secret Rare": Japanese Secret Rares).
import {html, useState, useMemo, Icon, plural, shortRarity, fmtDate} from "../ui.js";
import {rarityRank, setOf, setDateOf, CONDITIONS, condName} from "../data.js";
import {ownPhoto} from "../photos.js";

export const LANGUAGES = ["English", "Japanese", "Korean"];
const LANG_EDS = new Set(["Japanese", "Korean"]);   // (a Japanese or Korean printing's "edition" is its language: not an edition to pick)
const DAY = 864e5;
// the yes-or-no ones: [key, chip, does a copy pass it ({item, p, value})]
export const FLAGS = [
  ["nophoto", "No photo yet", o => !!o.p && !ownPhoto(o.p.id) && o.p.noPhoto && !o.p.pic],
  ["dupes", "More than one copy", o => o.item.qty > 1],
  ["recent", "Added in the last 30 days", o => Date.now() - new Date(o.item.added || 0).getTime() <= 30 * DAY],
  ["up", "Price up this week", o => weekMove(o) > 0],
  ["down", "Price down this week", o => weekMove(o) < 0],
  ["graded", "Graded", o => !!o.item.grade],
  ["paid", "Paid less than it's worth", o => o.item.paid != null && o.value != null && +o.item.paid < o.value]
];
function weekMove(o) {
  const pr = o.p && o.p.prices && (o.p.prices[o.item.ed] || Object.values(o.p.prices)[0]);
  return pr && pr.m != null && pr.d7 != null ? pr.m - pr.d7 : 0;
}
const placeOf = o => (o.item.place || "").trim();
export const langOf = p => (p && p.lang) || "English";

// how many filters are in use (each value picked, a price limit, each yes-or-no one)
export function filterCount(f) {
  if (!f) return 0;
  return ["lang", "rar", "set", "place", "ed", "cond", "flags"].reduce((n, k) => n + ((f[k] || []).length), 0) + (f.min != null ? 1 : 0) + (f.max != null ? 1 : 0);
}
// your copies that pass every filter in use
export function applyFilters(list, f) {
  if (!filterCount(f)) return list;
  const has = k => f[k] && f[k].length ? new Set(f[k]) : null;
  const lang = has("lang"), rar = has("rar"), set = has("set"), place = has("place"), ed = has("ed"), cond = has("cond");
  const flags = (f.flags || []).map(k => FLAGS.find(x => x[0] === k)).filter(Boolean);
  return list.filter(o => {
    if (!o.p) return false;
    if (lang && !lang.has(langOf(o.p))) return false;
    if (rar && !rar.has(o.p.rarity || "")) return false;
    if (set && !set.has(setOf(o.p))) return false;
    if (place && !place.has(placeOf(o))) return false;
    if (ed && !ed.has(o.item.ed || "")) return false;
    if (cond && !cond.has(o.item.cond || "NM")) return false;
    if (f.min != null && !(o.value != null && o.value >= f.min)) return false;
    if (f.max != null && !(o.value != null && o.value <= f.max)) return false;
    for (const [, , pass] of flags) if (!pass(o)) return false;
    return true;
  });
}
// what there is to pick from, in your cards: each kind's values with how many copies have it
export function facetsOf(list) {
  const count = (key) => { const m = new Map(); for (const o of list) if (o.p) { const k = key(o); if (k != null) m.set(k, (m.get(k) || 0) + o.item.qty); } return m; };
  const lang = count(o => langOf(o.p)), rar = count(o => o.p.rarity || ""), place = count(placeOf), ed = count(o => o.item.ed && !LANG_EDS.has(o.item.ed) ? o.item.ed : null);
  const cond = count(o => o.item.cond || "NM"), sets = count(o => setOf(o.p)), setDate = new Map();
  for (const o of list) if (o.p && !setDate.has(setOf(o.p))) setDate.set(setOf(o.p), setDateOf(o.p));
  return {
    lang: LANGUAGES.filter(l => lang.has(l)).map(l => [l, lang.get(l)]),
    rar: [...rar].sort((a, b) => rarityRank(a[0]) - rarityRank(b[0])),
    set: [...sets].sort((a, b) => String(setDate.get(b[0]) || "").localeCompare(String(setDate.get(a[0]) || "")) || a[0].localeCompare(b[0])).map(([s, n]) => [s, n, setDate.get(s)]),
    place: [...place].sort((a, b) => (!a[0]) - (!b[0]) || a[0].localeCompare(b[0], "en", {sensitivity: "base", numeric: true})),
    ed: [...ed].sort((a, b) => a[0].localeCompare(b[0])),
    cond: CONDITIONS.map(c => c[0]).filter(c => cond.has(c)).map(c => [c, cond.get(c)]),
    flags: FLAGS.filter(([, , pass]) => list.some(o => o.p && pass(o))).map(([k, l]) => [k, l])
  };
}
// the chips under the order, one for each filter in use: [[label, the filters without it]]
export function activeChips(f) {
  if (!filterCount(f)) return [];
  const out = [], without = (k, v) => Object.assign({}, f, {[k]: f[k].filter(x => x !== v)});
  for (const v of f.lang || []) out.push([v, without("lang", v)]);
  for (const v of f.rar || []) out.push([v ? shortRarity(v) : "No rarity", without("rar", v)]);
  for (const v of f.set || []) out.push([v, without("set", v)]);
  for (const v of f.place || []) out.push([v || "No place", without("place", v)]);
  for (const v of f.ed || []) out.push([v, without("ed", v)]);
  for (const v of f.cond || []) out.push([condName(v), without("cond", v)]);
  if (f.min != null) out.push(["$" + f.min + " or more", Object.assign({}, f, {min: null})]);
  if (f.max != null) out.push(["Up to $" + f.max, Object.assign({}, f, {max: null})]);
  for (const k of f.flags || []) { const x = FLAGS.find(y => y[0] === k); if (x) out.push([x[1], without("flags", k)]); }
  return out;
}

// the sheet: every kind of filter, what your cards have of it, and how many cards that leaves
export function FilterSheet({list, value, onChange, onClose}) {
  const f = value || {};
  const facets = useMemo(() => facetsOf(list), [list]);
  const [setFind, setSetFind] = useState("");
  const left = useMemo(() => applyFilters(list, f), [list, f]);
  const leftCards = left.reduce((t, o) => t + o.item.qty, 0);
  const toggle = (k, v) => { const cur = f[k] || []; onChange(Object.assign({}, f, {[k]: cur.includes(v) ? cur.filter(x => x !== v) : cur.concat([v])})); };
  const on = (k, v) => (f[k] || []).includes(v);
  const chips = (k, items, label = x => x) => html`<div class="seg filter-chips" role="group">${items.map(([v, n]) => html`<button type="button" class="chip" key=${v} aria-pressed=${on(k, v)} onClick=${() => toggle(k, v)}>${label(v)}${n != null ? html`<span class="chip-n">${n}</span>` : null}</button>`)}</div>`;
  const money = v => { const t = String(v).trim(); if (!t) return null; const n = +t.replace(/[$,]/g, ""); return isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null; };
  const st = setFind.trim().toLowerCase(), sets = st ? facets.set.filter(([s]) => s.toLowerCase().includes(st)) : facets.set;
  const section = (title, body, show = true) => show ? html`<div class="field filter-field"><span>${title}</span>${body}</div>` : null;
  return html`<div class="scrim" onClick=${onClose}></div>
    <div class="sheet filter-sheet" role="dialog" aria-modal="true" aria-labelledby="filterTitle">
      <div class="grabber"></div>
      <div class="sheet-head"><h2 id="filterTitle">Filter your cards</h2><button class="icon-btn" type="button" onClick=${onClose} aria-label="Close"><${Icon} name="close"/></button></div>
      ${section("Language", chips("lang", facets.lang), facets.lang.length > 1 || on("lang", "Japanese") || on("lang", "Korean"))}
      ${section("Rarity", chips("rar", facets.rar, v => v || "No rarity"), facets.rar.length > 1)}
      ${section("Set", html`${facets.set.length > 8 ? html`<div class="search" style="margin:0 0 8px"><${Icon} name="search"/><input class="input" type="search" placeholder="Find a set" value=${setFind} onInput=${e => setSetFind(e.target.value)} aria-label="Find a set"/></div>` : null}
        <div class="rows filter-sets">${sets.slice(0, 40).map(([s, n, d]) => html`<button type="button" class="row" key=${s} aria-pressed=${on("set", s)} onClick=${() => toggle("set", s)}>
          <span class="filter-tick" aria-hidden="true">${on("set", s) ? "✓" : ""}</span><span><div class="row-title">${s}</div><div class="row-sub">${[d ? fmtDate(d) : "", plural(n, "card")].filter(Boolean).join(" · ")}</div></span></button>`)}</div>
        ${sets.length > 40 ? html`<p class="hint">${sets.length - 40} more: find them by name.</p>` : null}`, facets.set.length > 1)}
      ${section("Location", chips("place", facets.place, v => v || "No place"), facets.place.length > 1)}
      ${section("Edition", chips("ed", facets.ed), facets.ed.length > 1)}
      ${section("Condition", chips("cond", facets.cond, condName), facets.cond.length > 1)}
      <div class="field filter-field"><span>Value of each card</span><div class="filter-money">
        <input class="input" type="number" min="0" step="0.01" inputmode="decimal" placeholder="$ from" aria-label="Value from" value=${f.min ?? ""} onInput=${e => onChange(Object.assign({}, f, {min: money(e.target.value)}))}/>
        <span class="hint">to</span>
        <input class="input" type="number" min="0" step="0.01" inputmode="decimal" placeholder="$ up to" aria-label="Value up to" value=${f.max ?? ""} onInput=${e => onChange(Object.assign({}, f, {max: money(e.target.value)}))}/></div></div>
      ${section("Only", chips("flags", facets.flags.map(([k, l]) => [k, null]), k => FLAGS.find(x => x[0] === k)[1]), facets.flags.length)}
      <div class="btn-row filter-foot">
        <button class="btn btn-ink" type="button" onClick=${onClose}>${leftCards ? "Show " + plural(leftCards, "card") : "No cards match"}</button>
        ${filterCount(f) ? html`<button class="btn btn-quiet" type="button" onClick=${() => onChange({})}>Clear all</button>` : null}</div>
    </div>`;
}
