// Checklists of your own built from rules, so they keep themselves up to date. Kept on the checklist as
//   rules  {numbers, words, rarities}: every printing with one of these card numbers (ranges work: "DSK-1-20"), or
//          whose name has these words (TCGplayer's whole name: "Borderless", "Serial Numbered" find those versions);
//          only in these rarities, if any are picked (just rarities: every printing in them).
import {html, useState, useEffect, Icon, Sleeve, cleanName, plural, toast} from "../ui.js";
import {put} from "../store.js";
import {ruleCards, rarityCounts} from "../data.js";

export const TEMPLATES = [
  {name: "Serialized cards", rules: {words: "Serial Numbered"}},
  {name: "Japanese alt-art cards", rules: {words: "JP Alternate Art"}},
  {name: "Every Mythic", rules: {rarities: ["Mythic"]}},
  {name: "Sol Ring in every printing", rules: {words: "Sol Ring"}},
  {name: "Dragons", rules: {words: "Dragon"}},
];
export const hasRules = r => !!r && (!!String(r.numbers || "").trim() || !!String(r.words || "").trim() || (r.rarities || []).length > 0);
// the rarities offered first (the rest behind "More rarities")
const MAIN_RARITIES = ["Common", "Uncommon", "Rare", "Mythic", "Special", "Land", "Promo", "Token"];
const and = parts => parts.length > 1 ? parts.slice(0, -1).join(", ") + " and " + parts[parts.length - 1] : parts[0] || "";
// the rules in words: "The card numbers you listed and names with “Dragon”, in Mythic."
export function rulesSummary(r) {
  if (!hasRules(r)) return "";
  const what = [String(r.numbers || "").trim() ? "the card numbers you listed" : "", String(r.words || "").trim() ? "names with “" + r.words.trim() + "”" : ""].filter(Boolean);
  const rar = r.rarities || [];
  const s = what.length ? and(what) + (rar.length ? ", in " + and(rar) : ", in every rarity") : "every " + and(rar);
  return s.charAt(0).toUpperCase() + s.slice(1) + ".";
}

export function RulesEditor({rules, onChange}) {
  const [all, setAll] = useState([]);
  const [more, setMore] = useState(false);
  useEffect(() => { rarityCounts().then(x => setAll(x.map(([name]) => name))); }, []);
  const r = rules || {}, picked = r.rarities || [];
  const shown = more ? all : all.filter(x => MAIN_RARITIES.includes(x) || picked.includes(x));
  const set = (k, v) => onChange(Object.assign({}, r, {[k]: v}));
  const toggle = x => set("rarities", picked.includes(x) ? picked.filter(y => y !== x) : picked.concat(x));
  return html`<div class="rules">
    <label class="field"><span>Card numbers</span>
      <textarea class="input" rows="3" placeholder="DSK-1-20, BLB-280" value=${r.numbers || ""} onInput=${e => set("numbers", e.target.value)} aria-label="Card numbers"></textarea></label>
    <p class="hint">Every printing with each number, English and Japanese. For a run of them: DSK-1-20.</p>
    <label class="field"><span>Names with</span>
      <input class="input" placeholder="Dragon, or Borderless" value=${r.words || ""} onInput=${e => set("words", e.target.value)} aria-label="Names with"/></label>
    <p class="hint">Every printing whose name has these words, including new ones as they come out. TCGplayer's versions count too: Borderless, Showcase, Serial Numbered, Surge Foil.</p>
    <div class="field"><span>Only these rarities</span>
      <div class="seg" role="group" aria-label="Only these rarities">${shown.map(x => html`<button type="button" class="chip" key=${x} aria-pressed=${picked.includes(x)} onClick=${() => toggle(x)}>${x}</button>`)}
        ${all.length > shown.length || more ? html`<button type="button" class="chip chip-more" onClick=${() => setMore(!more)}>${more ? "Fewer rarities" : "More rarities"}</button>` : null}</div></div>
    <p class="hint">${picked.length ? "Only " + and(picked) + "." : "None picked: every rarity."}</p>
  </div>`;
}

// what the rules find: how many, and the first few
export function RulesPreview({rules}) {
  const [got, setGot] = useState(null);
  const key = JSON.stringify(rules || {});
  useEffect(() => {
    if (!hasRules(rules)) { setGot(null); return; }
    let live = true;
    const t = setTimeout(() => ruleCards(rules).then(r => live && setGot(r)), 200);
    return () => { live = false; clearTimeout(t); };
  }, [key]);
  if (!hasRules(rules)) return null;
  if (!got) return html`<p class="hint rules-found">Finding the cards…</p>`;
  return html`<div class="rules-found">
    <p><b>${got.total ? plural(got.total, "printing") : "Nothing matches yet"}</b>${got.total ? " of " + plural(got.cards, "card") : ""}${got.total > got.items.length ? ". The first " + got.items.length.toLocaleString() + " are shown." : ""}</p>
    ${got.items.length ? html`<div class="rules-peek">${got.items.slice(0, 12).map(p => html`<div class="rules-peek-card" key=${p.id} title=${cleanName(p.name) + " (" + (p.number || p.setCode) + ")"}><${Sleeve} p=${p}/></div>`)}</div>` : null}
  </div>`;
}

// changing an existing checklist's rules
export function RulesSheet({list, onClose}) {
  const [rules, setRules] = useState(list.rules || {});
  const save = () => {
    const o = Object.assign({}, list);
    if (hasRules(rules)) o.rules = rules; else delete o.rules;
    toast("Checklist updated", put("lists", o));
    onClose();
  };
  return html`<div class="scrim" onClick=${onClose}></div>
    <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="rulesTitle">
      <div class="grabber"></div>
      <div class="sheet-head"><h2 id="rulesTitle">What's in it</h2><button class="icon-btn" type="button" onClick=${onClose} aria-label="Close"><${Icon} name="close"/></button></div>
      <${RulesEditor} rules=${rules} onChange=${setRules}/>
      <${RulesPreview} rules=${rules}/>
      <p class="hint">Cards you added one at a time with + stay in too.</p>
      <div class="btn-row"><button class="btn btn-ink" type="button" onClick=${save}>Save</button><button class="btn btn-quiet" type="button" onClick=${onClose}>Cancel</button></div>
    </div>`;
}
