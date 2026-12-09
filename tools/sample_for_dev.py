#!/usr/bin/env python3
"""For building the new Card Vault only (not the website): a few sets' card pictures, so the app can be looked at
with real cards where TCGplayer's picture server isn't reachable; and a few Japanese and Korean sets' (their scans, from
the website's card-scans folder, in out_dir/scans; BIGWEB's photos in out_dir/bigweb).
Usage: python sample_for_dev.py data_dir out_dir [card_scans_dir]"""
import json
import os
import shutil
import sys
import time
import urllib.request

CODES = ["CORI", "BETB", "LOB", "RA03", "ENSP1"]   # (Chaos Origins, Beyond the Brave, Legend of Blue Eyes, Quarter Century Bonanza, a promo)
NEWEST = 2                                          # and the newest sets


def main(data_dir, out_dir):
    cat = json.load(open(os.path.join(data_dir, "catalog.json"), encoding="utf-8"))
    sets = cat["sets"]
    want = {i for i, s in enumerate(sets) if s[2] in CODES} | set(range(NEWEST))
    print("Sets:", [sets[i][1] for i in sorted(want)])
    c = cat["cards"]
    ids = [c["id"][k] for k in range(len(c["id"])) if c["set"][k] in want]
    os.makedirs(out_dir, exist_ok=True)
    got = 0
    for n, pid in enumerate(ids):
        for size in (["200w", "in_1000x1000"] if n < 40 else ["200w"]):
            dest = os.path.join(out_dir, "%d_%s.jpg" % (pid, size))
            if os.path.exists(dest):
                continue
            url = "https://tcgplayer-cdn.tcgplayer.com/product/%d_%s.jpg" % (pid, size)
            try:
                req = urllib.request.Request(url, headers={"User-Agent": "CardVault-dev-sample/1 (github.com/Swithers21/card-vault)"})
                with urllib.request.urlopen(req, timeout=20) as r:
                    open(dest, "wb").write(r.read())
                got += 1
            except Exception as e:
                print("skip", pid, size, e)
            time.sleep(0.05)
    print("pictures:", got, "of", len(ids))


OCG_CODES = ["YAC1", "QCAC", "PHNI", "RC04"]   # (Original Artwork Collection's Manga-Style cards, two others, a Korean one)


def ocg(data_dir, out_dir, scans_dir):
    path = os.path.join(data_dir, "ocg.json")
    if not os.path.exists(path):
        print("No ocg.json: no Japanese or Korean pictures.")
        return
    o = json.load(open(path, encoding="utf-8"))
    sets = o["sets"]
    newest = sorted(range(len(sets)), key=lambda i: sets[i][3] or "", reverse=True)
    want = {i for i, s in enumerate(sets) if s[2] in OCG_CODES} | {next((i for i in newest if sets[i][6] == lang), None) for lang in ("ja", "ko")}
    print("Japanese and Korean sets:", [sets[i][1] for i in sorted(w for w in want if w is not None)])
    c = o["cards"]
    copied = fetched = 0
    os.makedirs(os.path.join(out_dir, "scans"), exist_ok=True)
    os.makedirs(os.path.join(out_dir, "bigweb"), exist_ok=True)
    for k in range(len(c["id"])):
        if c["set"][k] not in want:
            continue
        pic = c["pic"][k]
        if pic.startswith("s:") and scans_dir and os.path.exists(os.path.join(scans_dir, pic[2:])):
            shutil.copy(os.path.join(scans_dir, pic[2:]), os.path.join(out_dir, "scans", pic[2:]))
            copied += 1
        elif pic.startswith("b:") and fetched < 150:
            n = int(pic[2:])
            url = "https://image.bigweb.co.jp/new/imgc/%s/%s/%d.jpg" % (("%08d" % n)[:3], ("%08d" % n)[3:6], n)
            try:
                req = urllib.request.Request(url, headers={"User-Agent": "CardVault-dev-sample/1 (github.com/Swithers21/card-vault)"})
                with urllib.request.urlopen(req, timeout=15) as r:
                    open(os.path.join(out_dir, "bigweb", "%d.jpg" % n), "wb").write(r.read())
                fetched += 1
            except Exception as e:
                print("skip", url, e)
                fetched += 50   # (BIGWEB's photos not answering: not many more tries)
            time.sleep(0.3)
    print("Japanese and Korean pictures: %d scans copied, %d BIGWEB photos" % (copied, len(os.listdir(os.path.join(out_dir, "bigweb")))))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
    ocg(sys.argv[1], sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else None)
