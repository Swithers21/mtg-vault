// Grading companies: who they are, their service levels (fee per card, the highest declared value each takes, the wait
// in business days), and which level a card would go at. Their price lists are built in as of the day they were last
// checked by hand; Card Vault's nightly job reads each company's own page (grading_fees.py) and /card-vault/grading-fees.json (the same site)
// puts today's fees, pauses and new levels on top.
import {round2} from "./ui.js";

export const COMPANIES = [
  {id: "PSA", name: "PSA", start: "https://www.psacard.com/startsubmission", prices: "https://www.psacard.com/services/tradingcardgrading"},
  {id: "BGS", name: "Beckett (BGS)", start: "https://beckett.jotform.com/form/beckett-card-grading-submission", prices: "https://www.beckett.com/grading"},
  {id: "CGC", name: "CGC Cards", start: "https://www.cgcgrading.com/submit/services/", prices: "https://www.cgcgrading.com/submit/services/"},
  {id: "SGC", name: "SGC", start: "https://gosgc.com/card-grading", prices: "https://gosgc.com/card-grading/services-pricing"},
  {id: "TAG", name: "TAG", start: "https://my.taggrading.com/", prices: "https://taggrading.com/pages/pricing"},
  {id: "PCG", name: "PCG (Premier Card Grading)", start: "https://premiercardgrading.com/pages/pricing-services", prices: "https://premiercardgrading.com/pages/pricing-services"}
];
export const companyName = id => (COMPANIES.find(c => c.id === id) || {name: id}).name;
// Per level: fee in US$ per card (null when not posted), max = highest declared value, days = business days,
// paused = not taking cards when checked, min = fewest cards in an order, pct = plus this % of the declared value,
// per10k = plus this for each $10,000 over $100,000, usual = the one most people use.
const BUILT_IN = {
  PSA: {checked: "2026-10-08", note: "The Value levels need a Collectors Club membership; while they're paused, their last posted prices are kept here.",
    levels: [
      {name: "Value Bulk", fee: 24.99, max: 500, days: "", paused: true, min: 20, note: "Collectors Club members only"},
      {name: "Value", fee: 32.99, max: 500, days: "", paused: true},
      {name: "Value Plus", fee: 49.99, max: 500, days: "45", paused: true},
      {name: "Value Max", fee: 64.99, max: 1000, days: "35", paused: true},
      {name: "Standard", fee: 59.99, max: 1000, days: "90–100", usual: true},
      {name: "Priority", fee: 79.99, max: 1500, days: "70–80"},
      {name: "Express", fee: 199, max: 2500, days: "20–30"},
      {name: "Super Express", fee: 349, max: 5000, days: "10–15"},
      {name: "Premier", fee: 599, max: 10000, days: "7–10"}]},
  BGS: {checked: "2026-10-08", note: "Subgrades are included; a card that grades a 10 costs $3 more. Return insurance is $1.50 per $100 of declared value.",
    levels: [
      {name: "Base", fee: 17.95, max: null, days: "75", paused: true},
      {name: "Standard", fee: 34.95, max: null, days: "45", paused: true},
      {name: "Express", fee: 79.95, max: null, days: "15", usual: true},
      {name: "Priority", fee: 124.95, max: null, days: "5", paused: true}]},
  CGC: {checked: "2026-10-08", note: "No membership needed; CGC's paid memberships take 10 to 20% off.",
    levels: [
      {name: "Bulk Economy", fee: 17, max: 500, days: "150", min: 25},
      {name: "Economy", fee: 20, max: 500, days: "90", usual: true},
      {name: "Standard", fee: 55, max: 3000, days: "10"},
      {name: "Express", fee: 100, max: 10000, days: "5"},
      {name: "WalkThrough", fee: 300, max: 100000, days: "2"},
      {name: "Unlimited Value", fee: 300, max: null, days: "2", pct: 1}]},
  SGC: {checked: "2026-10-08", note: "No membership or minimum. The fee depends on the card's declared value.",
    levels: [
      {name: "Standard (to $1,500)", fee: 50, max: 1500, days: "40+", usual: true},
      {name: "Standard (to $3,500)", fee: 85, max: 3500, days: "40+"},
      {name: "Expedited (to $3,500)", fee: 150, max: 3500, days: "2–3"},
      {name: "Expedited (to $7,500)", fee: 250, max: 7500, days: "2–3"},
      {name: "Expedited (to $20,000)", fee: 500, max: 20000, days: "2–3"},
      {name: "Expedited (to $50,000)", fee: 1000, max: 50000, days: "2–3"},
      {name: "Expedited (to $100,000)", fee: 2000, max: 100000, days: "2–3"},
      {name: "Expedited (over $100,000)", fee: 3750, max: null, days: "2–3", per10k: 375}]},
  TAG: {checked: "2026-10-08", note: "TAG doesn't show a level's price while it's at capacity.",
    levels: [
      {name: "Basic", fee: null, max: 300, days: "75+", paused: true},
      {name: "Standard", fee: null, max: 500, days: "45", paused: true},
      {name: "Express", fee: null, max: 1500, days: "25", paused: true},
      {name: "Priority", fee: 149, max: 2500, days: "5", usual: true},
      {name: "Walkthrough", fee: 299, max: 5000, days: "2–3"}]},
  PCG: {checked: "2026-10-21", note: "Premier Card Grading: the same prices for trading and sports cards; Standard includes subgrades and a metal label.",
    levels: [
      {name: "Bulk 50+", fee: 14.95, max: 250, days: "40–60", min: 50},
      {name: "Standard", fee: 19.95, max: null, days: "20–30", usual: true},
      {name: "Express", fee: 49.95, max: 10000, days: "7–10"}]}
};

