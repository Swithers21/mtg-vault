#!/usr/bin/env python3
"""MTG Vault's Japanese cards: every Japanese printing Scryfall knows, with its picture, and its price in dollars.

  ja.json         the Japanese printings, set by set ("Duskmourn: House of Horror (Japanese)"): each one's number
                  ("DSK-107", the same as the English card's), English and Japanese names, rarity and picture (Scryfall's
                  scan). Printings TCGplayer sells itself (War of the Spark's Japanese alternate-art planeswalkers, say)
                  stay TCGplayer's and are listed under "tcg", to be shown as Japanese.
  ja-prices.json  their prices by edition (Normal, Foil): from CardTrader's Japanese listings in near mint, the middle
                  of the three cheapest (and the cheapest), made dollars at today's rate; with the price 1, 7 and 30
                  days ago, from the snapshots kept in the cache.
  version.json    gets "ja" and "jaPrices" fingerprints.

The card list comes from Scryfall's search (lang:ja), at most once a week (it changes only when a set comes out); the
prices every night, when a CardTrader token is given (the CARDTRADER_TOKEN environment variable). Without one, the
Japanese cards are there, with no prices.

Run after build_data.py, into the same folder:
  python build_ja.py catalog_dir cache_dir [--refresh]
"""
import gzip
import hashlib
import json
import os
import re
import statistics
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import date, datetime, timedelta, timezone

FORMAT = 1
UA = "MTGVault/1.0 (personal Magic: The Gathering collection tracker; github.com/Swithers21/mtg-vault)"
SCRYFALL = "https://api.scryfall.com"
CARDTRADER = "https://api.cardtrader.com/api/v2"
CARDS_MAX_AGE_DAYS = 7
ID_BASE = 10 ** 13           # a Japanese printing's id: this plus 40 bits of its Scryfall id (never a TCGplayer id)
SET_BASE = 10 ** 10          # a Japanese set's id: this plus 32 bits of its code's fingerprint
RARITY = {"common": "Common", "uncommon": "Uncommon", "rare": "Rare", "mythic": "Mythic", "special": "Special", "bonus": "Special"}
NM = ("Near Mint", "Mint")


def get(url, headers=None, tries=4):
    last = None
    for attempt in range(tries):
        req = urllib.request.Request(url, headers=dict({"User-Agent": UA, "Accept": "application/json", "Accept-Encoding": "gzip"}, **(headers or {})))
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                body = r.read()
                if (r.headers.get("Content-Encoding") or "").lower() == "gzip":
                    body = gzip.decompress(body)
                return json.loads(body.decode("utf-8"))
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None
            if e.code in (401, 403):
                raise
            last = "HTTP %d" % e.code
            time.sleep(5 if e.code == 429 else 2 * (attempt + 1))
        except (urllib.error.URLError, TimeoutError, ConnectionError, OSError, ValueError) as e:
            last = str(e)
            time.sleep(2 * (attempt + 1))
    raise RuntimeError("Couldn't read %s (%s)" % (url, last))


