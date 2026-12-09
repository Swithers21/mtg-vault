"""Card Vault Wrapped: the year in cards, a screen at a time (the cards added and what the collection's worth, the top
addition and the rarest card, boxes opened and the best pull, master sets and checklists, the card you have most of,
the decks your cards make, the shop's year), then a picture of it to share; screens with nothing to say left out;
the banner on your cards in December and January, gone once seen or hidden; the years in Settings.
Run: python -m unittest discover -s next/tests
"""
import datetime
import struct
import unittest

from test_next import site, sync_playwright, GROUPS
import build_decks

# (rarities: 0 Common, 1 Ultra Rare, 2 Secret Rare, 3 Quarter Century Secret Rare; prices [edition, market, low, d1, d7, d30])
PRODUCTS = [
    [11, 0, "Pricey Card", "CORI-EN001", 2, [0, 80, 80, 80, 80, 80]],
    [12, 0, "Quarter Card", "CORI-EN002", 3, [0, 30, 30, 30, 30, 30]],
    [13, 0, "Common Card", "CORI-EN003", 0, [0, 1, 1, 1, 1, 1]],
    [14, 0, "Old Card", "CORI-EN004", 1, [0, 5, 5, 5, 5, 5]],
    [15, 0, "Wanted Card", "CORI-EN005", 0, [0, 2, 2, 2, 2, 2]],
    [16, 0, "Chaos Origins Booster Box", "", 4, [0, 90, 90, 90, 90, 90], 1],
]
RAW = {"generated": "2026-12-06T00:00:00Z", "names": ["Common Card", "Pricey Card", "Missing Card"],
       "formats": [["Goat", "TCG", "2005-04-01", 1, "GX", ""], ["Edison", "TCG", "2010-04-24", 1, "", ""]],
       "decks": [[0, "Common Deck", "Goat Champs", 1, "2026-10-01", "fl", "1", [0, 3, 1, 1], []],
                 [1, "Almost Deck", "Edison Cup", 2, "2026-09-01", "fl", "2", [0, 1, 2, 1], []]]}
ITEMS = [
    {"id": "a", "pid": 11, "qty": 1, "added": "2026-03-05T10:00:00Z"},
    {"id": "b", "pid": 12, "qty": 1, "added": "2026-06-01T10:00:00Z"},
    {"id": "c", "pid": 13, "qty": 4, "added": "2026-07-01T10:00:00Z"},
    {"id": "d", "pid": 14, "qty": 2, "added": "2025-11-01T10:00:00Z"},                  # (last year's)
    {"id": "e", "pid": 13, "qty": 2, "added": "2026-08-01T10:00:00Z", "stock": True},  # (for the shop)
]
SALES = [
    {"id": "s1", "date": "2026-04-10", "pid": 14, "name": "Old Card", "qty": 2, "price": 6, "fees": 1, "cost": 2, "channel": "eBay"},
    {"id": "s2", "date": "2026-09-02", "pid": 11, "name": "Pricey Card", "qty": 1, "price": 75, "fees": 10, "cost": 40, "channel": "TCGplayer"},
    {"id": "s3", "date": "2025-12-30", "pid": 13, "name": "Common Card", "qty": 1, "price": 1, "fees": 0, "cost": 0, "channel": "In person"},
]
BREAK = {"id": "b1", "pid": 16, "name": "Chaos Origins Booster Box", "packsIn": 24, "opened": 24, "paid": 100, "mode": "all", "started": "2026-05-01T10:00:00Z",
         "done": "2026-05-01T12:00:00Z", "pulls": [{"id": "p1", "pid": 11, "ed": "1st Edition", "qty": 1, "pack": 1}, {"id": "p2", "pid": 12, "ed": "1st Edition", "qty": 1, "pack": 2}]}
LISTS = [{"id": "c1", "kind": "custom", "name": "Chibi art cards", "pids": [11, 12, 15], "added": "2026-01-02"},
         {"id": "c2", "kind": "custom", "name": "Done list", "pids": [13], "added": "2026-01-02"}]


