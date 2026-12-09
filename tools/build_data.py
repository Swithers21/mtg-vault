#!/usr/bin/env python3
"""MTG Vault's card data, from tcgplayer-data.json (update_tcgcsv.py).

  catalog.json  every Magic printing TCGplayer sells: its set, name, card number, rarity, and whether it's a sealed
                product, a token, or has no photo yet. Changes only when TCGplayer adds or changes products.
  prices.json   today's prices, by printing and edition (Normal, Foil...): market, lowest listing, and the market price
                1, 7 and 30 days ago. Changes every day.
  version.json  when both were made (a small file the app checks to know whether to fetch the others).

A printing's number is its set's code and its collector number, "DSK-107", the way the app shows and searches it
(TCGplayer keeps them apart, and older sets write "107/281"); a token's has a T in front, "TDSK-1", as Scryfall's token
sets do. The List's and Mystery Booster's reprints keep the number they come with ("DOM-123").

catalog.json also says which of TCGplayer's sets belong with a set ("extras"): its Commander decks, Promo Pack, Art
Series, Archenemy and the like, which TCGplayer keeps as sets of their own. A master set can take them in.

Both are laid out by column (one list per field, in the same order) so the app reads them quickly, in the background.

Usage: python build_data.py path/to/tcgplayer-data.json out_dir
"""
import hashlib
import json
import os
import re
import sys

FORMAT = 1
# a sealed product that's really a token or an emblem (an unnumbered one), not a pack of them
TOKEN = re.compile(r"\b(tokens?|emblem)\b", re.I)
NOT_TOKEN = re.compile(r"\b(box|pack|case|tin|deck|bundle|collection|display|set of|lot|kit|bulk)\b", re.I)


