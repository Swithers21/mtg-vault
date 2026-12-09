#!/usr/bin/env python3
"""The new Card Vault's card data, from the nightly tcgplayer-data.js (update_tcgplayer_data.py).

Two files, so a phone downloads as little as possible:
  catalog.json  every Yu-Gi-Oh! printing TCGplayer sells: its set, name, card number, rarity, and whether it's a
                sealed product, a token, or has no photo yet. Changes only when TCGplayer adds or changes products.
  prices.json   today's prices, by printing (its editions: 1st Edition, Unlimited...): market, lowest listing, and
                the market price 1, 7 and 30 days ago. Changes every day.
  version.json  when both were made (a small file the app checks to know whether to fetch the others).

catalog.json also says which printings filed elsewhere belong with a set ("links"): its field center cards, which
TCGplayer keeps in its "Yu-Gi-Oh! Tokens" group, and the Sneak Preview and Special Edition promos of older sets, which
it kept in groups of their own. A master set counts them. And the European English prints of the first sets ("twins":
MRD-E065 for MRD-065), which TCGplayer doesn't list, each with its North American card's photo and price.

Both are laid out by column (one list per field, in the same order) so the app reads them quickly, in the
background, without slowing the screen.

Usage: python build_data.py path/to/tcgplayer-data.js out_dir
"""
import hashlib
import json
import os
import re
import sys

FORMAT = 1
# a sealed product's name that says it's a token, not a box of them
TOKEN = re.compile(r"\btokens?\b", re.I)
NOT_TOKEN = re.compile(r"\b(box|pack|case|tin|deck|bundle|collection|display|set of|lot)\b", re.I)


def read_tcg_data(path):
    with open(path, encoding="ascii") as f:
        text = f.read()
    if "JSON.parse(" in text:   # (how the nightly job writes it: the data as text, read with JSON.parse)
        start = text.index("JSON.parse(") + len("JSON.parse(")
        return json.loads(json.loads(text[start:text.rindex(");")]))
    start = text.index("=") + 1   # (or written out plainly, as older copies were)
    return json.loads(text[start:text.rindex(";")])


# ---------- the European English prints of the first sets ----------
# In 2002-03 Europe's English cards had codes of their own: MRD-E065 where North America's is MRD-065. For these sets
# the European print has the same cards in the same order and rarities, so each North American card has a European
# twin, in a set of its own ("Metal Raiders (European print)", code MRD-E) that can be master-set like any. TCGplayer
# doesn't list European prints: a twin's photo and price are its North American card's (catalog "twins": twin -> it).
# (Legend of Blue Eyes and Magic Ruler aren't here: Europe's left cards out and numbered the rest again.)
EUROPEAN = ("MRD", "PSV", "LON")
TWIN = 1_000_000_000   # (a twin's product and set numbers: its North American one's, plus this)


def european(groups, products):
    """The twins: (their sets, their rows, {twin: its North American card})."""
    new_groups, rows, twins = [], [], {}
    for gi, g in enumerate(groups):
        if g[2] not in EUROPEAN:
            continue
        at = len(groups) + len(new_groups)
        new_groups.append([TWIN + g[0], g[1] + " (European print)", g[2] + "-E", g[3]])
        number = re.compile(r"^" + re.escape(g[2]) + r"-(\d{3})$")
        for row in products:
            if row[1] != gi or (len(row) > 6 and row[6] == 1):
                continue
            m = number.match(row[3] or "")
            if m:
                rows.append([TWIN + row[0], at, row[2], g[2] + "-E" + m.group(1), row[4], row[5], 0, 1])
                twins[str(TWIN + row[0])] = row[0]
    return new_groups, rows, twins


def build(data):
    rarities, subtypes = data["rarities"], data["subtypes"]
    extra_groups, extra_rows, twins = european(data["groups"], data["products"])
    groups, products = data["groups"] + extra_groups, data["products"] + extra_rows
    # sets, in the order TCGplayer released them (newest first); unknown dates last
    order = sorted(range(len(groups)), key=lambda i: (groups[i][3] or "0000"), reverse=True)
    set_at = {g: n for n, g in enumerate(order)}
    names, name_at = [], {}
    cols = {k: [] for k in ("id", "set", "name", "num", "rar", "kind")}
    price = {"id": [], "p": []}
    counts = [[0, 0] for _ in groups]
    for row in products:
        pid, gi, name, number, ri, prices = row[0], row[1], row[2], row[3], row[4], row[5]
        sealed = len(row) > 6 and row[6] == 1
        no_photo = len(row) > 7 and row[7] == 1
        # kind: 0 a card, 1 sealed, 2 a token (an unnumbered one TCGplayer files with sealed), +4 no photo yet
        kind = 0
        if sealed:
            kind = 2 if TOKEN.search(name) and not NOT_TOKEN.search(name) else 1
        if no_photo:
            kind += 4
        if name not in name_at:
            name_at[name] = len(names)
            names.append(name)
        cols["id"].append(pid)
        cols["set"].append(set_at[gi])
        cols["name"].append(name_at[name])
        cols["num"].append(number)
        cols["rar"].append(ri)
        cols["kind"].append(kind)
        counts[gi][1 if (kind & 3) == 1 else 0] += 1
        if prices:
            # [edition, market, low, market 1, 7 and 30 days ago, ...]: kept as they are
            price["id"].append(pid)
            price["p"].append(prices)
    sets = [[groups[i][0], groups[i][1], groups[i][2], groups[i][3], counts[i][0], counts[i][1]] for i in order]
    catalog = {"format": FORMAT, "sets": sets, "rarities": rarities, "names": names, "cards": cols,
               "links": links(data["groups"], data["products"]), "twins": twins}
    prices = {"format": FORMAT, "generated": data.get("generated"), "history": data.get("history") or {},
              "editions": subtypes, "prices": price}
    return catalog, prices


