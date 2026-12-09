#!/usr/bin/env python3
"""MTG Vault: TCGplayer's Magic: The Gathering catalog and today's prices, from TCGCSV.

TCGCSV (https://tcgcsv.com) is a free mirror of TCGplayer's official API that refreshes once a day. This follows its
usage guidelines (https://tcgcsv.com/docs): it checks last-updated.txt first, identifies itself with its own
User-Agent, pauses between requests, stays far below 10,000 requests a day, and keeps each set's product list,
downloading it again only when TCGplayer changes that set.

Each run keeps a small snapshot of the day's market prices (cache/history/), so the app can show how a price moved
since the last update, over 7 days and over 30 days.

Writes tcgplayer-data.json:
  groups    [[groupId, name, abbreviation, publishedOn (yyyy-mm-dd)], ...]
  products  [[productId, group index, name, number, rarity index, prices, (sealed 1 or 0, no photo 1)], ...]
            prices: [subtype index, market, low, market 1, 7 and 30 days ago, ...]
  rarities  ["Mythic", "Rare", ...]   (TCGplayer's letters, written out)
  subtypes  ["Normal", "Foil", ...]
  types     {productId: its type line, for the few that say what a product is (a token, an emblem, an art card)}

Usage: python tools/update_tcgcsv.py [--force] [out_dir]   (out_dir: where tcgplayer-data.json and cache/ go; default .)
Only Python's standard library is used.
"""
import gzip
import json
import os
import sys
import time
import urllib.error
import urllib.request
from datetime import date, datetime, timedelta, timezone

DATA_FORMAT = 1
PRODUCT_LIST_VERSION = 2     # cached set lists; 2 keeps each card's type line
BASE_URL = os.environ.get("MTGV_TCGCSV_BASE", "https://tcgcsv.com").rstrip("/")
CATEGORY_ID = 1              # TCGplayer's category for Magic: The Gathering
USER_AGENT = "MTGVault/1.0 (personal Magic: The Gathering collection tracker; github.com/Swithers21/mtg-vault)"
PAUSE_SECONDS = float(os.environ.get("MTGV_PAUSE", "0.12"))
PRODUCT_CACHE_MAX_AGE_DAYS = 30
HISTORY_KEEP_ALL_DAYS = 45       # every daily snapshot this recent (enough for "30 days ago")...
HISTORY_KEEP_MONTHLY_DAYS = 400  # ...then one a month back this far
# TCGplayer writes a Magic card's rarity as a letter
RARITY_WORDS = {"C": "Common", "U": "Uncommon", "R": "Rare", "M": "Mythic", "S": "Special", "L": "Land", "P": "Promo", "T": "Token"}

request_count = 0


class Throttled(Exception):
    """TCGCSV asked us to slow down (or blocked us for a while)."""


class Missing(Exception):
    """The file doesn't exist on TCGCSV (it answers 403/404 for missing files)."""


def say(msg=""):
    print(msg, flush=True)


def fetch(path, retries=3):
    global request_count
    url = BASE_URL + path
    last = None
    for attempt in range(1, retries + 1):
        req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept-Encoding": "gzip"})
        request_count += 1
        try:
            with urllib.request.urlopen(req, timeout=90) as r:
                body = r.read()
                if (r.headers.get("Content-Encoding") or "").lower() == "gzip":
                    body = gzip.decompress(body)
                return body
        except urllib.error.HTTPError as e:
            if e.code == 429:
                raise Throttled()
            if e.code in (403, 404):
                raise Missing(url)
            last = "HTTP %s" % e.code
        except (urllib.error.URLError, TimeoutError, ConnectionError, OSError) as e:
            last = getattr(e, "reason", None) or e
        time.sleep(2 * attempt)
    raise RuntimeError("Couldn't download %s (%s)" % (url, last))


def fetch_json(path):
    return json.loads(fetch(path).decode("utf-8"))


def load_json(path, default):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def save_json(path, data):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, separators=(",", ":"), ensure_ascii=False)
    os.replace(tmp, path)


def iso_timestamp(raw):
    """TCGCSV writes '2026-09-24T20:05:50+0000'; browsers want '+00:00'."""
    raw = (raw or "").strip()
    for fmt in ("%Y-%m-%dT%H:%M:%S%z", "%Y-%m-%dT%H:%M:%S.%f%z"):
        try:
            return datetime.strptime(raw, fmt).astimezone(timezone.utc).isoformat()
        except ValueError:
            pass
    return raw


def money(v):
    try:
        return None if v is None else round(float(v), 2)
    except (TypeError, ValueError):
        return None