def read_data(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def card_number(number, code, token=False):
    """"107/281" in DSK -> "DSK-107"; "0107" -> "DSK-107"; a token's "1 // 18" -> "TDSK-1" (tokens are numbered apart
    from the cards, as Scryfall's token sets are); "DOM-123" (The List) stays; no set code: just the number."""
    n = str(number or "").strip()
    if not n:
        return ""
    n = n.split("//")[0].strip()                       # (a double-sided token's front)
    n = re.sub(r"\s*/\s*\d+\s*$", "", n)              # (out of how many)
    if re.match(r"^[A-Z0-9]{2,6}-\S+$", n, re.I):      # (already says its set: The List, Mystery Booster)
        return n
    n = re.sub(r"^0+(?=\d)", "", n)                    # (leading zeros: "0107" is 107)
    code = re.sub(r"[^A-Z0-9]", "", str(code or "").upper())
    if not code:
        return n
    return ("T" + code if token and not code.startswith("T") else code) + "-" + n


def is_token(name, rarity, kind):
    if rarity == "Token":
        return True
    if kind and re.search(r"\b(Token|Emblem)\b", kind):
        return True
    return False


# TCGplayer gives its ongoing collections (Prerelease Cards, Secret Lair Drop Series, FNM Promos, The List...) the day
# they last changed as their release date, so dozens of them share one date: a date shared by this many sets is no
# release date, and those sets go last, undated.
EVERGREEN = 10


def undate_evergreen(groups):
    count = {}
    for g in groups:
        if g[3]:
            count[g[3]] = count.get(g[3], 0) + 1
    busy = {d for d, n in count.items() if n >= EVERGREEN}
    return [[g[0], g[1], g[2], "" if g[3] in busy else g[3]] for g in groups]


def build(data):
    rarities, subtypes, types = data["rarities"], data["subtypes"], data.get("types") or {}
    groups, products = undate_evergreen(data["groups"]), data["products"]
    # sets, in the order TCGplayer released them (newest first); unknown dates last
    # (on the same day, the set itself before its extras: Duskmourn before Commander: Duskmourn)
    order = sorted(range(len(groups)), key=lambda i: (groups[i][3] or "0000", 0 if PREFIX.match(groups[i][1] or "") else 1), reverse=True)
    set_at = {g: n for n, g in enumerate(order)}
    names, name_at = [], {}
    cols = {k: [] for k in ("id", "set", "name", "num", "rar", "kind")}
    price = {"id": [], "p": []}
    counts = [[0, 0] for _ in groups]
    for row in products:
        pid, gi, name, number, ri, prices = row[0], row[1], row[2], row[3], row[4], row[5]
        sealed = len(row) > 6 and row[6] == 1
        no_photo = len(row) > 7 and row[7] == 1
        rar = rarities[ri] if ri is not None and ri < len(rarities) else ""
        # kind: 0 a card, 1 sealed, 2 a token (or emblem, art card...), +4 no photo yet
        if sealed:
            kind = 2 if TOKEN.search(name) and not NOT_TOKEN.search(name) else 1
        else:
            kind = 2 if is_token(name, rar, types.get(str(pid), "")) else 0
        if no_photo:
            kind += 4
        if name not in name_at:
            name_at[name] = len(names)
            names.append(name)
        cols["id"].append(pid)
        cols["set"].append(set_at[gi])
        cols["name"].append(name_at[name])
        cols["num"].append(card_number(number, groups[gi][2], (kind & 3) == 2))
        cols["rar"].append(ri)
        cols["kind"].append(kind)
        counts[gi][1 if (kind & 3) == 1 else 0] += 1
        if prices:
            price["id"].append(pid)
            price["p"].append(prices)
    sets = [[groups[i][0], groups[i][1], groups[i][2], groups[i][3], counts[i][0], counts[i][1]] for i in order]
    catalog = {"format": FORMAT, "sets": sets, "rarities": rarities, "names": names, "cards": cols, "extras": links(groups)}
    prices = {"format": FORMAT, "generated": data.get("generated"), "history": data.get("history") or {},
              "editions": subtypes, "prices": price}
    return catalog, prices


# ---------- TCGplayer's sets that belong with a set ----------
# TCGplayer files a Magic set's extras as sets of their own, out the same day: "Commander: Duskmourn: House of Horror",
# "Promo Pack: Duskmourn: House of Horror", "Art Series: Duskmourn: House of Horror", "Archenemy: Duskmourn",
# "Edge of Eternities: Stellar Sights", "Foundations Jumpstart", "Avatar: The Last Airbender: Eternal-Legal". A master
# set can take them in.
PREFIX = re.compile(r"^(commander|promo pack|art series|archenemy|jumpstart|planechase|duel decks?)\s*:\s*", re.I)
UB = re.compile(r"^universes beyond\s*:\s*", re.I)


def plain(name):
    return re.sub(r"[^a-z0-9]+", " ", UB.sub("", str(name or "")).lower().replace("’", "'")).strip()


def days_apart(a, b):
    try:
        from datetime import date
        return abs((date.fromisoformat(str(a)[:10]) - date.fromisoformat(str(b)[:10])).days)
    except ValueError:
        return 999


def links(groups):
    """{a set's TCGplayer group id: [the group ids of its extras]}. An extra is a set out within a month of a main set
    whose name is the main set's with a word in front ("Commander: ...") or more after it (": Stellar Sights"), or
    whose name in front of the word is the start of the main set's ("Archenemy: Duskmourn" is Duskmourn: House of
    Horror's). The longest such main set's name wins."""
    mains = [g for g in groups if g[1] and not PREFIX.match(g[1])]
    out = {}
    for g in groups:
        name = str(g[1] or "")
        pre = PREFIX.match(name)
        core = plain(PREFIX.sub("", name)) if pre else plain(name)
        best, rank = None, None
        for m in mains:
            if m[0] == g[0] or days_apart(m[3], g[3]) > 31:
                continue
            mk = plain(m[1])
            if not mk:
                continue
            # (the same name first; then the longest main set's name it starts with; then, for "Archenemy: Duskmourn",
            # the shortest main set whose name starts with it)
            if pre and core == mk:
                r = (3, 0)
            elif core.startswith(mk + " "):
                r = (2, len(mk))
            elif pre and (mk.startswith(core + " ") or mk.split(" ")[0] == core):
                r = (1, -len(mk))
            else:
                continue
            if rank is None or r > rank:
                best, rank = m, r
        if best is not None:
            out.setdefault(str(best[0]), []).append(g[0])
    return {k: sorted(v) for k, v in out.items()}


def write(out_dir, catalog, prices, extra=None):
    os.makedirs(out_dir, exist_ok=True)
    stamps = {}
    for name, obj in (("catalog", catalog), ("prices", prices)):
        text = json.dumps(obj, ensure_ascii=False, separators=(",", ":"))
        path = os.path.join(out_dir, name + ".json")
        with open(path + ".tmp", "w", encoding="utf-8") as f:
            f.write(text)
        os.replace(path + ".tmp", path)
        stamps[name] = hashlib.sha1(text.encode("utf-8")).hexdigest()[:12]
    version = {"format": FORMAT, "generated": prices.get("generated"), "catalog": stamps["catalog"], "prices": stamps["prices"]}
    vpath = os.path.join(out_dir, "version.json")
    # (what the other builders added, Japanese cards and deck lists, stays)
    try:
        with open(vpath, encoding="utf-8") as f:
            old = json.load(f)
        for k in ("ja", "jaPrices", "decks"):
            if k in old and os.path.exists(os.path.join(out_dir, {"ja": "ja.json", "jaPrices": "ja-prices.json", "decks": "decks.json"}[k])):
                version[k] = old[k]
    except (OSError, ValueError):
        pass
    with open(vpath, "w", encoding="utf-8") as f:
        json.dump(version, f, separators=(",", ":"))
    return version


def main(argv):
    if len(argv) != 3:
        print(__doc__)
        return 2
    catalog, prices = build(read_data(argv[1]))
    v = write(argv[2], catalog, prices)
    n = len(catalog["cards"]["id"])
    print("MTG Vault data: %d printings in %d sets, %d priced, %d sets with extras linked (%s)"
          % (n, len(catalog["sets"]), len(prices["prices"]["id"]), len(catalog["extras"]), v))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