# ---------- printings filed elsewhere that belong with a set ----------
FIELD_CENTER = re.compile(r"^Field Center (?:Token|Card)\s*:?\s*(.*)$", re.I)
PREMIERE = re.compile(r"\s*Premiere!?\s*(?:Event)?\s*$", re.I)
# a set's Sneak Preview, Special Edition, Deluxe Edition or Advanced Edition promo: "STBL-ENSP1", "CBLZ-ENSE2"
EDITION_PROMO = re.compile(r"^([A-Z0-9]+)-(?:EN)?(?:SP|SE|DE|AE)\d+$", re.I)
NEAR = 30000   # (TCGplayer numbers its products in the order it adds them: about five months of new products)


def set_key(name):
    """A set's name, loosely: "Doom of Dimension" and "Doom of Dimensions", "Duelist Advanced" and "Duelist's
    Advance", "Infinite Forbidden" and "The Infinite Forbidden" are the same set."""
    words = re.findall(r"[a-z0-9]+", str(name or "").lower().replace("’", "'").replace("'s", "").replace("&", " and "))
    out = []
    for w in words:
        if w == "the":
            continue
        if len(w) > 4 and w.endswith("ed"):
            w = w[:-1]
        if len(w) > 3 and w.endswith("s"):
            w = w[:-1]
        out.append(w)
    return " ".join(out)


def bare(name):
    """A card's name without anything in brackets: "Red-Eyes Black Dragon Exceed (Extended Art)" -> the card."""
    return re.sub(r"\s{2,}", " ", re.sub(r"\s*\([^()]*\)", "", name)).strip().lower()


def links(groups, products):
    """{set's TCGplayer group id: [product ids filed in other groups that belong with it]}.

    A field center card goes with the set its name says, "Field Center Token: Magician of Dark Chaos (Chaos Origins)",
    or "... Power of the Elements Premiere! Event"; with no set in its name, with the set its card first came out in,
    if TCGplayer added both at about the same time ("Field Center Token: Red-Eyes Black Dragon Exceed" is Beyond the
    Brave's). Judges' field centers, and ones from an event ("(Yu-Gi-Oh! Day)"), go with no set.
    """
    by_key, by_code = {}, {}
    for g in groups:
        by_key.setdefault(set_key(g[1]), g[0])
        if g[2]:
            by_code.setdefault(str(g[2]).upper(), []).append(g)
    # (a code two groups share, like a 2020 reprint's: the first one out)
    first_out = {code: min(gs, key=lambda g: g[3] or "9999")[0] for code, gs in by_code.items()}
    group_at = {g[0]: i for i, g in enumerate(groups)}
    # each card's first set: its name -> (date, set, the ids of its printings there)
    first = {}
    for row in products:
        if len(row) > 6 and row[6] == 1:
            continue
        g = groups[row[1]]
        name, day = bare(row[2]), g[3] or "9999"
        f = first.get(name)
        if f is None or day < f[0]:
            first[name] = [day, {g[0]}, [row[0]]]
        elif day == f[0]:
            f[1].add(g[0])
            f[2].append(row[0])
    out = {}

    def add(gid, row):
        if gid is not None and gid != groups[row[1]][0]:
            out.setdefault(str(gid), []).append(row[0])

    for row in products:
        pid, name, number = row[0], row[2], str(row[3] or "")
        if len(row) > 6 and row[6] == 1 and not FIELD_CENTER.match(name):
            continue
        m = EDITION_PROMO.match(number)
        if m:
            add(first_out.get(m.group(1).upper()), row)
            continue
        m = FIELD_CENTER.match(name)
        if not m or re.search(r"\b(box|pack|bundle|collection)\b", name, re.I):
            continue
        rest = m.group(1)
        said = re.findall(r"\(([^()]*)\)", rest)
        if said or PREMIERE.search(rest):
            where = PREMIERE.sub("", said[-1] if said else rest)
            add(by_key.get(set_key(where)), row)
            continue
        f = first.get(bare(rest))
        if f and len(f[1]) == 1 and min(abs(pid - x) for x in f[2]) < NEAR:
            gid = next(iter(f[1]))
            if gid in group_at:
                add(gid, row)
    return {k: sorted(v) for k, v in out.items()}


def write(out_dir, catalog, prices):
    os.makedirs(out_dir, exist_ok=True)
    stamps = {}
    for name, obj in (("catalog", catalog), ("prices", prices)):
        text = json.dumps(obj, ensure_ascii=False, separators=(",", ":"))
        path = os.path.join(out_dir, name + ".json")
        with open(path + ".tmp", "w", encoding="utf-8") as f:
            f.write(text)
        os.replace(path + ".tmp", path)
        # (a short fingerprint: the app fetches a file again only when this changes)
        stamps[name] = hashlib.sha1(text.encode("utf-8")).hexdigest()[:12]
    version = {"format": FORMAT, "generated": prices.get("generated"), "catalog": stamps["catalog"], "prices": stamps["prices"]}
    with open(os.path.join(out_dir, "version.json"), "w", encoding="utf-8") as f:
        json.dump(version, f, separators=(",", ":"))
    return version


def main(argv):
    if len(argv) != 3:
        print(__doc__)
        return 2
    catalog, prices = build(read_tcg_data(argv[1]))
    v = write(argv[2], catalog, prices)
    n = len(catalog["cards"]["id"])
    print("New Card Vault data: %d printings in %d sets, %d priced (%s)" % (n, len(catalog["sets"]), len(prices["prices"]["id"]), v))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
