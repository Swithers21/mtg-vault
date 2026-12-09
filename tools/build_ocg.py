#!/usr/bin/env python3
"""The new Card Vault's Japanese and Korean cards, from the nightly ocg-cards.js and ocg-market.js (ocg_market.py,
with card_scans.py's scans pointed to). Two files, like catalog.json and prices.json, so a phone fetches the cards only
when they change and the small prices file each night.

TCGplayer sells English cards only. The old Card Vault's nightly job puts together every Japanese (OCG) and Korean set:
Yugipedia's card lists (English names, rarities, the Manga-Style cards' black-and-white and colour versions each a
rarity of its own), BIGWEB's prices for Japanese cards and Bunjang's for Korean ones, a photo of each where there is
one (BIGWEB's, or Yugipedia's scan of the card's own print). This puts them in the new app's own shape, by column, as
ocg.json and ocg-prices.json next to catalog.json and prices.json:

  ocg.json         sets      [id, name ("... (Japanese)"), set code, release date, printings, 0, language ("ja" or
                             "ko"), product line]
                   rarities, names (English), ja (Japanese names)
                   cards     id, set, name, num ("PHNI-JP001"), rar, ja (-1: none), pic ("b:<BIGWEB photo>",
                             "s:<scan file>", "u:<address>" or ""), each a list
  ocg-prices.json  editions  ["Japanese", "Korean"]: a printing's prices are under its language (no 1st Edition or
                             Unlimited here)
                   prices    id, p ([edition, market, lowest, market 1, 7 and 30 days ago], in dollars at the night's
                             exchange rate)

A printing's id stays the same night to night (its language, number and rarity, hashed), so your copies keep their
card. Rush Duel's sets are left out (another game). version.json gets "ocg" and "ocgPrices" stamps, so the app knows
to fetch them.

Usage: python build_ocg.py path/to/ocg-cards.js path/to/ocg-market.js out_dir
"""
import hashlib
import json
import os
import re
import sys

FORMAT = 1
CARD_ID = 5_000_000_000_000   # (a Japanese or Korean printing's id: this plus 40 bits of its hash; TCGplayer's are far lower)
SET_ID = 7_000_000_000_000
LANG = {"jp": ("ja", "Japanese"), "kr": ("ko", "Korean")}
REGION = {"jp": "JP", "kr": "KR"}


def read_js(path, name):
    """"window.NAME = {...};" after a comment line: the {...}."""
    with open(path, encoding="utf-8") as f:
        text = f.read()
    start = text.index("=", text.index(name)) + 1
    return json.loads(text[start:text.rindex(";")])


def hashed(base, *parts):
    return base + int.from_bytes(hashlib.sha1("|".join(parts).encode("utf-8")).digest()[:5], "big")


def number_of(prefix, region, tail):
    """The whole card number from ocg-cards.js's tail: "001" -> "PHNI-JP001"; "*K025" (another form) -> "LOB-K025"."""
    return prefix + "-" + tail[1:] if tail.startswith("*") else prefix + "-" + REGION[region] + tail


def pic_of(ref):
    """A photo as ocg-cards.js keeps it (BIGWEB's photo number, "scan:<file>", an address, or nothing) -> "b:", "s:", "u:"."""
    if isinstance(ref, int) and not isinstance(ref, bool):
        return "b:%d" % ref if ref > 0 else ""
    ref = str(ref or "")
    if ref.startswith("scan:"):
        name = ref[5:]
        return "s:" + name if re.match(r"^[A-Za-z0-9._-]+$", name) else ""
    return "u:" + ref if ref.startswith("https://") else ""


# the shop's short names for a rarity Yugipedia names in full: the same printing (merged with it); and two that are
# printings of their own, said plainly
SAME_AS = {"Mil-Ultra": "Millennium Ultra Rare", "Mil-Secret": "Millennium Secret Rare", "Mil-Super": "Millennium Super Rare",
           "Mil-Gold": "Millennium Gold Rare", "KC-Ultra": "Kaiba Corporation Ultra Rare", "ScRRed": "Secret Rare (Red)", "ScRBlue": "Secret Rare (Blue)"}


def tidy(printings, rar_in):
    """A card's printings as [rarity name, row]: the shop's short names said in full, one row per rarity (the priced one
    kept, with a photo from either), and a listing that doesn't say its rarity left out when the card's rarities are known."""
    out, at = [], {}
    for pr in printings:
        if not pr or len(pr) < 7:
            continue
        rarity = rar_in[pr[0]] if isinstance(pr[0], int) and 0 <= pr[0] < len(rar_in) else ""
        rarity = SAME_AS.get(rarity, rarity)
        if rarity in at:
            have = out[at[rarity]][1]
            keep, other = (pr, have) if (pr[1] or 0) > (have[1] or 0) else (have, pr)
            keep = list(keep)
            if not keep[3] and other[3]:
                keep[3] = other[3]
            if len(keep) > 7 and len(other) > 7 and keep[7] in (None, -1) and other[7] not in (None, -1):
                keep[7] = other[7]
            out[at[rarity]][1] = keep
            continue
        at[rarity] = len(out)
        out.append([rarity, pr])
    if len(out) > 1:
        out = [x for x in out if x[0]]
    return out


def dollars(v, rate):
    return round(v / rate, 2) if isinstance(v, (int, float)) and v > 0 and rate else None