@unittest.skipIf(sync_playwright is None, "Playwright isn't installed")
class Wrapped(unittest.TestCase):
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

    def open(self, hash_="#/wrapped/2026", when=datetime.datetime(2026, 12, 7, 12, 0), data=True):
        ctx = self.browser.new_context(viewport={"width": 390, "height": 844}, accept_downloads=True)
        self.addCleanup(ctx.close)
        ctx.route("https://tcgplayer-cdn.tcgplayer.com/**", lambda r: r.fulfill(status=404, body=""))
        page = ctx.new_page()
        page.clock.set_fixed_time(when)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        self.addCleanup(lambda: self.assertEqual(errors, []))
        page.goto(self.url + "#/settings")          # (not your cards: they'd note today's value)
        page.wait_for_function("window.cvn && window.cvn.data.info.ready && window.cvn.store.db.loaded", timeout=15000)
        if data:
            recs = [dict({"ed": "1st Edition", "cond": "NM", "paid": None, "place": "", "stock": False, "note": ""}, **x) for x in ITEMS]
            page.evaluate("""([items, sales, brk, lists]) => { const s = window.cvn.store; s.put('items', items); s.put('sales', sales); s.put('breaks', brk); s.put('lists', lists);
              s.takeInWorth({'2026-03-05': 100, '2026-11-30': 150, '2025-12-31': 20}); }""", [recs, SALES, BREAK, LISTS])
        page.evaluate("h => { location.hash = h; }", hash_)
        return page

    def slide(self, page):
        return " ".join(page.inner_text(".wrap-slide").split())

    def next(self, page):
        before = page.inner_text(".wrap-count")
        page.locator(".wrap-nav .wrap-btn").last.click()
        page.wait_for_function("b => document.querySelector('.wrap-count').textContent !== b", arg=before)

    def test_the_year(self):
        page = self.open()
        page.wait_for_selector(".wrap-at-intro", timeout=15000)
        self.assertEqual(page.inner_text(".wrap-count"), "1 of 10")
        self.assertEqual(self.slide(page), "Card Vault Wrapped 2026 Your year in cards Since you started Card Vault on March 5. Tap to go on")
        self.next(page)
        # (this year's cards: 1 + 1 + 4 + 2 for the shop; the collection without the shop's)
        self.assertEqual(self.slide(page), "You added 8 cards 3 different printings, 2 cards of them for the shop. Your collection is worth $124.00 +$50.00 since March 5")
        self.next(page)
        self.assertIn("Your top addition", self.slide(page))
        self.assertIn("Pricey Card CORI-EN001 · Secret Rare · worth $80.00", self.slide(page))
        self.next(page)
        self.assertIn("Your rarest card", self.slide(page))
        self.assertIn("Quarter Card A Quarter Century Secret Rare, CORI-EN002.", self.slide(page))
        self.next(page)
        self.assertIn("You opened 1 box or pack 24 packs, 2 cards pulled.", self.slide(page))
        self.assertIn("Your best opening Chaos Origins Booster Box $110.00 pulled, +$10.00 on what you paid", self.slide(page))
        self.assertIn("Best pull Pricey Card Secret · $80.00", self.slide(page))
        self.next(page)
        self.assertIn("Master sets and checklists 1 finished Done list.", self.slide(page))
        self.assertIn("Chibi art cards 2 of 3", self.slide(page))
        self.next(page)
        self.assertTrue(self.slide(page).endswith("4 copies of Common Card"))
        self.next(page)
        self.assertIn("From your cards alone 1 tournament deck you could build", self.slide(page))
        self.assertIn("Next closest Almost Deck Edison · 1 of 2 cards", self.slide(page))
        self.next(page)
        self.assertEqual(self.slide(page), "Withering TCG 3 cards sold In sales $87.00 Profit $32.00 Best sale: Pricey Card for $75.00. Best month: September.")
        self.next(page)
        summary = [" ".join(t.split()) for t in page.locator(".wrap-summary div").all_inner_texts()]
        self.assertEqual(summary, ["Cards added 8", "Collection worth $124.00", "Top addition Pricey Card", "Boxes and packs opened 1", "Best pull Pricey Card",
                                   "Master sets finished 1", "Most copies 4 × Common Card", "Decks you could build 1", "Cards sold 3"])
        self.assertTrue(page.locator(".wrap-nav .wrap-btn").last.is_disabled())
        # the picture: story-sized, to save (or share, where the phone offers it)
        with page.expect_download() as d:
            page.click(".wrap-share-btn")
        self.assertEqual(d.value.suggested_filename, "Card Vault Wrapped 2026.png")
        with open(d.value.path(), "rb") as f:
            png = f.read(32)
        self.assertEqual(png[:8], b"\x89PNG\r\n\x1a\n")
        self.assertEqual(struct.unpack(">II", png[16:24]), (1080, 1920))
        # back a screen, by tapping its left side; and closed
        box = page.locator(".wrap-slide").bounding_box()
        page.mouse.click(box["x"] + 20, box["y"] + box["height"] - 30)
        self.assertEqual(page.inner_text(".wrap-count"), "9 of 10")
        page.click(".wrap-close")                          # (back where you came from: Settings, here)
        page.wait_for_function("!location.hash.startsWith('#/wrapped')")
        self.assertEqual(page.locator(".wrapped").count(), 0)

    def test_a_quiet_year(self):
        # (a year with no cards added, nothing opened or sold: what you have now, and the closing screen)
        page = self.open("#/wrapped/2024")
        page.wait_for_selector(".wrap-at-intro", timeout=15000)
        page.wait_for_function("document.querySelector('.wrap-count').textContent.endsWith(' of 6')")
        titles = []
        for _ in range(5):
            self.next(page)
            titles.append(page.evaluate("document.querySelector('.wrap-slide').className.split(' ')[1]"))
        self.assertEqual(titles, ["wrap-at-collection", "wrap-at-sets", "wrap-at-most", "wrap-at-decks", "wrap-at-share"])
        self.assertNotIn("Cards added", page.inner_text(".wrap-summary"))

    def test_the_banner(self):
        page = self.open("#/cards")
        page.wait_for_selector(".wrap-banner")
        self.assertEqual(" ".join(page.inner_text(".wrap-banner").split()), "2026 Your year in cards is ready Card Vault Wrapped")
        page.click(".wrap-banner a")
        page.wait_for_selector(".wrap-at-intro", timeout=15000)
        page.click(".wrap-close")
        page.wait_for_selector(".worth-value")
        self.assertEqual(page.locator(".wrap-banner").count(), 0)          # (seen)
        # (in January, last year's; hidden with its X)
        jan = self.open("#/cards", when=datetime.datetime(2027, 1, 10, 12, 0))
        jan.wait_for_selector(".wrap-banner")
        self.assertIn("2026", jan.inner_text(".wrap-banner"))
        jan.click(".wrap-banner .icon-btn")
        self.assertEqual(jan.locator(".wrap-banner").count(), 0)
        jan.reload()
        jan.wait_for_selector(".worth-value")
        self.assertEqual(jan.locator(".wrap-banner").count(), 0)
        # (not in the rest of the year)
        june = self.open("#/cards", when=datetime.datetime(2026, 6, 10, 12, 0))
        june.wait_for_selector(".worth-value")
        self.assertEqual(june.locator(".wrap-banner").count(), 0)

    def test_settings(self):
        page = self.open("#/settings")
        page.wait_for_selector("text=Card Vault Wrapped")
        self.assertEqual(page.locator("a.btn", has_text="in cards").all_inner_texts(), ["Your 2026 in cards", "Your 2025 in cards"])


if __name__ == "__main__":
    unittest.main()
