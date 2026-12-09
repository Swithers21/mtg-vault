"""The Japanese and Korean cards for the new Card Vault (next/tools/build_ocg.py), from the old Card Vault's nightly
ocg-cards.js and ocg-market.js: every printing, its English and Japanese names, its rarity (a Manga-Style card's
black-and-white and colour versions each a printing of its own), its photo, its price in dollars; the same id night to
night; Rush Duel left out; version.json stamped.
Run: python -m unittest discover -s next/tests
"""
import json
import os
import shutil
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "tools"))
import build_ocg  # noqa: E402

# ocg-cards.js as ocg_market.py writes it: names, Japanese names and rarities in tables; each set [prefix, the days its
# price changes are from, rows]; a row [the number after "-JP", name, printings]; a Japanese printing [rarity, yen, in
# stock, photo, yen a day, a week and a month ago, Japanese name]; a Korean one [rarity, won, listings, photo, ...]
CARDS = {
    "format": 1, "generated": "2026-12-07T20:00:00+00:00", "fx": {"JPY": 150.0, "KRW": 1400.0, "date": "2026-12-07"},
    "names": ["Dark Magician", "Blue-Eyes White Dragon", "Ash Blossom & Joyous Spring", "Sevens Road Magician"],
    "ja": ["ブラック・マジシャン", "青眼の白龍"],
    "rar": ["Ultra Rare (Manga Monochrome)", "Ultra Rare (Manga Color)", "Secret Rare (Manga Monochrome)", "Secret Rare (Manga Color)", "Secret Rare", "Common"],
    "jp": [
        ["YAC1", ["", "", ""], [
            ["071", 0, [[0, 3000, 2, 3586935, 2900, 2800, 0, 0], [1, 4500, 1, "scan:YAC1-JP071-UR-Color.jpg", 0, 0, 0, 0],
                        [2, 15000, 0, 0, 0, 0, 0, 0], [3, 30000, 1, "https://example.com/x.jpg", 0, 0, 0, 0]]],
            ["072", 1, [[4, 1500, 3, "scan:../evil.jpg", 1400, 0, 0, 1]]],
        ]],
        ["RD/KP01", ["", "", ""], [["001", 3, [[5, 50, 1, 0, 0, 0, 0]]]]],
    ],
    "kr": [
        ["RC04", ["", "", ""], [["*K025", 2, [[4, 28000, 5, 0, 27000, 0, 0]]], ["001", 0, [[5, 0, 0, 0, 0, 0, 0]]]]],
    ],
}
MARKET = {
    "jp": [["YAC1", "Original Artwork Collection", "2026-08-09", "side", 30, [], "オリジナルアートワークコレクション"],
           ["RD/KP01", "Deck Modification Pack: Fantastrike Mirage Impact!", "2020-04-04", "core", 50, [], ""]],
    "kr": [["RC04", "Rarity Collection Quarter Century Edition", "2023-10-01", "side", 80, [], "", None]],
}


