"""MTG Vault in a real browser, with made-up card data: a copy of the app served on a free port, with catalog.json and
prices.json built by tools/build_data.py from a made-up TCGplayer file (and, if given, Japanese cards built by
build_ja.py from made-up Scryfall rows, and deck lists in decks.json's layout).
"""
import functools
import http.server
import json
import os
import shutil
import sys
import tempfile
import threading

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, os.path.join(ROOT, "tools"))
import build_data  # noqa: E402
import build_ja  # noqa: E402
import build_decks  # noqa: E402

try:
    from playwright.sync_api import sync_playwright
except ImportError:  # (the data builders' tests don't need a browser)
    sync_playwright = None

GROUPS = [[100, "Duskmourn: House of Horror", "DSK", "2024-09-27"], [101, "Commander: Duskmourn: House of Horror", "DSC", "2024-09-27"],
          [102, "Promo Pack: Duskmourn: House of Horror", "PPDSK", "2024-09-27"], [103, "Bloomburrow", "BLB", "2024-08-02"],
          [104, "Dominaria United", "DMU", "2022-09-09"]]
RARITIES = ["Mythic", "Rare", "Uncommon", "Common", "Token", "", "Land"]
SUBTYPES = ["Normal", "Foil"]


def price(m, low=None, d7=None, ed=0):
    return [ed, m, low if low is not None else m, m, d7 if d7 is not None else m, m]


# [productId, group index, name, number, rarity index, prices, (sealed 1 or 0, no photo 1)]
PRODUCTS = [
    [1001, 0, "Kaito, Bane of Nightmares", "0220", 0, price(4) + price(9, ed=1)],
    [1002, 0, "Kaito, Bane of Nightmares (Showcase)", "0354", 0, price(12) + price(20, ed=1)],
    [1003, 0, "Kaito, Bane of Nightmares (Showcase) (Textured Foil)", "0409", 0, price(60, ed=1)],
    [1004, 0, "Live or Die", "0107", 2, price(0.25) + price(0.6, ed=1)],
    [1005, 0, "Spider Token", "12", 4, price(0.3)],
    [1006, 0, "Duskmourn: House of Horror - Play Booster Display", "", 5, price(140), 1],
    [1007, 0, "Duskmourn: House of Horror - Play Booster Pack", "", 5, price(5), 1],
    [1008, 0, "Duskmourn: House of Horror - Collector Booster Display", "", 5, price(300), 1],
    [1009, 0, "Plains (0272) - Full Art", "0272", 6, price(0.5)],
    [1101, 1, "Aminatou, Veil Piercer", "1", 0, price(0.25) + price(0.5, ed=1)],
    [1201, 2, "Kaito, Bane of Nightmares", "220p", 0, price(7, ed=1)],
    [1301, 3, "Fable of the Mirror-Breaker // Reflection of Kiki-Jiki", "0141", 0, price(18)],
    [1302, 3, "Lightning Bolt", "0151", 3, price(1)],
    [1401, 4, "Sheoldred, the Apocalypse", "107/281", 0, price(80, 75, 90) + price(110, ed=1)],
    [1402, 4, "Sol Ring", "236/281", 2, price(1.2)],
]


def tcg_data(products=PRODUCTS, groups=GROUPS):
    return {"format": 1, "generated": "2026-12-01T22:00:00Z", "history": {"d1": "2026-11-30", "d7": "2026-11-24", "d30": "2026-11-01"},
            "groups": groups, "rarities": RARITIES, "subtypes": SUBTYPES, "types": {"1005": "Token Creature — Spider"}, "products": products}


# Scryfall's Japanese printings, in build_ja.py's cached layout: [id, set, number, name, Japanese name, rarity, finishes,
# picture?, tcgplayer id, released]
JA_CARDS = [["0d3c6a5e-1111-4a2b-8c3d-000000000001", "dsk", "220", "Kaito, Bane of Nightmares", "悪夢の災い魔、海東", "mythic", "nf", 1, 0, "2024-09-27"],
            ["0d3c6a5e-2222-4a2b-8c3d-000000000002", "dsk", "107", "Live or Die", "生か死か", "uncommon", "nf", 1, 0, "2024-09-27"],
            ["0d3c6a5e-3333-4a2b-8c3d-000000000003", "tdsk", "12", "Spider", "蜘蛛", "common", "n", 0, 0, "2024-09-27"]]
