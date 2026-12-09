// The market: every set, newest first, with its booster box and pack prices and its biggest chase card; and a set's
// page: its sealed products (pack, display, case: a case is 6 displays, worked out from the display when TCGplayer has no case of
// it), then its ten dearest cards, in order.
import {html, useState, useEffect, useMemo, Icon, Sleeve, money, moneyBig, signed, plural, cleanName, shortRarity, fmtDate, tcgplayerUrl, imgUrl, useWidth, useRef} from "../ui.js";
import {useDb} from "../store.js";
import {market, setMarket, products, useProducts, topPriceOf, useDataInfo} from "../data.js";
import {back} from "../nav.js";
import {SetPullsNote} from "./opening.js";
import {useNewSets} from "./sets.js";

const BOXES_PER_CASE = 6;    // (a Magic booster display case: 6 displays)
const WHAT = {pack: "Booster pack", sleeved: "Sleeved booster pack", box: "Booster display", case: "Case", other: ""};
// "Duskmourn: House of Horror - Play Booster Display" -> "Play Booster Display"
export function productWords(p, setName) {
  let name = String(p.name || "");
  const tag = (/\[([^\]]+)\]\s*$/.exec(name) || [])[1] || "";
  name = name.replace(/\s*\[[^\]]+\]\s*$/, "");
  const dash = name.lastIndexOf(" - ");
  const k = dash > 0 ? [name.slice(dash + 3)] : /(collector booster.*|play booster.*|draft booster.*|set booster.*|sleeved booster pack|booster pack|booster box|box case|case|display|bundle|commander deck|deck|collection|prerelease.*)$/i.exec(name);
  let short = k ? k[0] : name.replace(new RegExp("^" + String(setName || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\s*", "i"), "");
  short = short.replace(/\s*-\s*North American English/i, "").replace(/^\w/, c => c.toUpperCase());
  return {short: short || name, tag: tag.replace(/ Edition$/, " Ed.").replace("1st Ed.", "1st Edition")};
}

export function MarketScreen() {
  const info = useDataInfo();
  const [all, setAll] = useState([]);
  const [find, setFind] = useState("");
  const [only, setOnly] = useState("boosters");
  useEffect(() => { market().then(setAll); }, [info.ready]);
  const t = find.trim().toLowerCase();
  const shown = all.filter(s => (only === "all" || s.box) && (!t || s.name.toLowerCase().includes(t) || String(s.code).toLowerCase().startsWith(t))).slice(0, t ? 120 : 60);
  const tops = useProducts(shown.map(s => s.top && s.top.id).filter(Boolean));
  const fresh = new Set(useNewSets().map(s => s.id));
  return html`<header class="top"><h1>Market</h1></header>
    <div class="search" style="margin:4px 0 12px"><${Icon} name="search"/><input class="input" type="search" placeholder="Set name or code, like DSK" value=${find} onInput=${e => setFind(e.target.value)} aria-label="Find a set"/></div>
    <div class="seg" role="group" aria-label="Which sets" style="margin:0 0 16px">
      <button type="button" class="chip" aria-pressed=${only === "boosters"} onClick=${() => setOnly("boosters")}>Booster sets</button>
      <button type="button" class="chip" aria-pressed=${only === "all"} onClick=${() => setOnly("all")}>Every set</button></div>
    ${!all.length ? html`<p class="hint">${info.error ? "The market couldn't load: " + info.error + "." : "Loading the market…"}</p>` : null}
    <div class="rows">${shown.map(s => { const tp = s.top && tops.get(s.top.id); return html`<a class="row market-row" key=${s.id} href=${"#/market/" + s.id}>
      <span class="code">${s.code || "—"}</span>
      <span><div class="row-title">${s.name}${fresh.has(s.id) ? html` <span class="new-tag">New</span>` : null}</div>
        <div class="row-sub">${[s.date ? fmtDate(s.date) : "", s.box && s.box.m != null ? "Box " + money(s.box.m) : "", s.pack && s.pack.m != null ? "Pack " + money(s.pack.m) : ""].filter(Boolean).join(" · ")}</div></span>
      <span class="market-top">${tp ? html`<${Sleeve} p=${tp}/>` : null}<span class="num">${s.top ? money(s.top.m) : ""}</span></span></a>`; })}</div>
    ${all.length && !shown.length ? html`<p class="hint">No set matches “${find}”.</p>` : null}`;
}

export function SetMarketScreen({id}) {
  const db = useDb();
  const info = useDataInfo();
  const [set, setSet] = useState(null);
  const [got, setGot] = useState(null);
  useEffect(() => {
    let live = true;
    setGot(null);   // (another set: nothing of the last one's shows meanwhile)
    market().then(all => {
      const s = all.find(x => String(x.id) === String(id));
      if (!live) return;
      setSet(s || false);
      if (s) setMarket(s.i).then(r => live && setGot(Object.assign({for: s.id}, r)));
    });
    return () => { live = false; };
  }, [id, info.ready]);
  const owned = useMemo(() => new Set(db.items.filter(x => !x.stock).map(x => x.pid)), [db.items]);
  const head = html`<header class="top"><button class="icon-btn back" type="button" onClick=${() => back("market")} aria-label="Back"><${Icon} name="back"/></button>
    <h1>${set ? set.name : "Market"}</h1></header>`;
  if (set === false) return html`${head}<p class="hint">That set isn't in TCGplayer's list.</p>`;
  if (!set || !got || String(got.for) !== String(id)) return html`${head}<p class="hint">Loading…</p>`;
  const box = got.sealed.find(p => p.sealedKind === "box");
  const hasCase = got.sealed.some(p => p.sealedKind === "case");
  const boxPr = box ? topPriceOf(box) : null;
  const topTotal = got.chase.reduce((t, p) => t + (topPriceOf(p)?.m || 0), 0);
  return html`${head}
    <p class="hint" style="margin:-4px 0 18px">${[set.code, set.date ? "Released " + fmtDate(set.date) : ""].filter(Boolean).join(" · ")}</p>
    ${got.sealed.length || boxPr ? html`<section class="section-h" style="margin-top:0"><h2>Sealed</h2></section>
      <div class="packs">
        ${got.sealed.map(p => html`<${SealedTile} key=${p.id} p=${p} setName=${set.name}/>`)}
        ${boxPr && !hasCase ? html`<div class="pack pack-estimate">
          <div class="pack-pic pack-case" aria-hidden="true">${Array.from({length: 4}, (_, k) => html`<img src=${imgUrl(box)} alt="" loading="lazy" style=${"--k:" + k}/>`)}</div>
          <div class="pack-name">Case</div><div class="pack-tag">${BOXES_PER_CASE} booster displays</div>
          <div class="pack-price num">${money(boxPr.m * BOXES_PER_CASE)}</div>
          <div class="hint">TCGplayer doesn't list a case of this set: ${BOXES_PER_CASE} displays at ${money(boxPr.m)}.</div></div>` : null}
      </div>
      <${SetPullsNote} set=${set.i} pack=${got.sealed.find(p => p.sealedKind === "pack")}/>` : null}
    <section class="section-h"><h2>Top ${got.chase.length} chase cards</h2><span class="hint">${got.chase.length ? moneyBig(topTotal) + " together" : ""}</span></section>
    ${got.chase.length ? html`<p class="hint" style="margin:-6px 0 10px">Each card's market price, and how far it moved this week.</p>` : null}
    <ol class="chase">${got.chase.map((p, n) => { const pr = topPriceOf(p), c = pr && pr.d7 != null ? pr.m - pr.d7 : null; return html`<li key=${p.id}>
      <a class="chase-row" href=${"#/card/" + p.id}>
        <span class="chase-n num">${n + 1}</span>
        <span class="chase-pic"><${Sleeve} p=${p}/></span>
        <span class="chase-text"><span class="row-title">${cleanName(p.name)}</span>
          <span class="row-sub">${p.number} · ${shortRarity(p.rarity)}${owned.has(p.id) ? html` · <b class="have">You have it</b>` : null}</span></span>
        <span class="row-end"><span class="num chase-price">${money(pr && pr.m)}</span>${c != null && Math.abs(c) >= 0.01 ? html`<span class=${"fact-change " + (c > 0 ? "gain" : "loss")} title="This week">${signed(c)}</span>` : null}</span>
      </a></li>`; })}</ol>
    ${!got.chase.length ? html`<p class="hint">TCGplayer has no card prices for this set yet.</p>` : null}`;
}

function SealedTile({p, setName}) {
  const pr = topPriceOf(p), w = productWords(p, setName), c = pr && pr.d7 != null ? pr.m - pr.d7 : null;
  const [bad, setBad] = useState(false);
  return html`<a class="pack" href=${"#/card/" + p.id}>
    <div class="pack-pic">${bad ? html`<span class="stand-in">${w.short}</span>` : html`<img src=${imgUrl(p)} alt="" loading="lazy" decoding="async" onError=${() => setBad(true)}/>`}</div>
    <div class="pack-name">${w.short}</div>${w.tag ? html`<div class="pack-tag">${w.tag}</div>` : html`<div class="pack-tag"> </div>`}
    <div class="pack-price num">${money(pr && pr.m)}</div>
    <div class="hint">${pr ? [pr.low != null ? "from " + money(pr.low) : "", c != null && Math.abs(c) >= 0.01 ? signed(c) + " this week" : ""].filter(Boolean).join(" · ") : "No price yet"}</div></a>`;
}
