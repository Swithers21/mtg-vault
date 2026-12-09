"""Decks: every format's tournament decks (decks.json, from the nightly format-decks.js) held against your cards. The
lists' builder; every deck by format, and the format picker; what you can build, the fewest cards away first; your
shop's stock counted or not, graded copies never; a deck's page with what's missing, what it costs, the whole list,
the missing cards onto your want list, the list copied; names matched across spellings ("K9-ØØ Lupis"); and on a
card's page, the decks it's played in.
Run: python -m unittest discover -s next/tests
"""
import json
import os
import tempfile
import unittest

from test_next import site, sync_playwright, price, GROUPS
import build_decks

PRODUCTS = [
    [11, 0, "Magician of Dark Chaos (Secret Rare)", "CORI-EN027", 2, price(60)],
    [12, 0, "Magician of Dark Chaos", "CORI-EN027", 1, price(10) + price(4, ed=1)],   # (the cheapest copy: $4 Unlimited)
    [13, 0, "Chaos Dragon", "CORI-EN001", 0, price(0.5)],
    [14, 0, "Chaos Dragon (Quarter Century Secret Rare)", "CORI-EN001", 3, price(30)],
    [15, 0, "Dark Spell", "CORI-EN002", 0, price(0.4)],
    [16, 0, "Chaos Origins Booster Box", "", 4, price(90), 1],
    [21, 1, "Other Card", "SOME-EN001", 0, price(2)],
    [22, 1, "K9-00 Lupis", "SOME-EN002", 1, price(2.5)],
    [23, 1, "Evil Twin Ki-sikil", "SOME-EN003", 0, price(1.25)],
    [24, 1, "Lonely Card", "SOME-EN004", 0, price(0.1)],
    [25, 1, "Chaos Dragon (Alternate Art)", "SOME-EN005", 0, price(5)],      # (a card of its own here; the same card in a deck)
]
# format-decks.js's layout (format_decks.py): names, formats [name, kind, date, popular, era, source], decks [format,
# type, event, place, date, source, ref, main (name, count, ...), extra]
RAW = {"v": 1, "generated": "2026-12-06T02:44:03+00:00",
       "names": ["Magician of Dark Chaos", "Chaos Dragon", "K9-ØØ Lupis", "Dark Spell", "Other Card", "Not Out Here", "Evil★Twin Ki-sikil", "Unused",
                 "Ghost A", "Ghost B", "Ghost C"],
       "formats": [["Advanced", "TCG", "", 1, "", "YGOPRODeck"], ["Goat", "TCG", "2005-04-01", 1, "GX", "Format Library"],
                   ["OCG", "OCG", "", 0, "", "YGOPRODeck"], ["Edison", "TCG", "2010-04-24", 1, "5D's", "Format Library"], ["Nobody", "TCG", "", 0, "", ""]],
       "decks": [
           [0, "Chaos Deck", "YCS Lima", "Top 8", "2026-11-28", "ypd", "chaos-deck-501", [0, 3, 1, 2], [2, 1]],
           [1, "Spell Deck", "Goat Champs", 1, "2026-10-01", "fl", "601", [3, 1, 4, 1], []],
           [2, "Foreign Deck", "YCSJ", "Winner", "2026-11-20", "ypd", "foreign-701", [3, 1, 5, 2], []],
           [3, "Twin Deck", "Edison Cup", 2, "2026-09-01", "fl", "801", [6, 2, 0, 1], []],
           [3, "Twin Deck", "Edison Cup 2", 3, "2026-09-08", "fl", "802", [6, 2, 0, 1], []],      # (the same list again: once)
           [1, "Spell Deck", "Goat Locals", 4, "2026-09-02", "fl", "602", [3, 1, 4, 1, 1, 1], []],  # (a second Spell Deck list)
           # (further off: 18 of 40 yours, 22 away; and none of 18, 18 away: the most of it yours first)
           [3, "Wide Deck", "Edison Cup", 9, "2026-09-01", "fl", "803", [1, 9, 3, 9, 8, 9, 9, 9, 10, 4], []],
           [3, "Narrow Deck", "Edison Cup", 10, "2026-09-01", "fl", "804", [6, 9, 2, 9], []],
           [9, "No Such Format", "", "", "", "fl", "999", [0, 1], []],
           [0, "Empty", "", "", "", "ypd", "x", [], []],
       ]}
