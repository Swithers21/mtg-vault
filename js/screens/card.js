// A card's page, as a graded slab: the label (name, number, rarity, condition), the card, its price and how it has moved,
// your copies of it, the tournament decks it's played in, and its other printings.
import {html, useState, useEffect, Icon, Sleeve, Spark, money, signed, plural, cleanName, versionOf, shortRarity, labelOf, foilOf, toast, uid, tcgplayerUrl, scryfallUrl, round2, fmtDate} from "../ui.js";
import {db, useDb, put, remove, setSetting} from "../store.js";
import {pcKeyNow, pcLookup, pcKnown, pcWhy, pcSearch, pcChoose, usePc, GRADE_LABELS} from "../pricecharting.js";
import {COMPANIES, companyName} from "../grading.js";
import {useProducts, priceOf, editionsOf, printings, condName, condFactor, copyValue, CONDITIONS, priceFrom} from "../data.js";
import {back, go} from "../nav.js";
import {AddSheet, PlacePicker, PrintCode, printCode} from "./add.js";
import {PhotoSheet} from "./photo.js";
import {ownPhoto, wrongPhoto} from "../photos.js";
import {OpenButton, OpeningsOf, OpenOrSell} from "./opening.js";
import {InDecks} from "./decks.js";

export function CardScreen({id, item}) {
  const db = useDb();
  const products = useProducts([id]);
  const p = products.get(id);
  const copies = db.items.filter(x => x.pid === id);
  const copy = copies.find(x => x.id === item) || copies[0] || null;
  const [ed, setEd] = useState(null);
  const [adding, setAdding] = useState(false);   // (false, "mine" or "shop")
  const [editing, setEditing] = useState(null);
  const [photo, setPhoto] = useState(false);
  const [others, setOthers] = useState([]);
  useEffect(() => { let live = true; setOthers([]); printings(id).then(l => live && setOthers(l.filter(x => x.id !== id))); return () => { live = false; }; }, [id]);
  const head = html`<header class="top"><button class="icon-btn back" type="button" onClick=${() => back("cards")} aria-label="Back"><${Icon} name="back"/></button>
    <h1>${p ? p.goesWith || p.setName : ""}</h1></header>`;
  if (!p) return head;
  // (TCGplayer's photo the wrong card's: not shown for this printing, here or anywhere, another printing's photo
  // instead; undone the same way)
  const wrong = wrongPhoto(id);
  const markWrong = () => {
    const was = db.settings.wrongPhotos || [];
    setSetting("wrongPhotos", wrong ? was.filter(x => x !== id) : was.concat([id]));
    if (!wrong) toast("TCGplayer's photo hidden for this card", () => setSetting("wrongPhotos", was));
  };
  const eds = editionsOf(p), showEd = ed || (copy && copy.ed) || eds[0];
  const pr = priceOf(p, showEd);
  const foil = (copy && /foil|etched/i.test(copy.ed || "")) || /foil|etched/i.test(showEd || "") ? "rainbow" : foilOf(p.rarity, p.name);
  const version = versionOf(p.name);
  const wanted = db.wants.find(w => w.pid === id);
  // (a near-mint copy that isn't graded or away being graded: one that could be sent)
  const raw = p.kind === "card" ? copies.find(c => !c.grade && !c.grading && c.cond === "NM" && (!copy || c.id === copy.id)) || copies.find(c => !c.grade && !c.grading && c.cond === "NM") : null;
  const change = (then) => pr && then != null && pr.m != null ? pr.m - then : null;
  // (what it was then, and how far it has come since)
  const fact = (label, then) => { const c = change(then); return html`<div class="fact"><b>${money(then)}</b><span>${label}</span>${c != null && Math.abs(c) >= 0.01 ? html`<span class=${"fact-change " + (c > 0 ? "gain" : "loss")}>${signed(c)} since</span>` : null}</div>`; };
  return html`${head}
    <div class="slab">
      <div class="slab-case">
        <div class=${"slab-label" + (foil ? " foil-" + foil : "")}>
          <div class="slab-name">${cleanName(p.name)}${p.ja ? html`<small class="slab-ja" lang="ja">${p.ja}</small>` : null}</div>
          <div class="slab-grade">${copy && copy.grade ? copy.grade.g : copy ? copy.cond : p.kind === "sealed" ? "Sealed" : "NM"}<small>${copy && copy.grade ? companyName(copy.grade.co) : copy ? condName(copy.cond) : "Market"}</small></div>
          <div class="slab-code">${[p.number || p.setCode, version, p.rarity || labelOf(p), p.lang === "Japanese" ? "Japanese" : "", showEd && showEd !== "Normal" ? showEd : ""].filter(Boolean).join(" · ")}</div>
        </div>
        <${Sleeve} p=${p} size="big" eager/>
      </div>
      <div>
        <p class="price-big">${money(pr && pr.m)}</p>
        <p class="hint" style="margin:6px 0 0">${pr ? priceFrom(p, pr) + (copy && copy.cond !== "NM" ? ". Your " + condName(copy.cond).toLowerCase() + " copy: about " + money(pr.m * condFactor(copy.cond)) : "") : p.lang && p.lang !== "English" ? "No price for this yet." : "TCGplayer has no price for this yet."}</p>
        ${eds.length > 1 ? html`<div class="seg" style="margin-top:14px">${eds.map(e => html`<button type="button" class="chip" aria-pressed=${showEd === e} onClick=${() => setEd(e)}>${e}</button>`)}</div>` : null}
        ${pr ? html`<div class="facts facts-4">
          <div class="fact"><b>${money(pr.low)}</b><span>Lowest listing</span></div>
          ${fact("Yesterday", pr.d1)}${fact("A week ago", pr.d7)}${fact("A month ago", pr.d30)}
        </div>
        <${Spark} cls="chart" points=${[pr.d30, pr.d7, pr.d1, pr.m]} label="Price over the last month"/>
        <div class="chart-ends hint"><span>A month ago</span><span>Today</span></div>` : null}
        <div class="btn-row">
          ${p.kind === "sealed" ? html`<${OpenButton} p=${p} copy=${copy}/>` : null}
          <button class=${"btn" + (p.kind === "sealed" && copy ? "" : " btn-ink")} type="button" onClick=${() => setAdding("mine")}><${Icon} name="plus"/>${copies.some(c => !c.stock) ? "Add another" : "Add to collection"}</button>
          <button class="btn" type="button" onClick=${() => setAdding("shop")}>Add to shop stock</button>
          ${wanted ? html`<a class="btn" href="#/hunt">On your want list${wanted.target != null ? " · " + money(wanted.target) : ""}</a>`
            : html`<button class="btn" type="button" onClick=${() => toast("Added to your want list", put("wants", {id: uid(), pid: id, target: null, note: "", added: new Date().toISOString()}))}>Want it</button>`}
          <button class="btn btn-quiet" type="button" onClick=${() => setPhoto(true)}><${Icon} name="camera"/>${ownPhoto(p.id) ? "Your photo" : "Add your photo"}</button>
          ${!p.noPhoto && p.kind !== "sealed" ? html`<button class="btn btn-quiet" type="button" aria-pressed=${wrong} onClick=${markWrong}>${wrong ? "Undo wrong photo" : "Wrong photo"}</button>` : null}
          ${p.id < 1e12 ? html`<a class="btn btn-quiet" href=${tcgplayerUrl(p)} target="_blank" rel="noopener"><${Icon} name="link"/>TCGplayer</a>`
            : html`<a class="btn btn-quiet" href=${"https://www.cardtrader.com/en/cards/search?q=" + encodeURIComponent(cleanName(p.name))} target="_blank" rel="noopener"><${Icon} name="link"/>CardTrader</a>`}
          ${p.kind !== "sealed" ? html`<a class="btn btn-quiet" href=${scryfallUrl(p)} target="_blank" rel="noopener"><${Icon} name="link"/>Scryfall</a>` : null}
          ${raw ? html`<button class="btn btn-quiet" type="button" onClick=${() => { setSetting("gradingPlan", [...new Set((db.settings.gradingPlan || []).concat(raw.id))]); go("insights/grading"); }}>Get it graded</button>` : null}
        </div>
        ${p.kind === "card" ? html`<${GradedPrices} p=${p} ed=${showEd}/>` : null}
        ${copies.length ? html`<div class="section-h"><h2>Your copies</h2><span class="hint">${plural(copies.reduce((t, c) => t + c.qty, 0), "card")}</span></div>
          <div class="rows">${copies.map(c => html`<button type="button" class="row" onClick=${() => setEditing(c)}>
            <span class="code">×${c.qty}</span>
            <span><div class="row-title">${c.grade ? c.grade.co + " " + c.grade.g + (c.ed ? ", " + c.ed : "") : (c.ed || "Any finish") + ", " + condName(c.cond)}</div>
              <div class="row-sub">${[c.print ? "Code on the card " + c.print : "", c.grading ? "At " + companyName(c.grading.co) + " since " + fmtDate(c.grading.sent) : c.stock ? "For sale in the shop" : c.place || "No place set", c.paid != null ? "paid " + money(c.paid) + " each" : "", c.grade && c.grade.cert ? "cert " + c.grade.cert : ""].filter(Boolean).join(" · ")}</div></span>
            <span class="row-end num">${money(copyValue(c, p) != null ? copyValue(c, p) * c.qty : null)}</span></button>`)}</div>` : null}
        ${p.kind === "card" ? html`<${InDecks} p=${p}/>` : null}
        ${p.kind === "sealed" ? html`<${OpenOrSell} p=${p}/><${OpeningsOf} p=${p}/>` : null}
      </div>
    </div>
    ${others.length ? html`<div class="section-h"><h2>Other printings</h2><span class="hint">${plural(others.length, "printing")}</span></div>
      <div class="cards" style="--cols:var(--add-cols,3)">${others.slice(0, 30).map(o => html`<a class="tile" key=${o.id} href=${"#/card/" + o.id}>
        <${Sleeve} p=${o} qty=${0}/>
        <div class="tile-meta"><div class="tile-name">${o.number || o.setCode}</div><div class="tile-sub">${[versionOf(o.name).split(" · ")[0] || shortRarity(o.rarity), o.lang === "Japanese" ? "JP" : ""].filter(Boolean).join(" · ")}</div><div class="tile-price">${money(priceOf(o)?.m)}</div></div></a>`)}</div>` : null}
    ${adding ? html`<${AddSheet} p=${p} forShop=${adding === "shop"} onClose=${() => setAdding(false)}/>` : null}
    ${editing ? html`<${EditSheet} p=${p} c=${editing} onClose=${() => setEditing(null)}/>` : null}
    ${photo ? html`<${PhotoSheet} p=${p} onClose=${() => setPhoto(false)}/>` : null}`;
}