def compact_products(results):
    """Each product as [id, name, number, rarity letter, type line, sealed 1/0, no photo 1/0].
    A single card has a rarity (Magic singles always do); a booster box, bundle, deck or the like has neither a rarity
    nor a number."""
    out = []
    for p in results or []:
        ext = {}
        for item in p.get("extendedData") or []:
            ext[item.get("name")] = (item.get("value") or "").strip()
        name = (p.get("name") or "").strip()
        if not name:
            continue
        number, rarity = ext.get("Number", ""), ext.get("Rarity", "")
        sealed = 0 if (rarity or number) else 1
        kind = ext.get("SubType", "") if not sealed else ""
        out.append([int(p["productId"]), name, number, rarity, kind, sealed, 1 if p.get("imageCount") == 0 else 0])
    return out


# ---------- price history ----------
def snapshot_path(hist, day):
    return os.path.join(hist, "%s.json.gz" % day.isoformat())


def saved_days(hist):
    out = []
    for name in os.listdir(hist) if os.path.isdir(hist) else []:
        if name.endswith(".json.gz"):
            try:
                out.append(date.fromisoformat(name[:10]))
            except ValueError:
                pass
    return sorted(out)


def write_snapshot(hist, day, by_subtype):
    os.makedirs(hist, exist_ok=True)
    path = snapshot_path(hist, day)
    with gzip.open(path + ".tmp", "wt", encoding="utf-8") as f:
        json.dump({"date": day.isoformat(), "prices": by_subtype}, f, separators=(",", ":"))
    os.replace(path + ".tmp", path)


def read_snapshot(hist, day):
    try:
        with gzip.open(snapshot_path(hist, day), "rt", encoding="utf-8") as f:
            return (json.load(f) or {}).get("prices") or {}
    except (OSError, ValueError, EOFError):
        return {}


def reference_days(today, days):
    past = [d for d in days if d < today]

    def closest(target, earliest, latest):
        window = [d for d in past if earliest <= d <= latest]
        return min(window, key=lambda d: (abs((d - target).days), d)) if window else None

    return {"d1": past[-1] if past else None,
            "d7": closest(today - timedelta(days=7), today - timedelta(days=10), today - timedelta(days=5)),
            "d30": closest(today - timedelta(days=30), today - timedelta(days=37), today - timedelta(days=24))}


def prune(hist, today):
    months = set()
    for day in saved_days(hist):
        age = (today - day).days
        keep = age <= HISTORY_KEEP_ALL_DAYS
        if not keep and age <= HISTORY_KEEP_MONTHLY_DAYS:
            keep = (day.year, day.month) not in months
            months.add((day.year, day.month))
        if not keep:
            try:
                os.remove(snapshot_path(hist, day))
            except OSError:
                pass