def load(path, default):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def save(path, data):
    with open(path + ".tmp", "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(path + ".tmp", path)


# ---------- Scryfall's Japanese printings ----------
def scryfall_cards(cache, refresh=False):
    """[[scryfall id, set code, collector number, English name, Japanese name, rarity, finishes, picture?, tcgplayer id,
    released]]: from the cache when it's less than a week old."""
    path = os.path.join(cache, "scryfall-ja.json")
    kept = load(path, None)
    if kept and not refresh and time.time() - kept.get("at", 0) < CARDS_MAX_AGE_DAYS * 86400:
        return kept["cards"], kept["sets"]
    sets = {}
    for s in (get(SCRYFALL + "/sets") or {}).get("data") or []:
        sets[s["code"]] = [s.get("name") or s["code"], s.get("released_at") or "", s.get("set_type") or "", s.get("parent_set_code") or "", 1 if s.get("digital") else 0]
    q = urllib.parse.urlencode({"q": "lang:ja game:paper", "unique": "prints", "include_extras": "true", "include_variations": "true", "order": "set"})
    url, cards, pages = SCRYFALL + "/cards/search?" + q, [], 0
    while url:
        page = get(url)
        if not page:
            break
        for c in page.get("data") or []:
            faces = c.get("card_faces") or []
            pic = c.get("image_status") in ("highres_scan", "lowres") and bool(c.get("image_uris") or (faces and faces[0].get("image_uris")))
            jname = c.get("printed_name") or " // ".join(f.get("printed_name") or "" for f in faces if f.get("printed_name")) or ""
            cards.append([c["id"], c.get("set") or "", c.get("collector_number") or "", c.get("name") or "", jname,
                          c.get("rarity") or "", "".join("f" if x == "foil" else "n" if x == "nonfoil" else "e" if x == "etched" else "" for x in c.get("finishes") or []),
                          1 if pic else 0, c.get("tcgplayer_id") or 0, c.get("released_at") or ""])
        pages += 1
        url = page.get("next_page") if page.get("has_more") else None
        time.sleep(0.12)   # (Scryfall asks for 50-100 ms between requests)
    if not cards:
        if kept:
            return kept["cards"], kept["sets"]
        raise RuntimeError("Scryfall gave no Japanese cards")
    save(path, {"at": time.time(), "cards": cards, "sets": sets})
    print("Scryfall: %d Japanese printings (%d pages)" % (len(cards), pages))
    return cards, sets


def stable_id(scryfall_id, taken):
    n = ID_BASE + int(scryfall_id.replace("-", "")[:10], 16)
    while n in taken:
        n += 1
    taken.add(n)
    return n


def set_id(code):
    return SET_BASE + int(hashlib.sha1(code.encode("utf-8")).hexdigest()[:8], 16)


def build_catalog(cards, sets, tcg_ids):
    """The Japanese sets and printings, in ja.json's layout, and {(set code, number): printing id} for the prices."""
    # (a token set goes with its parent: Duskmourn's Japanese tokens in Duskmourn's Japanese set)
    home = {}
    for code, s in sets.items():
        home[code] = s[3] if s[2] in ("token", "memorabilia") and s[3] else code
    rows, tcg = [], []
    for c in cards:
        sid, code, number, name, jname, rar, fin, pic, tcgid, released = c
        if tcgid and tcgid in tcg_ids:
            tcg.append(tcgid)
            continue
        info = sets.get(code)
        if info and info[4]:
            continue   # (a digital set)
        rows.append(c)
    groups = {}
    for c in rows:
        h = home.get(c[1], c[1])
        groups.setdefault(h, []).append(c)
    out_sets, names, name_at, rars, rar_at = [], [], {}, [], {}
    ja_names, ja_at = [], {}
    col = {k: [] for k in ("id", "set", "name", "num", "rar", "ja", "pic", "fin")}
    taken, by_num = set(), {}
    order = sorted(groups, key=lambda h: (sets.get(h, ["", ""])[1] or "0000"), reverse=True)
    for h in order:
        info = sets.get(h) or [h.upper(), "", "", "", 0]
        si = len(out_sets)
        list_ = sorted(groups[h], key=lambda c: (c[1] != h, natural(c[2])))
        out_sets.append([set_id(h), info[0] + " (Japanese)", h.upper(), info[1], len(list_), 0, "ja", ""])
        for sid, code, number, name, jname, rar, fin, pic, tcgid, released in list_:
            token = (sets.get(code) or ["", "", ""])[2] == "token"
            num = code.upper() + "-" + number if number else ""
            word = "Token" if token else RARITY.get(rar, rar.title())
            if word not in rar_at:
                rar_at[word] = len(rars)
                rars.append(word)
            if name not in name_at:
                name_at[name] = len(names)
                names.append(name)
            ji = -1
            if jname:
                if jname not in ja_at:
                    ja_at[jname] = len(ja_names)
                    ja_names.append(jname)
                ji = ja_at[jname]
            pid = stable_id(sid, taken)
            col["id"].append(pid)
            col["set"].append(si)
            col["name"].append(name_at[name])
            col["num"].append(num)
            col["rar"].append(rar_at[word])
            col["ja"].append(ji)
            col["pic"].append(("f:" + sid) if pic else "")
            col["fin"].append(fin)
            by_num[(code.lower(), number.lower())] = (pid, fin)
    catalog = {"format": FORMAT, "sets": out_sets, "names": names, "rarities": rars, "ja": ja_names, "cards": col, "tcg": sorted(set(tcg))}
    return catalog, by_num


def natural(n):
    m = re.match(r"^(\D*)(\d+)(.*)$", str(n))
    return (m.group(1), int(m.group(2)), m.group(3)) if m else (str(n), 0, "")


# ---------- CardTrader's Japanese prices ----------
def usd_rates():
    """Dollars for one of each currency CardTrader prices in (the European Central Bank's rates, via Frankfurter)."""
    try:
        r = get("https://api.frankfurter.app/latest?from=USD")
        rates = {k: 1.0 / v for k, v in (r.get("rates") or {}).items() if v}
        rates["USD"] = 1.0
        return rates
    except Exception as e:   # (a fixed rate rather than no prices)
        print("Exchange rates couldn't be read (%s): using fixed ones" % e)
        return {"USD": 1.0, "EUR": 1.08, "GBP": 1.27, "JPY": 0.0067}


def cardtrader_prices(token, codes, rates, pause=1.05):
    """{(set code, collector number, foil?): [middle of the three cheapest, cheapest]} in dollars, near mint Japanese."""
    auth = {"Authorization": "Bearer " + token}
    exps = get(CARDTRADER + "/expansions", auth) or []
    out, asked = {}, 0
    for e in exps:
        if e.get("game_id") != 1:
            continue
        code = str(e.get("code") or "").lower()
        if code not in codes:
            continue
        asked += 1
        try:
            by_bp = get(CARDTRADER + "/marketplace/products?" + urllib.parse.urlencode({"expansion_id": e["id"], "language": "jp"}), auth) or {}
        except Exception as x:
            print("CardTrader: %s skipped (%s)" % (code, x))
            by_bp = {}
        time.sleep(pause)
        listings = {}
        for bp, prods in (by_bp.items() if isinstance(by_bp, dict) else []):
            for p in prods or []:
                ph = p.get("properties_hash") or {}
                if str(ph.get("mtg_language") or "").lower() not in ("jp", "ja") or ph.get("condition") not in NM:
                    continue
                if ph.get("altered") or ph.get("signed"):
                    continue
                num = str(ph.get("collector_number") or "").lower()
                pr = p.get("price") or {}
                cents, cur = pr.get("cents"), (pr.get("currency") or p.get("price_currency") or "EUR")
                if cents is None:
                    cents = p.get("price_cents")
                if not num or cents is None or cur not in rates:
                    continue
                listings.setdefault((code, num, bool(ph.get("mtg_foil"))), []).append(cents / 100.0 * rates[cur])
        for k, prices in listings.items():
            prices.sort()
            out[k] = [round(statistics.median(prices[:3]), 2), round(prices[0], 2)]
    print("CardTrader: %d sets asked, %d Japanese printings priced" % (asked, len(out)))
    return out


def snapshots(cache, day, today_prices):
    """Keep today's prices; give back the ones from 1, 7 and 30 days ago: {"d1": {"pid:ed": price}, ...}."""
    hist = os.path.join(cache, "ja-history")
    os.makedirs(hist, exist_ok=True)
    with gzip.open(os.path.join(hist, day.isoformat() + ".json.gz"), "wt", encoding="utf-8") as f:
        json.dump(today_prices, f, separators=(",", ":"))
    days = []
    for n in os.listdir(hist):
        try:
            d = date.fromisoformat(n[:10])
        except ValueError:
            continue
        if (day - d).days > 40:
            os.remove(os.path.join(hist, n))
        elif d < day:
            days.append(d)
    days.sort()

    def closest(target, lo, hi):
        w = [d for d in days if lo <= d <= hi]
        return min(w, key=lambda d: abs((d - target).days)) if w else None

    picks = {"d1": days[-1] if days else None, "d7": closest(day - timedelta(7), day - timedelta(10), day - timedelta(5)),
             "d30": closest(day - timedelta(30), day - timedelta(37), day - timedelta(24))}
    out = {}
    for k, d in picks.items():
        try:
            with gzip.open(os.path.join(hist, d.isoformat() + ".json.gz"), "rt", encoding="utf-8") as f:
                out[k] = json.load(f)
        except (OSError, ValueError, AttributeError):
            out[k] = {}
    return out, {k: d.isoformat() if d else None for k, d in picks.items()}


def write(out_dir, name, obj):
    text = json.dumps(obj, ensure_ascii=False, separators=(",", ":"))
    with open(os.path.join(out_dir, name) + ".tmp", "w", encoding="utf-8") as f:
        f.write(text)
    os.replace(os.path.join(out_dir, name) + ".tmp", os.path.join(out_dir, name))
    return hashlib.sha1(text.encode("utf-8")).hexdigest()[:12], len(text)


def main(argv):
    args = [a for a in argv[1:] if not a.startswith("--")]
    if len(args) != 2:
        print(__doc__)
        return 2
    out_dir, cache = args
    os.makedirs(cache, exist_ok=True)
    vpath = os.path.join(out_dir, "version.json")
    version = load(vpath, None)
    tcat = load(os.path.join(out_dir, "catalog.json"), None)
    if not version or not tcat:
        print("No card data in %s to go with (build_data.py first): the Japanese cards wait." % out_dir)
        return 1
    cards, sets = scryfall_cards(cache, "--refresh" in argv)
    catalog, by_num = build_catalog(cards, sets, set(tcat["cards"]["id"]))
    eds = ["Normal", "Foil"]
    today_prices, ids, ps = {}, [], []
    token = os.environ.get("CARDTRADER_TOKEN", "").strip()
    if token:
        try:
            ct = cardtrader_prices(token, {k[0] for k in by_num}, usd_rates())
        except urllib.error.HTTPError as e:
            print("CardTrader refused the token (HTTP %d): no Japanese prices tonight" % e.code)
            ct = {}
        for (code, num), (pid, fin) in by_num.items():
            for ei, foil in ((0, False), (1, True)):
                v = ct.get((code, num, foil))
                if v:
                    today_prices["%d:%d" % (pid, ei)] = v
    day = datetime.now(timezone.utc).date()
    before, picked = snapshots(cache, day, {k: v[0] for k, v in today_prices.items()})
    per = {}
    for k, (m, low) in today_prices.items():
        pid, ei = map(int, k.split(":"))
        per.setdefault(pid, []).extend([ei, m, low, before["d1"].get(k), before["d7"].get(k), before["d30"].get(k)])
    for pid in sorted(per):
        ids.append(pid)
        ps.append(per[pid])
    prices = {"format": FORMAT, "generated": datetime.now(timezone.utc).isoformat(), "source": "CardTrader" if token else "",
              "history": picked, "editions": eds, "prices": {"id": ids, "p": ps}}
    s1, n1 = write(out_dir, "ja.json", catalog)
    s2, n2 = write(out_dir, "ja-prices.json", prices)
    version["ja"], version["jaPrices"] = s1, s2
    save(vpath, version)
    print("MTG Vault Japanese cards: %d printings in %d sets (%d KB), %d priced (%d KB); %d sold by TCGplayer itself"
          % (len(catalog["cards"]["id"]), len(catalog["sets"]), n1 // 1024, len(ids), n2 // 1024, len(catalog["tcg"])))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