// today's lists: the built-in ones with the nightly read on top (once it's here)
let live = null, tables = null;
const subs = new Set();
export const onFees = f => { subs.add(f); return () => subs.delete(f); };
export const feesReady = fetch(new URL("/card-vault/grading-fees.json", import.meta.url), {cache: "no-cache"})
  .then(r => r.ok ? r.json() : null).catch(() => null)
  .then(j => { live = j && j.companies ? j : null; tables = null; subs.forEach(f => f()); return !!live; });
const levelKey = name => String(name || "").toLowerCase().replace(/[^a-z0-9$]+/g, " ").trim();
export function feeTable(co) {
  if (!tables) tables = {};
  if (tables[co]) return tables[co];
  const base = BUILT_IN[co];
  if (!base) return null;
  const t = {checked: base.checked, note: base.note, levels: base.levels.map(l => Object.assign({}, l)), auto: false};
  const lc = live && live.companies[co];
  const lastOk = lc && typeof lc.lastOk === "string" ? lc.lastOk.slice(0, 10) : "";
  if (lc && Array.isArray(lc.levels) && lc.levels.length && lastOk >= base.checked) {
    const byKey = new Map(t.levels.map(l => [levelKey(l.name), l])), seen = new Set();
    for (const f of lc.levels) {
      if (!f || !f.name) continue;
      const k = levelKey(f.name), fee = typeof f.fee === "number" ? f.fee : null, max = typeof f.max === "number" ? f.max : null;
      seen.add(k);
      let l = byKey.get(k);
      if (!l) { l = {name: String(f.name).slice(0, 60), fee: null, max: null, days: ""}; t.levels.push(l); byKey.set(k, l); }
      if (fee != null) l.fee = fee;            // (a paused level keeps its last price)
      if (max != null) l.max = max;
      if (f.days) l.days = String(f.days).slice(0, 20);
      l.paused = !!f.paused;
      if (f.min) l.min = +f.min;
      if (f.pct) l.pct = +f.pct;
    }
    if (lc.complete) for (const l of t.levels) if (!seen.has(levelKey(l.name))) l.paused = true;   // (a list of only what's open)
    t.auto = true;
    t.checked = lastOk;
  }
  return (tables[co] = t);
}
// What a level costs for a card declared at this value
export function levelFee(l, value) {
  if (!l || l.fee == null) return null;
  let fee = l.fee;
  const v = +value || 0;
  if (l.pct) fee += v * l.pct / 100;
  if (l.per10k && v > 100000) fee += Math.ceil((v - 100000) / 10000) * l.per10k;
  return round2(fee);
}
// The level a card goes at: the cheapest open level that takes its declared value (and the order's size), or the
// level you chose for that company in Settings when it takes it
export function levelFor(co, value, cards, chosen) {
  const t = feeTable(co);
  if (!t) return null;
  const fits = l => !l.paused && l.fee != null && (l.max == null || value <= l.max) && (!l.min || (cards || 1) >= l.min);
  const pick = chosen && t.levels.find(l => l.name === chosen);
  if (pick && fits(pick)) return pick;
  return t.levels.filter(fits).sort((a, b) => levelFee(a, value) - levelFee(b, value))[0] || null;
}
// "90–100" business days -> about how many calendar days, at the far end
export const waitDays = days => { const n = (String(days || "").match(/\d+/g) || []).map(Number); return n.length ? Math.ceil(Math.max(...n) * 7 / 5) : null; };