# your cards: Magician of Dark Chaos 2 (two printings) and a graded one (not counted), Chaos Dragon 12, Dark Spell 9,
# Other Card 1 in the shop's stock
ITEMS = [
    {"id": "i1", "pid": 11, "qty": 1}, {"id": "i2", "pid": 12, "qty": 1}, {"id": "i3", "pid": 14, "qty": 2},
    {"id": "i4", "pid": 15, "qty": 1}, {"id": "i5", "pid": 21, "qty": 1, "stock": True},
    {"id": "i6", "pid": 11, "qty": 1, "grade": {"co": "PSA", "g": "10", "cert": ""}},
    {"id": "i7", "pid": 13, "qty": 9}, {"id": "i8", "pid": 15, "qty": 8}, {"id": "i9", "pid": 25, "qty": 1},
]


class Builder(unittest.TestCase):
    def test_lists(self):
        d = build_decks.build(RAW)
        self.assertEqual([f[0] for f in d["formats"]], ["Advanced", "Goat", "OCG", "Edison"])    # (formats with decks, in order of their decks)
        self.assertEqual([x[1] for x in d["decks"]], ["Chaos Deck", "Spell Deck", "Foreign Deck", "Twin Deck", "Spell Deck", "Wide Deck", "Narrow Deck"])
        self.assertNotIn("Unused", d["names"])
        # (the cards by name, numbered again without the unused one)
        chaos = d["decks"][0]
        self.assertEqual([d["names"][n] for n in chaos[7][0::2]], ["Magician of Dark Chaos", "Chaos Dragon"])
        self.assertEqual([d["names"][n] for n in chaos[8][0::2]], ["K9-ØØ Lupis"])
        self.assertEqual(chaos[3], "Top 8")
        self.assertEqual(d["decks"][1][3], 1)

    def test_written_with_its_fingerprint(self):
        out = tempfile.mkdtemp()
        js = os.path.join(out, "format-decks.js")
        with open(js, "w", encoding="utf-8") as f:
            f.write("/* Card Vault */\nwindow.FORMAT_DECKS = " + json.dumps(RAW, ensure_ascii=False) + ";\n")
        self.assertEqual(build_decks.main(["x", js, out]), 1)            # (no card data there yet: waits)
        with open(os.path.join(out, "version.json"), "w") as f:
            json.dump({"format": 1, "catalog": "a", "prices": "b"}, f)
        self.assertEqual(build_decks.main(["x", js, out]), 0)
        with open(os.path.join(out, "version.json")) as f:
            v = json.load(f)
        self.assertEqual((v["catalog"], v["prices"], len(v["decks"])), ("a", "b", 12))
        with open(os.path.join(out, "decks.json"), encoding="utf-8") as f:
            self.assertEqual(len(json.load(f)["decks"]), 7)