def build(cards, market):
    fx = cards.get("fx") or {}
    rates = {"jp": fx.get("JPY"), "kr": fx.get("KRW")}
    names_in, ja_in, rar_in = cards.get("names") or [], cards.get("ja") or [], cards.get("rar") or []
    # (each set's details: its English name, release date and product line, from ocg-market.js)
    about = {(region, row[0]): row for region in ("jp", "kr") for row in (market.get(region) or []) if row}
    sets, names, name_at, ja, ja_at, rarities, rar_at = [], [], {}, [], {}, [], {}
    cols = {k: [] for k in ("id", "set", "name", "num", "rar", "ja", "pic")}
    price = {"id": [], "p": []}
    taken = set()

    def table(items, index, text):
        if text not in index:
            index[text] = len(items)
            items.append(text)
        return index[text]

    for region in ("jp", "kr"):
        code, language = LANG[region]
        ed = 0 if region == "jp" else 1
        for entry in cards.get(region) or []:
            if not entry or len(entry) < 3:
                continue
            prefix, rows = str(entry[0]), entry[2] or []
            if prefix.upper().startswith("RD/"):
                continue   # (Rush Duel: another game)
            info = about.get((region, prefix)) or [prefix, prefix, "", "other"]
            si = len(sets)
            count = 0
            for row in rows:
                if not row or len(row) < 3:
                    continue
                tail, ni, printings = str(row[0]), row[1], row[2] or []
                english = names_in[ni] if isinstance(ni, int) and 0 <= ni < len(names_in) else ""
                number = number_of(prefix, region, tail)
                for rarity, pr in tidy(printings, rar_in):
                    jname = ja_in[pr[7]] if region == "jp" and len(pr) > 7 and isinstance(pr[7], int) and 0 <= pr[7] < len(ja_in) else ""
                    pid = hashed(CARD_ID, region, number, rarity)
                    while pid in taken:   # (two printings hashed alike: the next number along)
                        pid += 1
                    taken.add(pid)
                    cols["id"].append(pid)
                    cols["set"].append(si)
                    cols["name"].append(table(names, name_at, english or jname or number))
                    cols["num"].append(number)
                    cols["rar"].append(table(rarities, rar_at, rarity))
                    cols["ja"].append(table(ja, ja_at, jname) if jname else -1)
                    cols["pic"].append(pic_of(pr[3]))
                    count += 1
                    m = dollars(pr[1], rates[region])
                    if m is not None:
                        price["id"].append(pid)
                        price["p"].append([ed, m, m, dollars(pr[4], rates[region]), dollars(pr[5], rates[region]), dollars(pr[6], rates[region])])
            if count:
                sets.append([hashed(SET_ID, region, prefix), "%s (%s)" % (info[1] or prefix, language), prefix, info[2] or "", count, 0, code, info[3] or "other"])
    return {"format": FORMAT, "generated": cards.get("generated"), "fx": {"JPY": rates["jp"], "KRW": rates["kr"], "date": fx.get("date", "")},
            "sets": sets, "rarities": rarities, "names": names, "ja": ja, "cards": cols, "editions": ["Japanese", "Korean"], "prices": price}


def write(out_dir, data):
    """ocg.json (the cards) and ocg-prices.json (their prices), and their stamps in version.json."""
    cards = {k: v for k, v in data.items() if k not in ("editions", "prices", "fx")}
    prices = {"format": FORMAT, "generated": data.get("generated"), "fx": data.get("fx"), "editions": data["editions"], "prices": data["prices"]}
    stamps, size = {}, 0
    for key, name, value in (("ocg", "ocg.json", cards), ("ocgPrices", "ocg-prices.json", prices)):
        text = json.dumps(value, ensure_ascii=False, separators=(",", ":"))
        path = os.path.join(out_dir, name)
        with open(path + ".tmp", "w", encoding="utf-8") as f:
            f.write(text)
        os.replace(path + ".tmp", path)
        stamps[key] = hashlib.sha1(text.encode("utf-8")).hexdigest()[:12]
        size += len(text)
    vpath = os.path.join(out_dir, "version.json")
    with open(vpath, encoding="utf-8") as f:
        version = json.load(f)
    version.update(stamps)
    with open(vpath + ".tmp", "w", encoding="utf-8") as f:
        json.dump(version, f, separators=(",", ":"))
    os.replace(vpath + ".tmp", vpath)
    return stamps["ocg"] + "/" + stamps["ocgPrices"], size


def main(argv):
    if len(argv) != 4:
        print(__doc__)
        return 2
    if not os.path.exists(os.path.join(argv[3], "version.json")):
        print("No card data in %s to go with (build_data.py first): the Japanese and Korean cards wait." % argv[3])
        return 1
    data = build(read_js(argv[1], "OCG_CARDS"), read_js(argv[2], "OCG_MARKET"))
    if not data["cards"]["id"]:
        print("No Japanese or Korean cards in %s: ocg.json left as it was." % argv[1])
        return 1
    stamp, size = write(argv[3], data)
    langs = {}
    for s in data["sets"]:
        langs.setdefault(s[6], [0, 0])
        langs[s[6]][0] += 1
        langs[s[6]][1] += s[4]
    priced = len(data["prices"]["id"])
    pics = sum(1 for p in data["cards"]["pic"] if p)
    print("New Card Vault Japanese and Korean cards: Japanese %d sets, %d printings; Korean %d sets, %d printings; %d priced, %d with a photo, %d KB (%s)"
          % (langs.get("ja", [0, 0])[0], langs.get("ja", [0, 0])[1], langs.get("ko", [0, 0])[0], langs.get("ko", [0, 0])[1], priced, pics, size // 1024, stamp))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
