"""The nightly data builders, on made-up data: card numbers ("DSK-107"), tokens, a set's extras, TCGplayer's undated
ongoing collections; Japanese printings from Scryfall's rows; tournament decks named by archetype rules; and a pasted
deck list read the way the app reads it.  Run: python -m unittest discover -s tests
"""
import json
import os
import shutil
import tempfile
import unittest

from harness import build_data, build_ja, build_decks, tcg_data, JA_CARDS, JA_SETS


class CardNumbers(unittest.TestCase):
    def test_numbers_get_their_set(self):
        n = build_data.card_number
        self.assertEqual(n("0107", "DSK"), "DSK-107")
        self.assertEqual(n("107/281", "DMU"), "DMU-107")
        self.assertEqual(n("220p", "PPDSK"), "PPDSK-220p")
        self.assertEqual(n("12", "DSK", token=True), "TDSK-12")
        self.assertEqual(n("1 // 18", "DSK", token=True), "TDSK-1")
        self.assertEqual(n("DOM-123", "LIST"), "DOM-123")
        self.assertEqual(n("5", "A:DSC"), "ADSC-5")
        self.assertEqual(n("", "DSK"), "")
        self.assertEqual(n("12", ""), "12")

    def test_catalog(self):
        cat, prices = build_data.build(tcg_data())
        c = cat["cards"]
        row = {pid: i for i, pid in enumerate(c["id"])}
        self.assertEqual(c["num"][row[1004]], "DSK-107")
        self.assertEqual(c["num"][row[1401]], "DMU-107")
        self.assertEqual(c["kind"][row[1005]] & 3, 2, "a token")
        self.assertEqual(c["num"][row[1005]], "TDSK-12")
        self.assertEqual(c["kind"][row[1006]] & 3, 1, "sealed")
        self.assertEqual(c["kind"][row[1004]] & 3, 0, "a card")
        self.assertEqual(prices["editions"], ["Normal", "Foil"])
        # (newest set first, and a set before its own extras on the same day)
        names = [s[1] for s in cat["sets"]]
        self.assertLess(names.index("Duskmourn: House of Horror"), names.index("Commander: Duskmourn: House of Horror"))
        self.assertEqual(names[-1], "Dominaria United")

    def test_extras(self):
        groups = [[1, "Duskmourn: House of Horror", "DSK", "2024-09-27"], [2, "Commander: Duskmourn: House of Horror", "DSC", "2024-09-27"],
                  [3, "Promo Pack: Duskmourn: House of Horror", "PPDSK", "2024-09-27"], [4, "Art Series: Duskmourn: House of Horror", "ASDSK", "2024-09-27"],
                  [5, "Archenemy: Duskmourn", "A:DSC", "2024-09-27"], [6, "Star Trek", "TRK", "2026-11-13"], [7, "Star Trek: Stardates", "SDS", "2026-11-13"],
                  [8, "Commander: Star Trek", "TRC", "2026-11-13"], [9, "Commander: Bloomburrow", "BLC", "2024-08-02"], [10, "Bloomburrow", "BLB", "2024-08-02"],
                  [11, "Commander 2013", "C13", "2013-11-01"]]
        links = build_data.links(groups)
        self.assertEqual(links["1"], [2, 3, 4, 5])
        self.assertEqual(links["6"], [7, 8], "the Commander decks go with Star Trek, not with Star Trek: Stardates")
        self.assertEqual(links["10"], [9])
        self.assertNotIn("11", links)

    def test_ongoing_collections_go_undated(self):
        groups = [[i, "Promos %d" % i, "P%d" % i, "2026-12-08"] for i in range(12)] + [[99, "Duskmourn", "DSK", "2024-09-27"]]
        out = build_data.undate_evergreen(groups)
        self.assertTrue(all(g[3] == "" for g in out[:12]))
        self.assertEqual(out[-1][3], "2024-09-27")

    def test_written_files(self):
        d = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, d)
        cat, prices = build_data.build(tcg_data())
        v = build_data.write(d, cat, prices)
        self.assertTrue(v["catalog"] and v["prices"])
        self.assertEqual(json.load(open(os.path.join(d, "version.json")))["catalog"], v["catalog"])


