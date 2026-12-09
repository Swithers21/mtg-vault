// MTG Vault: the frame. Six tabs (your cards, master sets, decks, the market, the hunt, the shop) and the screens they open, by the
// address after # (so the phone's back gesture works): #/cards, #/card/123, #/add, #/sets, #/set/abc, #/hunt, #/shop.
// The Magic: The Gathering version of the new Card Vault: the same app, Magic's cards.
import {html, render, useState, useEffect, useRef, Icon, Toasts, plural} from "./ui.js";
import {load, db, useDb, setSetting} from "./store.js";
import {useDataInfo} from "./data.js";
import {back} from "./nav.js";
import {startSync, signIn, turnOff, syncNow, useSync, autoSignIn, setAutoSignIn, turnedDown} from "./sync.js";
import {startPhotos} from "./photos.js";
import {CardsScreen} from "./screens/cards.js";
import {AddScreen} from "./screens/add.js";
import {CardScreen} from "./screens/card.js";
import {SetsScreen, SetScreen, NewSetScreen, useNewSets} from "./screens/sets.js";
import {HuntScreen, useDeals} from "./screens/hunt.js";
import {ShopScreen} from "./screens/shop.js";
import {MarketScreen, SetMarketScreen} from "./screens/market.js";
import {InsightsScreen} from "./screens/insights.js";
import {ScansScreen} from "./screens/scans.js";
import {OpeningScreen} from "./screens/opening.js";
import {SparesScreen} from "./screens/spares.js";
import {DecksScreen, DeckScreen, MyDeckScreen} from "./screens/decks.js";
import {PrintScreen} from "./screens/placeholders.js";
import {ShowScreen} from "./screens/show.js";
import {WrappedScreen, wrappedYears} from "./screens/wrapped.js";
import {pcKeyNow, setPcKey, pcSearch} from "./pricecharting.js";
import {COMPANIES} from "./grading.js";