@unittest.skipIf(sync_playwright is None, "Playwright isn't installed")
class Decks(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.url, cls.stop = site(PRODUCTS, GROUPS, decks=build_decks.build(RAW))
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch()

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()
        cls.stop()

    def open(self, hash_, wants=(), width=390):
        ctx = self.browser.new_context(viewport={"width": width, "height": 844})
        self.addCleanup(ctx.close)
        ctx.route("https://tcgplayer-cdn.tcgplayer.com/**", lambda r: r.fulfill(status=404, body=""))
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        self.addCleanup(lambda: self.assertEqual(errors, []))
        page.goto(self.url)
        page.wait_for_function("window.cvn && window.cvn.data.info.ready && window.cvn.store.db.loaded", timeout=15000)
        recs = [dict({"ed": "1st Edition", "cond": "NM", "paid": None, "place": "", "stock": False, "note": "", "added": "2026-12-01"}, **x) for x in ITEMS]
        page.evaluate("recs => window.cvn.store.put('items', recs)", recs)
        if wants:
            page.evaluate("ws => window.cvn.store.put('wants', ws)", list(wants))
        page.evaluate("h => { location.hash = h; }", hash_)
        return page

    def rows(self, page, section=None):
        sel = ".deck-row .row-title"
        return page.locator(sel).all_inner_texts()

    def band(self, page, title):
        """The deck names under a heading of what you can build."""
        return page.evaluate("""t => { const h = [...document.querySelectorAll('.section-h h2')].find(x => x.textContent === t);
          if (!h) return null; const rows = h.parentElement.nextElementSibling.matches('.rows') ? h.parentElement.nextElementSibling : h.parentElement.nextElementSibling.nextElementSibling;
          return [...rows.querySelectorAll('.deck-row')].map(r => r.querySelector('.row-title').textContent + ' ' + r.querySelector('.deck-n').textContent + ' ' + r.querySelector('.deck-cost').textContent); }""", title)

    def test_what_you_can_build(self):
        page = self.open("#/decks/build")
        page.wait_for_selector(".deck-facts")
        self.assertEqual(page.locator(".tab[aria-current=page]").inner_text(), "Decks")
        self.assertEqual(self.band(page, "Ready to build"), ["Spell Deck 2/2 Ready to build"])
        # (missing 2 each: the cheapest to finish first; one with cards not printed in English last)
        self.assertEqual(self.band(page, "5 cards or fewer away"), ["Twin Deck 1/3 $2.50 to finish", "Chaos Deck 4/6 $6.50 to finish", "Foreign Deck 1/3 2 not in English"])
        self.assertEqual(self.band(page, "Further off"), ["Wide Deck 18/40 22 not in English", "Narrow Deck 0/18 $33.75 to finish"])
        facts = page.inner_text(".deck-facts")
        self.assertIn("1\ndeck you can build now", facts)
        self.assertIn("3\n5 cards or fewer away", facts)
        self.assertIn("100%\nyour closest: Spell Deck", facts)
        # (each deck type once: Spell Deck's closer list, and how many lists it has)
        self.assertIn("Goat · Goat Champs · 1st · 2 lists", page.locator(".deck-row", has_text="Spell Deck").inner_text())
        # without the shop's stock, Other Card isn't yours: Spell Deck is a card away
        page.locator(".deck-foot .link", has_text="Leave out shop stock").click()
        page.wait_for_function("!document.body.innerText.includes('Ready to build\\n')")
        self.assertIsNone(self.band(page, "Ready to build"))
        self.assertIn("Spell Deck 1/2 $2.00 to finish", self.band(page, "5 cards or fewer away"))
        self.assertIn("Count shop stock too", page.inner_text(".deck-foot"))
        page.reload()
        page.wait_for_selector(".deck-facts")
        self.assertIn("Spell Deck 1/2 $2.00 to finish", self.band(page, "5 cards or fewer away"))   # (kept)
        # one format, and a search
        page.click(".format-pick")
        page.locator(".format-sheet .format-row", has_text="Advanced").click()
        page.wait_for_function("document.querySelectorAll('.deck-row').length === 1")
        self.assertEqual(self.band(page, "5 cards or fewer away"), ["Chaos Deck 4/6 $6.50 to finish"])
        self.assertIn("YCS Lima · Top 8", page.inner_text(".deck-row"))       # (no format name: it's the one picked)

    def test_every_deck_by_format(self):
        page = self.open("#/decks/all")
        page.wait_for_selector(".format-row")
        heads = page.locator(".section-h h2").all_inner_texts()
        self.assertEqual(heads, ["Today's formats", "Popular retro formats"])
        self.assertEqual([t.split("\n")[0] for t in page.locator(".format-row").all_inner_texts()], ["Advanced", "OCG", "Edison", "Goat"])   # (retro: newest first)
        goat = page.locator(".format-row", has_text="Goat").inner_text()
        self.assertIn("TCG · From Apr 2005 · GX era", goat)
        self.assertIn("2 decks", goat)
        self.assertIn("Up to 100% yours", goat)
        page.locator(".format-row", has_text="Goat").click()
        page.wait_for_selector(".deck-row")
        self.assertEqual(page.inner_text(".format-pick"), "Goat")
        self.assertEqual(self.rows(page), ["Spell Deck", "Spell Deck"])            # (the best placed first)
        self.assertIn("Goat Champs · 1st", page.locator(".deck-row").first.inner_text())
        self.assertIn("Goat Locals · 4th", page.locator(".deck-row").nth(1).inner_text())
        page.reload()
        page.wait_for_selector(".deck-row")
        self.assertEqual(page.inner_text(".format-pick"), "Goat")                 # (kept on this device)
        # the picker: a search, then every format again
        page.click(".format-pick")
        page.fill(".format-sheet input", "edi")
        self.assertEqual([t.split("\n")[0] for t in page.locator(".format-sheet .format-row").all_inner_texts()], ["Edison"])
        page.fill(".format-sheet input", "")
        page.locator(".format-sheet .format-row", has_text="Every format").click()
        page.wait_for_selector(".format-row >> text=Advanced")
        # a search through every format's decks
        page.fill(".deck-tools input", "twin")
        page.wait_for_function("document.querySelectorAll('.deck-row').length === 1")
        self.assertEqual(self.rows(page), ["Twin Deck"])
        self.assertIn("Edison · Edison Cup · 2nd", page.inner_text(".deck-row"))
        self.assertEqual(page.locator(".section-h h2").all_inner_texts(), ["Decks found"])

    def test_a_deck(self):
        page = self.open("#/deck/ypd-chaos-deck-501")
        page.wait_for_selector(".deck-have")
        self.assertEqual(page.inner_text(".top h1"), "Chaos Deck")
        self.assertEqual(page.inner_text(".deck-where"), "Advanced · YCS Lima · Top 8 · Nov 28, 2026")
        have = " ".join(page.inner_text(".deck-have").split())
        self.assertIn("4 of 6 cards are yours 67%", have)
        self.assertIn("Missing 2 cards, about $6.50 to finish at the cheapest copies.", have)
        self.assertEqual(page.get_attribute(".deck-have a.btn-quiet", "href"), "https://ygoprodeck.com/deck/chaos-deck-501")
        missing = page.locator(".rows .row").all_inner_texts()
        self.assertEqual(len(missing), 2)
        self.assertIn("Magician of Dark Chaos\nNeed 1 more (you have 2 of 3)", missing[0])    # (the graded copy isn't counted)
        self.assertIn("$4.00", missing[0])
        self.assertIn("K9-ØØ Lupis\nNeed 1", missing[1])                                    # (TCGplayer's "K9-00 Lupis")
        self.assertIn("$2.50", missing[1])
        self.assertEqual(page.get_attribute(".rows .row >> nth=0 >> a", "href"), "#/card/12")  # (the cheapest printing)
        self.assertEqual(page.locator(".section-h h2").all_inner_texts(), ["What you're missing", "Main Deck (5)", "Extra Deck (1)"])
        tiles = page.locator(".deck-tile").all_inner_texts()
        self.assertEqual([t.split("\n")[-1] for t in tiles], ["Have 2 of 3", "Have all 2", "Missing"])
        self.assertEqual(page.locator(".deck-tile.short").count(), 2)
        # onto the want list, both at once; then undone
        page.locator(".deck-have .btn-ink", has_text="Add what's missing to your want list").click()
        page.wait_for_function("window.cvn.store.db.wants.length === 2")
        wants = page.evaluate("window.cvn.store.db.wants.map(w => [w.pid, w.target, w.note]).sort()")
        self.assertEqual(wants, [[12, None, "For Chaos Deck (Advanced)"], [22, None, "For Chaos Deck (Advanced)"]])
        page.wait_for_selector(".deck-wanted")
        self.assertEqual(page.inner_text(".toast").split("\n")[0], "Added 2 cards to your want list")
        page.click(".toast button")
        page.wait_for_function("window.cvn.store.db.wants.length === 0")
        page.wait_for_selector(".deck-have .btn-ink")

    def test_want_list_skips_what_you_want_already(self):
        # (another printing of Magician of Dark Chaos is wanted already: just the Lupis)
        page = self.open("#/deck/ypd-chaos-deck-501", wants=[{"id": "w1", "pid": 11, "target": 50, "note": ""}])
        page.wait_for_selector(".deck-have .btn-ink >> text=Add 1 missing card to your want list")
        page.click(".deck-have .btn-ink")
        page.wait_for_function("window.cvn.store.db.wants.length === 2")
        self.assertEqual(page.evaluate("window.cvn.store.db.wants.map(w => w.pid).sort()"), [11, 22])

    def test_copy_and_foreign_cards(self):
        page = self.open("#/deck/ypd-foreign-701")
        page.context.grant_permissions(["clipboard-read", "clipboard-write"])
        page.wait_for_selector(".deck-have")
        self.assertIn("Missing 2 copies of one card. They aren't printed in English yet.", page.inner_text(".deck-have"))
        self.assertEqual(page.locator(".deck-have .btn-ink").count(), 0)              # (nothing there to want)
        self.assertIn("Not Out Here\nNot printed in English yet", page.inner_text(".rows"))
        page.locator(".btn", has_text="Copy the list").click()
        page.wait_for_selector(".toast >> text=Deck list copied")
        self.assertEqual(page.evaluate("navigator.clipboard.readText()"), "Foreign Deck (OCG, YCSJ, Winner)\n\nMain Deck (3)\n1 Dark Spell\n2 Not Out Here")
        # (a deck the lists don't have any more)
        page.evaluate("location.hash = '#/deck/fl-12345'")
        page.wait_for_selector("text=That deck isn't in the lists any more")

    def test_back_to_the_list(self):
        page = self.open("#/decks/build")
        page.wait_for_selector(".deck-row")
        page.locator(".deck-row", has_text="Chaos Deck").click()
        page.wait_for_selector(".deck-have")
        page.click(".top .back")
        page.wait_for_selector(".deck-facts")
        self.assertIn("/decks/build", page.url)
        # the tab remembers which view
        page.evaluate("location.hash = '#/cards'")
        page.wait_for_selector(".tab[aria-current=page] >> text=Cards")
        page.locator(".tab", has_text="Decks").click()
        page.wait_for_selector(".deck-facts")

    def in_decks(self, page):
        page.wait_for_selector(".in-decks-sum, .in-decks-none")
        return [" | ".join(t.split("\n")) for t in page.locator(".in-deck-row").all_inner_texts()]

    def test_on_a_cards_page(self):
        page = self.open("#/card/12")
        self.assertEqual(self.in_decks(page), ["Chaos Deck | Advanced · YCS Lima, Top 8 | ×3", "Twin Deck | Edison · Edison Cup, 2nd | ×1"])
        self.assertEqual(" ".join(page.inner_text(".in-decks-sum").split()),
                         "Played in 2 decks across 2 formats, 1 to 3 copies, most often 3. You have 2 copies (every printing); decks play up to 3.")
        # (more than any deck plays: every printing counted, the graded one not)
        page.evaluate("location.hash = '#/card/13'")
        page.wait_for_function("document.querySelectorAll('.in-deck-row').length === 3")
        self.assertEqual(self.in_decks(page), ["Chaos Deck | Advanced · YCS Lima, Top 8 | ×2", "Wide Deck | Edison · Edison Cup, 9th | ×9", "Spell Deck | Goat · Goat Locals, 4th | ×1"])
        self.assertIn("You have 12 copies (every printing), 3 more than any deck plays.", " ".join(page.inner_text(".in-decks-sum").split()))
        # (a deck type's lists together, to its best placed)
        page.evaluate("location.hash = '#/card/15'")
        page.wait_for_function("document.querySelectorAll('.in-deck-row').length === 3 && document.body.innerText.includes('Foreign Deck')")
        self.assertEqual(self.in_decks(page), ["Foreign Deck | OCG · YCSJ, Winner | ×1", "Wide Deck | Edison · Edison Cup, 9th | ×9", "Spell Deck | Goat · 2 lists | ×1"])
        self.assertEqual(page.get_attribute(".in-deck-row >> nth=2", "href"), "#/deck/fl-601")
        page.click(".in-deck-row >> nth=2")
        page.wait_for_selector(".deck-have")
        self.assertEqual(page.inner_text(".deck-where"), "Goat · Goat Champs · 1st · Oct 1, 2026")
        # a card no deck plays, and a sealed product (no section)
        page.evaluate("location.hash = '#/card/24'")
        page.wait_for_selector(".in-decks-none")
        self.assertEqual(page.inner_text(".in-decks-none"), "Not played in any of the 7 tournament decks in Decks.")
        page.evaluate("location.hash = '#/card/16'")
        page.wait_for_selector(".slab-name >> text=Chaos Origins Booster Box")
        page.wait_for_timeout(500)
        self.assertEqual(page.locator(".in-decks-sum, .in-decks-none").count(), 0)


@unittest.skipIf(sync_playwright is None, "Playwright isn't installed")
class NoDecksYet(unittest.TestCase):
    def test_message(self):
        url, stop = site(PRODUCTS, GROUPS)
        self.addCleanup(stop)
        with sync_playwright() as pw:
            b = pw.chromium.launch()
            page = b.new_page()
            page.goto(url + "#/decks")
            page.wait_for_selector("text=The deck lists aren't here yet", timeout=15000)
            b.close()


if __name__ == "__main__":
    unittest.main()