class Japanese(unittest.TestCase):
    def test_printings(self):
        cat, by_num = build_ja.build_catalog(JA_CARDS, JA_SETS, set())
        self.assertEqual(len(cat["sets"]), 1, "Duskmourn's tokens go in its Japanese set")
        self.assertEqual(cat["sets"][0][1], "Duskmourn: House of Horror (Japanese)")
        self.assertEqual(cat["sets"][0][6], "ja")
        nums = sorted(cat["cards"]["num"])
        self.assertEqual(nums, ["DSK-107", "DSK-220", "TDSK-12"])
        k = cat["cards"]["num"].index("TDSK-12")
        self.assertEqual(cat["rarities"][cat["cards"]["rar"][k]], "Token")
        self.assertEqual(cat["cards"]["pic"][k], "", "no picture: one with a placeholder scan isn't kept")
        i = cat["cards"]["num"].index("DSK-220")
        self.assertEqual(cat["ja"][cat["cards"]["ja"][i]], "悪夢の災い魔、海東")
        self.assertTrue(cat["cards"]["pic"][i].startswith("f:0d3c6a5e-1111"))
        self.assertEqual(cat["cards"]["fin"][i], "nf")
        self.assertIn(("dsk", "220"), by_num)

    def test_ids_are_steady_and_never_tcgplayers(self):
        a, _ = build_ja.build_catalog(JA_CARDS, JA_SETS, set())
        b, _ = build_ja.build_catalog(list(reversed(JA_CARDS)), JA_SETS, set())
        self.assertEqual(sorted(a["cards"]["id"]), sorted(b["cards"]["id"]))
        self.assertTrue(all(x > 1e12 for x in a["cards"]["id"]))
        self.assertTrue(all(x >= build_ja.SET_BASE for x in [s[0] for s in a["sets"]]))

    def test_tcgplayers_own_japanese_printings_stay_tcgplayers(self):
        rows = JA_CARDS + [["0d3c6a5e-4444-4a2b-8c3d-000000000004", "war", "1★", "Ajani", "アジャニ", "uncommon", "nf", 1, 188998, "2019-05-03"]]
        cat, _ = build_ja.build_catalog(rows, dict(JA_SETS, war=["War of the Spark", "2019-05-03", "expansion", "", 0]), {188998})
        self.assertEqual(cat["tcg"], [188998])
        self.assertNotIn("WAR-1★", cat["cards"]["num"])

    def test_snapshots(self):
        from datetime import date, timedelta
        d = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, d)
        day = date(2026, 12, 1)
        build_ja.snapshots(d, day - timedelta(7), {"1:0": 4.0})
        build_ja.snapshots(d, day - timedelta(1), {"1:0": 5.0})
        before, picked = build_ja.snapshots(d, day, {"1:0": 6.0})
        self.assertEqual(before["d1"].get("1:0"), 5.0)
        self.assertEqual(before["d7"].get("1:0"), 4.0)
        self.assertEqual(picked["d1"], "2026-11-30")