class Build(unittest.TestCase):
    def setUp(self):
        self.out = build_ocg.build(json.loads(json.dumps(CARDS)), MARKET)
        c = self.out["cards"]
        self.rows = [{k: c[k][i] for k in c} for i in range(len(c["id"]))]

    def row(self, num, rarity):
        r = [x for x in self.rows if x["num"] == num and self.out["rarities"][x["rar"]] == rarity]
        self.assertEqual(len(r), 1, (num, rarity))
        return r[0]

    def price(self, r):
        p = self.out["prices"]
        return p["p"][p["id"].index(r["id"])] if r["id"] in p["id"] else None

    def test_every_printing_with_its_set(self):
        sets = self.out["sets"]
        self.assertEqual([s[1] for s in sets], ["Original Artwork Collection (Japanese)", "Rarity Collection Quarter Century Edition (Korean)"])
        self.assertEqual([s[2] for s in sets], ["YAC1", "RC04"])
        self.assertEqual([s[6] for s in sets], ["ja", "ko"])
        self.assertEqual(sets[0][3], "2026-08-09")
        self.assertEqual([s[4] for s in sets], [5, 2])
        # (Rush Duel: another game, left out)
        self.assertFalse(any(r["num"].startswith("RD/") for r in self.rows))
        self.assertNotIn("Sevens Road Magician", self.out["names"])

    def test_manga_style_versions_are_printings_of_their_own(self):
        rars = sorted(self.out["rarities"][r["rar"]] for r in self.rows if r["num"] == "YAC1-JP071")
        self.assertEqual(rars, ["Secret Rare (Manga Color)", "Secret Rare (Manga Monochrome)", "Ultra Rare (Manga Color)", "Ultra Rare (Manga Monochrome)"])
        ids = {r["id"] for r in self.rows}
        self.assertEqual(len(ids), len(self.rows))
        mono = self.row("YAC1-JP071", "Ultra Rare (Manga Monochrome)")
        self.assertEqual(self.out["names"][mono["name"]], "Dark Magician")
        self.assertEqual(self.out["ja"][mono["ja"]], "ブラック・マジシャン")

    def test_dollar_prices_and_how_they_changed(self):
        # (yen at 150 to the dollar; no price a month ago: none)
        self.assertEqual(self.price(self.row("YAC1-JP071", "Ultra Rare (Manga Monochrome)")), [0, 20.0, 20.0, 19.33, 18.67, None])
        self.assertEqual(self.price(self.row("YAC1-JP071", "Secret Rare (Manga Color)")), [0, 200.0, 200.0, None, None, None])
        # (Korean: won at 1400, under the Korean edition; another form of number kept whole)
        self.assertEqual(self.price(self.row("RC04-K025", "Secret Rare")), [1, 20.0, 20.0, 19.29, None, None])
        # (no price: none)
        self.assertIsNone(self.price(self.row("RC04-KR001", "Common")))
        self.assertEqual(self.out["editions"], ["Japanese", "Korean"])

    def test_the_shops_short_names_and_listings_that_dont_say(self):
        more = json.loads(json.dumps(CARDS))
        more["rar"] += ["Millennium Ultra Rare", "Mil-Ultra", "ScRRed", ""]
        u, short, red, unknown = 6, 7, 8, 9
        # (the shop's "Mil-Ultra" is the "Millennium Ultra Rare" Yugipedia lists: one printing, the shop's price and photo)
        more["jp"][0][2].append(["090", 0, [[u, 0, 0, 0, 0, 0, 0, 0], [short, 6000, 1, 555, 0, 0, 0, 0], [red, 9000, 1, 0, 0, 0, 0, 0]]])
        # (a Korean listing that doesn't say its rarity: left out when the card's rarities are known; kept when they aren't)
        more["kr"][0][2].append(["002", 1, [[4, 1400, 1, 0, 0, 0, 0], [unknown, 700, 2, 0, 0, 0, 0]]])
        more["kr"][0][2].append(["003", 1, [[unknown, 700, 2, 0, 0, 0, 0]]])
        out = build_ocg.build(more, MARKET)
        c = out["cards"]
        rows = [(c["num"][i], out["rarities"][c["rar"][i]], c["pic"][i]) for i in range(len(c["id"]))]
        self.assertIn(("YAC1-JP090", "Millennium Ultra Rare", "b:555"), rows)
        self.assertIn(("YAC1-JP090", "Secret Rare (Red)", ""), rows)
        self.assertEqual([r for r in rows if r[0] == "YAC1-JP090" and "Millennium" in r[1]], [("YAC1-JP090", "Millennium Ultra Rare", "b:555")])
        self.assertNotIn("Mil-Ultra", [r[1] for r in rows])
        self.assertEqual([r[1] for r in rows if r[0] == "RC04-KR002"], ["Secret Rare"])
        self.assertEqual([r[1] for r in rows if r[0] == "RC04-KR003"], [""])
        p = out["prices"]
        mil = c["id"][[i for i in range(len(c["id"])) if c["num"][i] == "YAC1-JP090" and out["rarities"][c["rar"][i]] == "Millennium Ultra Rare"][0]]
        self.assertEqual(p["p"][p["id"].index(mil)][1], 40.0)

    def test_photos(self):
        self.assertEqual(self.row("YAC1-JP071", "Ultra Rare (Manga Monochrome)")["pic"], "b:3586935")
        self.assertEqual(self.row("YAC1-JP071", "Ultra Rare (Manga Color)")["pic"], "s:YAC1-JP071-UR-Color.jpg")
        self.assertEqual(self.row("YAC1-JP071", "Secret Rare (Manga Monochrome)")["pic"], "")
        self.assertEqual(self.row("YAC1-JP071", "Secret Rare (Manga Color)")["pic"], "u:https://example.com/x.jpg")
        # (a scan's file name that isn't one: nothing)
        self.assertEqual(self.row("YAC1-JP072", "Secret Rare")["pic"], "")

    def test_the_same_id_night_to_night(self):
        again = build_ocg.build(json.loads(json.dumps(CARDS)), MARKET)
        self.assertEqual(again["cards"]["id"], self.out["cards"]["id"])
        # (another night's list, a card added before it: each printing keeps its id)
        more = json.loads(json.dumps(CARDS))
        more["jp"][0][2].insert(0, ["070", 3, [[5, 100, 1, 0, 0, 0, 0, -1]]])
        more["names"].append("x")
        later = build_ocg.build(more, MARKET)
        by = lambda o: {(n, o["rarities"][r]): i for i, n, r in zip(o["cards"]["id"], o["cards"]["num"], o["cards"]["rar"])}
        before, after = by(self.out), by(later)
        for k, v in before.items():
            self.assertEqual(after[k], v, k)
        # (far from TCGplayer's ids)
        self.assertTrue(all(i > 4_000_000_000_000 for i in self.out["cards"]["id"]))