def main(argv):
    force = "--force" in argv
    rest = [a for a in argv[1:] if not a.startswith("--")]
    out_dir = rest[0] if rest else "."
    cache = os.path.join(out_dir, "cache")
    hist = os.path.join(cache, "history")
    out_file = os.path.join(out_dir, "tcgplayer-data.json")
    os.makedirs(cache, exist_ok=True)
    state_file = os.path.join(cache, "state.json")
    state = load_json(state_file, {})
    pstate = state.get("products", {})
    started = time.time()

    try:
        last_updated = fetch("/last-updated.txt").decode("utf-8").strip()
    except Missing:
        last_updated = ""
    if (not force and last_updated and last_updated == state.get("lastUpdated") and state.get("format") == DATA_FORMAT
            and os.path.exists(out_file)):
        say("Already up to date (TCGCSV's data from %s)." % last_updated)
        return 0

    groups = fetch_json("/tcgplayer/%d/groups" % CATEGORY_ID).get("results") or []
    if not groups:
        raise RuntimeError("TCGCSV returned no Magic sets")
    say("%d Magic sets on TCGplayer" % len(groups))
    now_ts = time.time()
    set_rows, rows, today = [], [], {}
    sealed_ids, nophoto_ids, types = set(), set(), {}
    rar_at, rarities = {}, []
    missing_run = 0
    for pos, g in enumerate(groups, 1):
        gid = int(g["groupId"])
        cpath = os.path.join(cache, "products-%d.json" % gid)
        cached = pstate.get(str(gid)) or {}
        fresh = (not force and cached.get("modifiedOn") == g.get("modifiedOn") and cached.get("v") == PRODUCT_LIST_VERSION
                 and now_ts - cached.get("fetchedAt", 0) < PRODUCT_CACHE_MAX_AGE_DAYS * 86400 and os.path.exists(cpath))
        items = load_json(cpath, None) if fresh else None
        if items is None:
            try:
                items = compact_products(fetch_json("/tcgplayer/%d/%d/products" % (CATEGORY_ID, gid)).get("results"))
                missing_run = 0
            except Missing:
                items = None
                missing_run += 1
            time.sleep(PAUSE_SECONDS)
            if missing_run >= 5:
                raise Throttled()
            if items is None:
                continue
            save_json(cpath, items)
            pstate[str(gid)] = {"modifiedOn": g.get("modifiedOn"), "fetchedAt": now_ts, "v": PRODUCT_LIST_VERSION}
            if pos % 50 == 0:
                state["products"] = pstate
                save_json(state_file, state)
        if not items:
            continue
        try:
            prices = fetch_json("/tcgplayer/%d/%d/prices" % (CATEGORY_ID, gid)).get("results") or []
            missing_run = 0
        except Missing:
            prices = []
            missing_run += 1
            if missing_run >= 5:
                raise Throttled()
        time.sleep(PAUSE_SECONDS)
        for p in prices:
            st = (p.get("subTypeName") or "").strip() or "Normal"
            # (market price: what copies sell for. highPrice is left out on purpose: sellers park listings at silly prices)
            today.setdefault(int(p["productId"]), []).append((st, money(p.get("marketPrice")), money(p.get("lowPrice"))))
        gi = len(set_rows)
        set_rows.append([gid, (g.get("name") or "").strip(), (g.get("abbreviation") or "").strip(), (g.get("publishedOn") or "")[:10]])
        for pid, name, number, rar, kind, sealed, nophoto in items:
            word = RARITY_WORDS.get(rar.upper(), rar) if rar else ""
            if word not in rar_at:
                rar_at[word] = len(rarities)
                rarities.append(word)
            if sealed:
                sealed_ids.add(pid)
            if nophoto:
                nophoto_ids.add(pid)
            # (the type line, kept only when it says what kind of thing a printing is)
            if kind and any(w in kind for w in ("Token", "Emblem", "Card", "Dungeon", "Plane", "Scheme", "Vanguard", "Conspiracy", "Attraction", "Sticker")):
                types[str(pid)] = kind
            rows.append([pid, gi, name, number, rar_at[word]])
        if pos % 100 == 0:
            say("  %d of %d sets read" % (pos, len(groups)))
    if not rows:
        raise RuntimeError("No products were downloaded; the old data was left alone")

    generated = iso_timestamp(last_updated) or datetime.now(timezone.utc).isoformat()
    try:
        day = datetime.fromisoformat(generated).date()
    except ValueError:
        day = datetime.now(timezone.utc).date()
    ids = {r[0] for r in rows}
    snap = {}
    for pid, entries in today.items():
        if pid in ids:
            for st, m, _low in entries:
                if m is not None:
                    snap.setdefault(st, {})[str(pid)] = m
    write_snapshot(hist, day, snap)
    prune(hist, day)
    refs_days = reference_days(day, saved_days(hist))
    refs = {k: read_snapshot(hist, d) if d else {} for k, d in refs_days.items()}
    subtypes, st_at = [], {}
    for r in rows:
        pid, key, pr = r[0], str(r[0]), []
        for st, m, low in today.get(pid, []):
            if st not in st_at:
                st_at[st] = len(subtypes)
                subtypes.append(st)
            pr.extend([st_at[st], m, low, refs["d1"].get(st, {}).get(key), refs["d7"].get(st, {}).get(key), refs["d30"].get(st, {}).get(key)])
        r.append(pr)
        if pid in sealed_ids or pid in nophoto_ids:
            r.append(1 if pid in sealed_ids else 0)
        if pid in nophoto_ids:
            r.append(1)
    data = {"format": DATA_FORMAT, "source": "TCGCSV (TCGplayer)", "generated": generated,
            "builtAt": datetime.now(timezone.utc).isoformat(),
            "history": {k: d.isoformat() if d else None for k, d in refs_days.items()},
            "groups": set_rows, "rarities": rarities, "subtypes": subtypes, "types": types, "products": rows}
    save_json(out_file, data)
    state.update({"lastUpdated": last_updated, "format": DATA_FORMAT, "products": pstate})
    save_json(state_file, state)
    say("Saved %s printings and %s sealed products from %d sets (%.1f MB), %d requests in %.0f s"
        % (format(len(rows) - len(sealed_ids), ","), format(len(sealed_ids), ","), len(set_rows),
           os.path.getsize(out_file) / 1048576, request_count, time.time() - started))
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main(sys.argv))
    except Throttled:
        say("TCGCSV asked us to slow down. Nothing was changed.")
        sys.exit(1)