const TABS = [["cards", "Cards"], ["sets", "Sets"], ["decks", "Decks"], ["market", "Market"], ["hunt", "Hunt"], ["shop", "Shop"]];
const parse = () => {
  const [path, query] = location.hash.replace(/^#\/?/, "").split("?");
  const [page, a, b] = (path || "cards").split("/").map(decodeURIComponent);
  return {page, a, b, q: new URLSearchParams(query || "")};
};
// which tab a screen belongs to
const TAB_OF = {cards: "cards", card: "cards", add: "cards", settings: "cards", scans: "cards", insights: "cards", open: "cards", spares: "shop", sets: "sets", set: "sets", "new-set": "sets", hunt: "hunt", shop: "shop", market: "market", decks: "decks", deck: "decks", print: "sets", show: "shop", wrapped: "cards"};

function useRoute() {
  const [r, setR] = useState(parse);
  useEffect(() => {
    const f = () => { setR(parse()); try { sessionStorage.setItem("mtgv.nav", "1"); } catch (e) { /* (off) */ } };
    addEventListener("hashchange", f);
    return () => removeEventListener("hashchange", f);
  }, []);
  // (a new screen starts at its top; going back returns to where you were, which the browser does itself)
  // (and back from a deck to the list of decks: where you were in it)
  const prev = useRef(r.page);
  useEffect(() => {
    const from = prev.current;
    prev.current = r.page;
    if (r.page !== "cards" && r.page !== "sets" && !(r.page === "decks" && from === "deck")) window.scrollTo(0, 0);
  }, [r.page, r.a]);
  return r;
}

function Screen({r}) {
  switch (r.page) {
    case "card": return html`<${CardScreen} id=${+r.a} item=${r.q.get("copy")}/>`;
    case "add": return html`<${AddScreen} q=${r.q}/>`;
    case "sets": return html`<${SetsScreen}/>`;
    case "set": return html`<${SetScreen} id=${r.a}/>`;
    case "new-set": return html`<${NewSetScreen} kind=${r.a}/>`;
    case "hunt": return html`<${HuntScreen} view=${r.a}/>`;
    case "shop": return html`<${ShopScreen} view=${r.a}/>`;
    case "market": return r.a ? html`<${SetMarketScreen} id=${r.a}/>` : html`<${MarketScreen}/>`;
    case "settings": return html`<${SettingsScreen}/>`;
    case "scans": return html`<${ScansScreen}/>`;
    case "insights": return html`<${InsightsScreen} view=${r.a}/>`;
    case "open": return html`<${OpeningScreen} id=${r.a}/>`;
    case "spares": return html`<${SparesScreen}/>`;
    case "decks": return html`<${DecksScreen} view=${r.a}/>`;
    case "deck": return String(r.a || "").startsWith("mine:") ? html`<${MyDeckScreen} key=${r.a} id=${String(r.a).slice(5)}/>` : html`<${DeckScreen} key="t" id=${r.a}/>`;
    case "print": return html`<${PrintScreen} id=${r.a}/>`;
    case "show": return html`<${ShowScreen}/>`;
    case "wrapped": return html`<${WrappedScreen} year=${r.a}/>`;
    default: return html`<${CardsScreen}/>`;
  }
}

function App() {
  const r = useRoute();
  const store = useDb();
  const tab = TAB_OF[r.page] || "cards";
  const deals = useDeals();   // (wants at your price: counted on the Hunt tab)
  const fresh = useNewSets();  // (sets TCGplayer has added since you looked: counted on the Sets tab)
  if (!store.loaded) return html`<div class="boot"></div>`;
  return html`<div class="shell">
    <main class="screen" id="main"><${Screen} r=${r}/></main>
    <nav class="tabbar" aria-label="Sections">
      ${TABS.map(([k, label]) => html`<a class="tab" href=${"#/" + k} aria-current=${tab === k ? "page" : null}><${Icon} name=${k}/>${label}${k === "hunt" && deals.length
        ? html`<span class="tab-badge" aria-label=${plural(deals.length, "want") + " at your price"}>${deals.length}</span>` : null}${k === "sets" && fresh.length
        ? html`<span class="tab-badge" aria-label=${plural(fresh.length, "new set")}>${fresh.length}</span>` : null}</a>`)}
    </nav>
    <${Toasts}/>
  </div>`;
}

// ---------- Settings ----------
const THEMES = [["auto", "Match my phone"], ["light", "Light"], ["dark", "Dark"]];
const TEXT = [["smaller", "Smaller"], ["normal", "Normal"], ["larger", "Larger"], ["largest", "Largest"]];
function readLook() { try { return JSON.parse(localStorage.getItem("mtgv.look") || "{}"); } catch (e) { return {}; } }
function setLook(k, v) {
  const look = Object.assign(readLook(), {[k]: v});
  try { localStorage.setItem("mtgv.look", JSON.stringify(look)); } catch (e) { /* (storage off) */ }
  const d = document.documentElement;
  if (look.theme === "light" || look.theme === "dark") d.dataset.theme = look.theme; else delete d.dataset.theme;
  if (look.text && look.text !== "normal") d.dataset.text = look.text; else delete d.dataset.text;
}
export function SettingsScreen() {
  const [look, setL] = useState(readLook);
  const data = useDataInfo();
  const store = useDb();
  const pick = (k, v) => { setLook(k, v); setL(readLook()); };
  const fees = store.settings.fees || {pct: 13.25, flat: 0.3};
  return html`
    <header class="top"><button class="icon-btn back" type="button" onClick=${() => back("cards")} aria-label="Back"><${Icon} name="back"/></button><h1>Settings</h1></header>
    <section class="section-h"><h2>Colours</h2></section>
    <div class="seg" role="group" aria-label="Colours">${THEMES.map(([k, l]) => html`<button type="button" class="chip" aria-pressed=${(look.theme || "auto") === k} onClick=${() => pick("theme", k)}>${l}</button>`)}</div>
    <section class="section-h"><h2>Text size</h2></section>
    <div class="seg" role="group" aria-label="Text size">${TEXT.map(([k, l]) => html`<button type="button" class="chip" aria-pressed=${(look.text || "normal") === k} onClick=${() => pick("text", k)}>${l}</button>`)}</div>
    <p class="hint">Colours and text size are kept on this device only.</p>
    <section class="section-h"><h2>MTG Vault Wrapped</h2></section>
    <div class="btn-row">${wrappedYears(store.items).map(y => html`<a class="btn" href=${"#/wrapped/" + y}>Your ${y} in cards</a>`)}</div>
    <${SyncSection}/>
    <${PcSection}/>
    <${GradingSection}/>
    <section class="section-h"><h2>Selling fees</h2><span class="hint">for the shop's profit</span></section>
    <div class="facts" style="grid-template-columns:1fr 1fr">
      <label class="fact"><span>Percent of each sale</span><input class="input" type="number" min="0" max="50" step="0.01" inputmode="decimal" value=${fees.pct}
        onChange=${e => setSetting("fees", Object.assign({}, fees, {pct: +e.target.value || 0}))}/></label>
      <label class="fact"><span>Plus, per order ($)</span><input class="input" type="number" min="0" step="0.01" inputmode="decimal" value=${fees.flat}
        onChange=${e => setSetting("fees", Object.assign({}, fees, {flat: +e.target.value || 0}))}/></label>
    </div>
    <section class="section-h"><h2>Card data</h2></section>
    <p class="hint">${data.ready ? "TCGplayer prices from " + new Date(data.generated).toLocaleString("en-US", {dateStyle: "medium", timeStyle: "short"}) + ", " + data.printings.toLocaleString() + " printings in " + data.sets.toLocaleString() + " sets" + (data.japanese ? ", " + data.japanese.toLocaleString() + " of them Japanese (pictures from Scryfall, prices from CardTrader)" : "") + ". New prices arrive every evening."
      : data.error ? "The card data couldn't load: " + data.error + ". It loads again when you reopen MTG Vault online." : "Loading the card data…"}</p>`;
}

// sync between your devices: what it's doing, and the buttons
function SyncSection() {
  const st = useSync();
  const when = st.last ? new Date(st.last).toLocaleString("en-US", {dateStyle: "medium", timeStyle: "short"}) : "";
  const auto = autoSignIn(), down = auto && turnedDown();
  const words = {
    off: "Keep your cards, master sets, wants, sales and your own card photos the same on the Duo and the PC, through your Google Drive. MTG Vault can only see the files it makes there.",
    syncing: "Syncing…",
    on: "On. Last synced " + when + ". Changes go across a few seconds after you make them, and come in when you open MTG Vault." + (auto ? " Google's sign-in lasts an hour; MTG Vault renews it by itself." : ""),
    paused: down ? "Paused: Google wants you to sign in again yourself this time. Nothing is lost meanwhile; it catches up."
      : auto ? "Paused: Google's sign-in ran out (it lasts an hour). MTG Vault signs back in by itself when you open it, come back to it, or leave it a minute; or sign in again now. Nothing is lost meanwhile."
      : "Paused: Google's sign-in lasts an hour, so sign in again to carry on. Nothing is lost meanwhile; it catches up.",
    trouble: "Couldn't sync just now (" + (st.error || "no connection") + "). It tries again by itself."
  }[st.state];
  return html`<section class="section-h"><h2>Sync between your devices</h2></section>
    <p class="hint" style="margin-top:0" role="status">${words}</p>
    <div class="btn-row" style="margin-top:8px">
      ${st.state === "off" ? html`<button class="btn btn-ink" type="button" onClick=${() => signIn()}>Turn on sync with Google Drive</button>`
        : st.state === "paused" ? html`<button class="btn btn-ink" type="button" onClick=${() => signIn()}>Sign in again</button>`
        : html`<button class="btn" type="button" disabled=${st.state === "syncing"} onClick=${() => syncNow()}>Sync now</button>`}
      ${st.state !== "off" ? html`<button class="btn btn-quiet" type="button" onClick=${turnOff}>Turn off sync</button>` : null}
    </div>
    ${st.state !== "off" ? html`<label class="check" style="margin-top:12px"><input type="checkbox" checked=${auto} onChange=${e => setAutoSignIn(e.target.checked)}/>
      <span>Sign back in to Google by itself<br/><small class="hint">When the hour-long sign-in runs out: a quick trip to Google and back, with nothing to tap</small></span></label>` : null}`;
}

// your PriceCharting key: kept on this device only
function PcSection() {
  const [key, setKey] = useState(pcKeyNow());
  const [show, setShow] = useState(false);
  const [check, setCheck] = useState("");
  const saved = pcKeyNow();
  const test = async () => {
    setPcKey(key); setCheck("Checking…");
    try { const l = await pcSearch("Sheoldred, the Apocalypse"); setCheck("PriceCharting accepted the key" + (l.length ? "." : ", but found nothing for a test card.")); }
    catch (e) { setCheck(e.badKey ? "PriceCharting didn't accept that key. Check it on your PriceCharting account page." : e.noKey ? "Type your key first." : "Couldn't reach PriceCharting just now. Try again."); }
  };
  return html`<section class="section-h"><h2>Graded prices (PriceCharting)</h2></section>
    <p class="hint" style="margin-top:0">With your PriceCharting API key, MTG Vault shows what graded copies of your cards sell for (PSA 10, 9, BGS, CGC and SGC 10s, from eBay sales) and uses them for what's worth grading. The key is kept on this device only. If you've typed it into Card Vault on this device, MTG Vault uses that one; otherwise type it on each of your devices.</p>
    <div style="display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;align-items:center">
      <input class="input" type=${show ? "text" : "password"} autocomplete="off" spellcheck="false" placeholder="Your PriceCharting API key" aria-label="PriceCharting API key" value=${key} onInput=${e => setKey(e.target.value)}/>
      <button class="btn btn-quiet" type="button" onClick=${() => setShow(!show)}>${show ? "Hide" : "Show"}</button></div>
    <div class="btn-row" style="margin-top:10px"><button class="btn btn-ink" type="button" disabled=${!key.trim()} onClick=${test}>${saved && saved === key.trim() ? "Check the key" : "Save and check"}</button>
      ${saved ? html`<button class="btn btn-quiet" type="button" onClick=${() => { setPcKey(""); setKey(""); setCheck("Key removed from this device."); }}>Remove the key</button>` : null}</div>
    ${check ? html`<p class="hint" role="status">${check}</p>` : null}`;
}
// grading: the company you usually use, shipping, and how much a grade must gain to be worth it
function GradingSection() {
  const store = useDb();
  const co = store.settings.gradeCo || "PSA";
  return html`<section class="section-h"><h2>Grading</h2></section>
    <div class="field"><span>The company you usually use (for Worth grading)</span><div class="seg">${COMPANIES.map(c => html`<button type="button" class="chip" aria-pressed=${co === c.id} onClick=${() => setSetting("gradeCo", c.id)}>${c.id}</button>`)}</div></div>
    <div class="facts" style="grid-template-columns:1fr 1fr">
      <label class="fact"><span>Shipping and insurance, each order ($)</span><input class="input" type="number" min="0" step="1" inputmode="decimal" value=${store.settings.gradeShip == null ? 20 : store.settings.gradeShip}
        onChange=${e => setSetting("gradeShip", Math.max(0, +e.target.value || 0))}/></label>
      <label class="fact"><span>Worth it when it gains at least ($)</span><input class="input" type="number" min="0" step="1" inputmode="decimal" value=${store.settings.gradeMin == null ? 25 : store.settings.gradeMin}
        onChange=${e => setSetting("gradeMin", Math.max(0, +e.target.value || 0))}/></label></div>`;
}

// ---------- start ----------
load().then(startPhotos).then(startSync);
// (for checking the app: its storage and data, from the browser's console or a test)
import * as store from "./store.js";
import * as data from "./data.js";
import * as sync from "./sync.js";
import * as photos from "./photos.js";
window.cvn = {store, data, sync, photos};
render(html`<${App}/>`, document.getElementById("app"));
if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