class Files(unittest.TestCase):
    def test_written_next_to_the_rest_and_stamped(self):
        d = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, d)
        cards, market = os.path.join(d, "ocg-cards.js"), os.path.join(d, "ocg-market.js")
        open(cards, "w", encoding="utf-8").write("/* Card Vault */\nwindow.OCG_CARDS = " + json.dumps(CARDS, ensure_ascii=False) + ";\n")
        open(market, "w", encoding="utf-8").write("/* Card Vault */\nwindow.OCG_MARKET = " + json.dumps(MARKET, ensure_ascii=False) + ";\n")
        out = os.path.join(d, "data")
        os.makedirs(out)
        # (no card data to go with yet: nothing written)
        self.assertEqual(build_ocg.main(["x", cards, market, out]), 1)
        self.assertFalse(os.path.exists(os.path.join(out, "ocg.json")))
        with open(os.path.join(out, "version.json"), "w") as f:
            json.dump({"catalog": "a", "prices": "b"}, f)
        self.assertEqual(build_ocg.main(["x", cards, market, out]), 0)
        with open(os.path.join(out, "ocg.json"), encoding="utf-8") as f:
            data = json.load(f)
        with open(os.path.join(out, "ocg-prices.json"), encoding="utf-8") as f:
            prices = json.load(f)
        self.assertEqual(len(data["cards"]["id"]), 7)
        self.assertNotIn("prices", data)
        self.assertEqual(prices["editions"], ["Japanese", "Korean"])
        self.assertEqual(len(prices["prices"]["id"]), 6)
        with open(os.path.join(out, "version.json")) as f:
            v = json.load(f)
        self.assertEqual(v["catalog"], "a")
        self.assertEqual((len(v["ocg"]), len(v["ocgPrices"])), (12, 12))


if __name__ == "__main__":
    unittest.main()
