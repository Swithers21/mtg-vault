#!/usr/bin/env python3
"""The new Card Vault's deck lists (its Decks tab), from the nightly format-decks.js (format_decks.py at the top of
the repo: Format Library's tournament decks of about a hundred formats, and YGOPRODeck's of today's formats).

  decks.json  every format that has decks: its name, TCG or OCG (or Speed Duel), when it was played; and every deck:
              its format, deck type ("Goat Control", "Snake-Eye"), event and placing, where it's from, and its cards
              (by name, with how many: the app matches them to your cards).
  version.json gets a "decks" fingerprint, so the app fetches the lists again only when they change.

Run after build_data.py, into the same folder:  python build_decks.py path/to/format-decks.js out_dir
"""
import hashlib
import json
import os
import sys

FORMAT = 1


def read_site_file(path):
    """format-decks.js is "window.FORMAT_DECKS = {...};" after a comment line: the {...}."""
    with open(path, encoding="utf-8") as f:
        text = f.read()
    start = text.index("=", text.index("FORMAT_DECKS")) + 1
    return json.loads(text[start:text.rindex(";")])


def pairs(flat, names):
    """[name index, count, ...] -> the same, without names it doesn't have or counts that aren't counts."""
    out = []
    for i in range(0, len(flat or []) - 1, 2):
        n, c = flat[i], flat[i + 1]
        if isinstance(n, int) and 0 <= n < len(names) and isinstance(c, int) and 0 < c < 10:
            out += [n, c]
    return out


def build(raw):
    names = raw.get("names")
    if not isinstance(names, list) or not isinstance(raw.get("formats"), list) or not isinstance(raw.get("decks"), list):
        raise ValueError("not the format decks list")
    names = [str(n) for n in names]
    formats, decks, seen = [], [], set()
    at = {}
    for d in raw["decks"]:
        if not isinstance(d, list) or len(d) < 9 or not isinstance(d[0], int) or not 0 <= d[0] < len(raw["formats"]):
            continue
        main, extra = pairs(d[7], names), pairs(d[8], names)
        if not main:
            continue
        f = raw["formats"][d[0]]
        # (the same list twice in a format, from two events or both sites: once, its first and best-placed copy)
        same = (str(f[0]), tuple(main), tuple(extra))
        if same in seen:
            continue
        seen.add(same)
        if d[0] not in at:
            at[d[0]] = len(formats)
            formats.append([str(f[0]), str(f[1] or "TCG"), str(f[2] or ""), 1 if f[3] else 0, str(f[4] or ""), str(f[5] or "")])
        place = d[3] if isinstance(d[3], int) else str(d[3] or "")
        decks.append([at[d[0]], str(d[1] or "Deck").strip(), str(d[2] or "").strip(), place, str(d[4] or "")[:10], str(d[5] or ""), str(d[6] or ""), main, extra])
    # (names no deck uses any more: left out, and the rest numbered again)
    used = sorted({n for d in decks for flat in (d[7], d[8]) for n in flat[0::2]})
    renum = {n: i for i, n in enumerate(used)}
    for d in decks:
        for k in (7, 8):
            d[k] = [renum[v] if j % 2 == 0 else v for j, v in enumerate(d[k])]
    return {"format": FORMAT, "generated": raw.get("generated") or "", "names": [names[n] for n in used], "formats": formats, "decks": decks}


def write(out_dir, data):
    text = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    path = os.path.join(out_dir, "decks.json")
    with open(path + ".tmp", "w", encoding="utf-8") as f:
        f.write(text)
    os.replace(path + ".tmp", path)
    stamp = hashlib.sha1(text.encode("utf-8")).hexdigest()[:12]
    vpath = os.path.join(out_dir, "version.json")
    with open(vpath, encoding="utf-8") as f:
        version = json.load(f)
    version["decks"] = stamp
    with open(vpath + ".tmp", "w", encoding="utf-8") as f:
        json.dump(version, f, separators=(",", ":"))
    os.replace(vpath + ".tmp", vpath)
    return stamp, len(text)


def main(argv):
    if len(argv) != 3:
        print(__doc__)
        return 2
    if not os.path.exists(os.path.join(argv[2], "version.json")):
        print("No card data in %s to go with (build_data.py first): the deck lists wait." % argv[2])
        return 1
    data = build(read_site_file(argv[1]))
    if not data["decks"]:
        print("No deck lists in %s: the app keeps the last ones." % argv[1])
        return 1
    stamp, size = write(argv[2], data)
    kinds = {}
    for f in data["formats"]:
        kinds[f[1]] = kinds.get(f[1], 0) + 1
    print("New Card Vault decks: %d decks in %d formats (%s), %d card names, %d KB (%s)" % (
        len(data["decks"]), len(data["formats"]), ", ".join("%d %s" % (n, k) for k, n in sorted(kinds.items())), len(data["names"]), size // 1024, stamp))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