// changing a copy: how many, condition, edition, place, price paid; into the shop or out of the collection
function EditSheet({p, c, onClose}) {
  const [qty, setQty] = useState(c.qty), [cond, setCond] = useState(c.cond), [ed, setEd] = useState(c.ed);
  const [place, setPlace] = useState(c.place || ""), [paid, setPaid] = useState(c.paid == null ? "" : String(c.paid)), [stock, setStock] = useState(!!c.stock);
  const [print, setPrint] = useState(c.print || "");
  const [gco, setGco] = useState(c.grade ? c.grade.co : ""), [gg, setGg] = useState(c.grade ? c.grade.g : "");
  const eds = editionsOf(p);
  const save = () => {
    const rec = Object.assign({}, c, {qty, cond, ed, place: place.trim(), paid: paid === "" ? null : round2(+paid), stock});
    if (printCode(print) && printCode(print) !== String(p.number || "").toUpperCase()) rec.print = printCode(print); else delete rec.print;
    if (gco && String(gg).trim()) rec.grade = Object.assign({}, c.grade || {}, {co: gco, g: String(gg).trim()}); else delete rec.grade;
    toast("Saved", put("items", rec));
    onClose();
  };
  const drop = () => { toast("Removed " + plural(c.qty, "copy", "copies") + " of " + cleanName(p.name), remove("items", c.id)); onClose(); };
  return html`<div class="scrim" onClick=${onClose}></div>
    <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="editTitle">
      <div class="grabber"></div>
      <div class="sheet-head"><h2 id="editTitle">Your copy</h2><button class="icon-btn" type="button" onClick=${onClose} aria-label="Close"><${Icon} name="close"/></button></div>
      ${eds.length > 1 ? html`<div class="field"><span>Finish</span><div class="seg">${eds.map(e => html`<button type="button" class="chip" aria-pressed=${ed === e} onClick=${() => setEd(e)}>${e}</button>`)}</div></div>` : null}
      <div class="field"><span>Condition</span><div class="seg">${CONDITIONS.map(([k, l]) => html`<button type="button" class="chip" aria-pressed=${cond === k} title=${l} onClick=${() => setCond(k)}>${k}</button>`)}</div></div>
      <div style="display:grid;grid-template-columns:auto minmax(0,1fr);gap:16px;align-items:end">
        <div class="field"><span>How many</span><div class="stepper"><button type="button" aria-label="One fewer" onClick=${() => setQty(Math.max(1, qty - 1))}>−</button><output>${qty}</output><button type="button" aria-label="One more" onClick=${() => setQty(qty + 1)}>+</button></div></div>
        <label class="field"><span>Paid each</span><input class="input" type="number" min="0" step="0.01" inputmode="decimal" placeholder="$" value=${paid} onInput=${e => setPaid(e.target.value)}/></label>
      </div>
      <${PlacePicker} value=${place} onChange=${setPlace} label="Where it's kept" placeholder="Like Commander binder"/>
      ${p.kind === "card" ? html`<div class="field"><span>Graded (a slab)</span><div style="display:grid;grid-template-columns:minmax(0,1fr) 110px;gap:10px">
        <select class="input" aria-label="Grading company" value=${gco} onChange=${e => setGco(e.target.value)}><option value="">Not graded</option>${COMPANIES.map(x => html`<option value=${x.id}>${x.name}</option>`)}<option value="Other">Another company</option></select>
        <input class="input" aria-label="Grade" placeholder="Grade" disabled=${!gco} value=${gg} onInput=${e => setGg(e.target.value)}/></div></div>` : null}
      <div class="field"><span>Whose</span><div class="seg"><button type="button" class="chip" aria-pressed=${!stock} onClick=${() => setStock(false)}>My collection</button><button type="button" class="chip" aria-pressed=${stock} onClick=${() => setStock(true)}>For sale in the shop</button></div></div>
      <div class="btn-row"><button class="btn btn-ink" type="button" onClick=${save}>Save</button><button class="btn btn-quiet" type="button" onClick=${drop}><${Icon} name="trash"/>Remove</button></div>
    </div>`;
}