JA_SETS = {"dsk": ["Duskmourn: House of Horror", "2024-09-27", "expansion", "", 0], "tdsk": ["Duskmourn: House of Horror Tokens", "2024-09-27", "token", "dsk", 0]}

DECKS = {"format": 1, "generated": "2026-12-01T00:00:00Z", "names": ["Sheoldred, the Apocalypse", "Fable of the Mirror-Breaker", "Lightning Bolt", "Swamp", "Duress"],
         "formats": [["Standard", "Constructed", "2026-11-30", 1, "", "mtgo"], ["Modern", "Constructed", "2026-11-29", 1, "", "mtgo"]],
         "decks": [[0, "Rakdos Midrange", "Standard Challenge 32", 1, "2026-11-30", "mtgo", "standard-challenge-32-2026-11-30#deck_a", [0, 4, 1, 4, 3, 20], [4, 2]],
                   [1, "Rakdos Scam", "Modern Challenge 64", 3, "2026-11-29", "melee", "8d7f-aa", [2, 4, 1, 2, 3, 12], []]]}


def site(products=PRODUCTS, groups=GROUPS, japanese=True, decks=DECKS):
    """A copy of the app with the made-up data, served on a free port. Returns (url, stop)."""
    root = tempfile.mkdtemp(prefix="mtgv-")
    app = os.path.join(root, "mtg-vault")
    shutil.copytree(ROOT, app, ignore=shutil.ignore_patterns("data", "tests", "tools", ".git", ".github", "work", "out", "__pycache__"))
    data = os.path.join(app, "data")
    catalog, prices = build_data.build(tcg_data(products, groups))
    build_data.write(data, catalog, prices)
    if japanese:
        cat, by_num = build_ja.build_catalog(JA_CARDS, JA_SETS, set(catalog["cards"]["id"]))
        jp = {"format": 1, "generated": "2026-12-01T22:00:00Z", "source": "CardTrader", "history": {}, "editions": ["Normal", "Foil"], "prices": {"id": [], "p": []}}
        kaito = by_num[("dsk", "220")][0]
        jp["prices"]["id"].append(kaito)
        jp["prices"]["p"].append([0, 6.5, 5.9, 6, 6, 6, 1, 15, 14, 15, 15, 15])
        s1, _ = build_ja.write(data, "ja.json", cat)
        s2, _ = build_ja.write(data, "ja-prices.json", jp)
        with open(os.path.join(data, "version.json")) as f:
            v = json.load(f)
        v["ja"], v["jaPrices"] = s1, s2
        with open(os.path.join(data, "version.json"), "w") as f:
            json.dump(v, f)
    if decks is not None:
        build_decks.write(data, decks)
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass
    handler = functools.partial(Quiet, directory=root)
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()

    def stop():
        srv.shutdown()
        shutil.rmtree(root, ignore_errors=True)
    return "http://127.0.0.1:%d/mtg-vault/" % srv.server_address[1], stop


def open_app(browser, url, width=673, height=957, errors=None):
    ctx = browser.new_context(viewport={"width": width, "height": height})
    page = ctx.new_page()
    errs = errors if errors is not None else []
    page.on("pageerror", lambda e: errs.append(str(e)))
    # (TCGplayer's and Scryfall's pictures aren't fetched in the tests)
    for host in ("tcgplayer-cdn.tcgplayer.com", "cards.scryfall.io", "www.pricecharting.com", "www.googleapis.com"):
        page.route("https://%s/**" % host, lambda r: r.abort())
    page.goto(url)
    page.wait_for_function("window.cvn && window.cvn.data.info.ready && window.cvn.store.db.loaded", timeout=20000)
    return ctx, page, errs
