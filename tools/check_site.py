#!/usr/bin/env python3
"""Looks the website over before it's published: the app's files are there, and the card data is whole (enough
printings and prices that a bad night's download never replaces a good day's). The Japanese cards and the deck lists
may be missing (the app does without them), but not broken.

Usage: python tools/check_site.py _site
"""
import json
import os
import sys

MIN_PRINTINGS, MIN_PRICED, MIN_SETS = 80000, 60000, 300


def main(argv):
    site = argv[1] if len(argv) > 1 else "_site"
    problems = []
    for f in ("index.html", "oauth.html", "app.css", "sw.js", "manifest.webmanifest", "js/main.js", "js/worker.js", "js/decklist.js", "icons/icon-192.png",
              "data/version.json", "data/catalog.json", "data/prices.json"):
        if not os.path.exists(os.path.join(site, f)):
            problems.append("missing " + f)
    if not problems:
        def load(name):
            with open(os.path.join(site, "data", name), encoding="utf-8") as f:
                return json.load(f)
        v, cat, pr = load("version.json"), load("catalog.json"), load("prices.json")
        n, priced, sets = len(cat["cards"]["id"]), len(pr["prices"]["id"]), len(cat["sets"])
        if n < MIN_PRINTINGS:
            problems.append("only %d printings" % n)
        if priced < MIN_PRICED:
            problems.append("only %d priced" % priced)
        if sets < MIN_SETS:
            problems.append("only %d sets" % sets)
        for key, name in (("ja", "ja.json"), ("jaPrices", "ja-prices.json"), ("decks", "decks.json")):
            if key in v:
                try:
                    load(name)
                except (OSError, ValueError) as e:
                    problems.append("%s is broken (%s)" % (name, e))
        print("Site: %d printings in %d sets, %d priced; Japanese %s; decks %s" % (n, sets, priced, "yes" if "ja" in v else "no", "yes" if "decks" in v else "no"))
    for p in problems:
        print("::error::" + p)
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