// What graded copies sell for, from PriceCharting (eBay sales), for this printing and edition; and picking the match
// yourself when MTG Vault can't tell which of PriceCharting's listings it is
// what to look a card up by on PriceCharting: its name (front face) and collector number, "Sheoldred, the Apocalypse 107"
const pcQuery = p => (cleanName(p.name).split(" // ")[0] + " " + String(p.number || "").replace(/^[^-]*-0*/, "")).trim();
function GradedPrices({p, ed}) {
  const pc = usePc();
  const key = pcKeyNow();
  const [asking, setAsking] = useState(false);
  const [err, setErr] = useState("");
  const [picking, setPicking] = useState(false);
  useEffect(() => {
    if (!key) return;
    let live = true;
    setAsking(true); setErr("");
    pcLookup(p, ed).catch(e => live && setErr(e.badKey ? "PriceCharting didn't accept your key (Settings)." : "Couldn't reach PriceCharting just now.")).finally(() => live && setAsking(false));
    return () => { live = false; };
  }, [p.id, ed, key]);
  const k = pcKnown(p, ed), why = pcWhy(p, ed);
  const rows = k ? GRADE_LABELS.filter(([f]) => k[f] != null) : [];
  const q = encodeURIComponent(pcQuery(p));
  return html`<div class="section-h"><h2>Graded prices</h2><span class="hint">PriceCharting, eBay sales</span></div>
    ${!key ? html`<p class="hint" style="margin-top:0">Add your PriceCharting key in <a href="#/settings">Settings</a> to see what graded copies of this card sell for.</p>`
      : k && rows.length ? html`<div class="facts facts-4" style="margin-top:0">${rows.map(([f, l]) => html`<div class="fact"><b>${money(k[f])}</b><span>${l}</span></div>`)}</div>
        <p class="hint">${k.vol ? "About " + plural(Math.round(k.vol), "sale") + " a year. " : ""}<a href=${"https://www.pricecharting.com/search-products?type=prices&q=" + q} target="_blank" rel="noopener">On PriceCharting</a> · <button class="link" type="button" onClick=${() => setPicking(true)}>Not this card?</button></p>`
      : asking || pc.busy ? html`<p class="hint" style="margin-top:0">Asking PriceCharting…</p>`
      : err ? html`<p class="hint" style="margin-top:0">${err}</p>`
      : html`<p class="hint" style="margin-top:0">${why === "none" ? "You marked this card as not on PriceCharting." : why || "PriceCharting has no graded prices for it."} <button class="link" type="button" onClick=${() => setPicking(true)}>Pick the match yourself</button></p>`}
    ${picking ? html`<${PickPc} p=${p} ed=${ed} onClose=${() => setPicking(false)}/>` : null}`;
}
function PickPc({p, ed, onClose}) {
  const [q, setQ] = useState(pcQuery(p));
  const [res, setRes] = useState(null);
  const [err, setErr] = useState("");
  const look = () => { setRes(null); setErr(""); pcSearch(q).then(setRes, e => setErr(e.badKey ? "PriceCharting didn't accept your key (Settings)." : "Couldn't reach PriceCharting just now.")); };
  useEffect(look, []);
  const choose = it => pcChoose(p, ed, it).then(() => { toast(it === "none" ? "Marked as not on PriceCharting" : "Matched with PriceCharting"); onClose(); }, () => toast("Couldn't reach PriceCharting just now."));
  return html`<div class="scrim" onClick=${onClose}></div>
    <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="pcTitle">
      <div class="grabber"></div>
      <div class="sheet-head"><h2 id="pcTitle">Which is it on PriceCharting?</h2><button class="icon-btn" type="button" onClick=${onClose} aria-label="Close"><${Icon} name="close"/></button></div>
      <p class="hint" style="margin-top:0">${[p.number, p.setName, versionOf(p.name), ed].filter(Boolean).join(" · ")}</p>
      <form style="display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;margin-bottom:12px" onSubmit=${e => { e.preventDefault(); look(); }}>
        <input class="input" aria-label="Search PriceCharting" value=${q} onInput=${e => setQ(e.target.value)}/><button class="btn" type="submit">Search</button></form>
      ${err ? html`<p class="hint">${err}</p>` : !res ? html`<p class="hint">Asking PriceCharting…</p>` : !res.length ? html`<p class="hint">Nothing found. Try fewer words, like just the card's name.</p>`
        : html`<div class="rows">${res.slice(0, 20).map(it => html`<div class="row" key=${it.id} style="grid-template-columns:minmax(0,1fr) auto">
          <span><div class="row-title" style="white-space:normal">${it.name}</div><div class="row-sub">${it.set.replace(/^magic\s*/i, "")}${it["10"] != null ? " · PSA 10 " + money(it["10"]) : ""}</div></span>
          <button class="btn btn-quiet" style="min-height:36px;padding:0 12px" type="button" onClick=${() => choose(it)}>This is it</button></div>`)}</div>`}
      <div class="btn-row"><button class="btn btn-quiet" type="button" onClick=${() => choose("none")}>It isn't on PriceCharting</button></div>
    </div>`;
}