class Decks(unittest.TestCase):
    def setUp(self):
        self.root = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.root)
        fmt = os.path.join(self.root, "fd", "Formats")
        os.makedirs(os.path.join(fmt, "Modern", "Archetypes"))
        os.makedirs(os.path.join(fmt, "Modern", "Fallbacks"))
        with open(os.path.join(fmt, "card_colors.json"), "w") as f:
            json.dump({"Lands": [{"Name": "Mountain", "Color": "R"}], "NonLands": [{"Name": "Lightning Bolt", "Color": "R"}, {"Name": "Ragavan, Nimble Pilferer", "Color": "R"},
                       {"Name": "Counterspell", "Color": "U"}, {"Name": "Ornithopter", "Color": ""}]}, f)
        with open(os.path.join(fmt, "Modern", "color_overrides.json"), "w") as f:
            f.write('{"Lands": [], "NonLands": null}')
        # (written the way MTGOFormatData's lenient reader allows: a comma before the closing bracket)
        with open(os.path.join(fmt, "Modern", "Archetypes", "Burn.json"), "w") as f:
            f.write('{"Name": "Burn", "IncludeColorInName": false, "Conditions": [{"Type": "InMainboard", "Cards": ["Lightning Bolt"]},'
                    ' {"Type": "DoesNotContain", "Cards": ["Ragavan, Nimble Pilferer"]},], "Variants": []}')
        with open(os.path.join(fmt, "Modern", "Archetypes", "Prowess.json"), "w") as f:
            json.dump({"Name": "Prowess", "IncludeColorInName": True, "Conditions": [{"Type": "InMainboard", "Cards": ["Lightning Bolt", "Ragavan, Nimble Pilferer"]}],
                       "Variants": [{"Name": "RagavanProwess", "IncludeColorInName": True, "Conditions": [{"Type": "InSideboard", "Cards": ["Counterspell"]}]}]}, f)
        with open(os.path.join(fmt, "Modern", "Fallbacks", "Affinity.json"), "w") as f:
            json.dump({"Name": "Artifacts", "IncludeColorInName": False, "CommonCards": ["Ornithopter"]}, f)
        ev = os.path.join(self.root, "cache", "Tournaments", "mtgo.com_limited_data", "2026", "11", "30")
        os.makedirs(ev)
        deck = lambda main, side=(), res="1st Place", who="a": {"Player": who, "Result": res, "AnchorUri": "https://www.mtgo.com/decklist/modern-challenge-32-2026-11-30#deck_" + who,
                                                                  "Mainboard": [{"Count": c, "CardName": n} for n, c in main], "Sideboard": [{"Count": c, "CardName": n} for n, c in side]}
        with open(os.path.join(ev, "modern-challenge-32-2026-11-3012345.json"), "w") as f:
            json.dump({"Tournament": {"Date": "2026-11-30", "Name": "Modern Challenge 32", "Formats": "Modern"}, "Decks": [
                deck([("Lightning Bolt", 4), ("Mountain", 56)]),
                deck([("Lightning Bolt", 4), ("Ragavan, Nimble Pilferer", 4), ("Mountain", 52)], [("Counterspell", 2)], "2nd Place", "b"),
                deck([("Ornithopter", 4), ("Mountain", 56)], (), "3rd Place", "c"),
                deck([("Lightning Bolt", 4), ("Mountain", 56)], (), "9th Place", "d"),       # (out of the top 8)
                deck([("Lightning Bolt", 4), ("Mountain", 56)], (), "4th Place", "e")]}, f)   # (the same list again)
        with open(os.path.join(ev, "modern-league-2026-11-30999.json"), "w") as f:            # (a league: left out)
            json.dump({"Tournament": {"Date": "2026-11-30", "Name": "Modern League", "Formats": "Modern"}, "Decks": [deck([("Counterspell", 4), ("Mountain", 56)])]}, f)

    def test_archetypes(self):
        from datetime import date
        data = build_decks.build(os.path.join(self.root, "cache"), os.path.join(self.root, "fd"), 30, today=date(2026, 12, 2))
        self.assertEqual([f[0] for f in data["formats"]], ["Modern"])
        types = [d[1] for d in data["decks"]]
        self.assertEqual(types, ["Burn", "Mono-Red Ragavan Prowess", "Artifacts"])
        d = data["decks"][1]
        self.assertEqual((d[2], d[3], d[5]), ("Modern Challenge 32", 2, "mtgo"))
        self.assertEqual(d[6], "modern-challenge-32-2026-11-30#deck_b")
        self.assertEqual([data["names"][i] for i in d[8][0::2]], ["Counterspell"])

    def test_old_events_left_out(self):
        from datetime import date
        data = build_decks.build(os.path.join(self.root, "cache"), os.path.join(self.root, "fd"), 30, today=date(2027, 2, 1))
        self.assertEqual(data["decks"], [])


if __name__ == "__main__":
    unittest.main()
