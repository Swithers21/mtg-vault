#!/usr/bin/env python3
"""The new Card Vault's scans of English tokens and field center cards, from card_scans.py's card-scans/en.json.

TCGplayer's photos of tokens and field center cards are often missing, or another card's. The nightly job finds
Yugipedia's scan of each (card_scans.py) and keeps it with the website in card-scans/; en.json says which TCGplayer
product has which. This writes that as scans.json next to catalog.json, in the new app's shape:

  {"format": 1, "scans": {TCGplayer product id: [scan file, 1 if a similar photo (found by name, maybe another print)]}}

and puts a "scans" stamp in version.json, so the app knows to fetch it. A product whose TCGplayer photo is missing
shows its scan; one whose photo you've marked wrong shows the scan instead.

Usage: python build_scans.py path/to/card-scans/en.json out_dir
"""
import hashlib
import json
import os
import re
import sys

FORMAT = 1


def build(en):
    out = {}
    for pid, v in ((en or {}).get("scans") or {}).items():
        if re.fullmatch(r"\d+", str(pid)) and isinstance(v, list) and v and re.fullmatch(r"[A-Za-z0-9._-]+", str(v[0])):
            out[str(pid)] = [str(v[0]), 1 if len(v) > 1 and v[1] else 0]
    return {"format": FORMAT, "scans": out}


def write(out_dir, data):
    text = json.dumps(data, separators=(",", ":"), sort_keys=True)
    path = os.path.join(out_dir, "scans.json")
    with open(path + ".tmp", "w", encoding="utf-8") as f:
        f.write(text)
    os.replace(path + ".tmp", path)
    stamp = hashlib.sha1(text.encode("utf-8")).hexdigest()[:12]
    vpath = os.path.join(out_dir, "version.json")
    with open(vpath, encoding="utf-8") as f:
        version = json.load(f)
    version["scans"] = stamp
    with open(vpath + ".tmp", "w", encoding="utf-8") as f:
        json.dump(version, f, separators=(",", ":"))
    os.replace(vpath + ".tmp", vpath)
    return stamp


def main(argv):
    if len(argv) != 3:
        print(__doc__)
        return 2
    if not os.path.exists(os.path.join(argv[2], "version.json")):
        print("No card data in %s to go with (build_data.py first): the scans wait." % argv[2])
        return 1
    try:
        with open(argv[1], encoding="utf-8") as f:
            en = json.load(f)
    except (OSError, ValueError):
        print("No %s yet: no scans of English tokens and field center cards." % argv[1])
        return 1
    data = build(en)
    stamp = write(argv[2], data)
    print("New Card Vault scans of English tokens and field center cards: %d printings (%d similar photos) (%s)"
          % (len(data["scans"]), sum(1 for v in data["scans"].values() if v[1]), stamp))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
