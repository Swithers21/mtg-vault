"""The market: every set with its box and pack prices and its biggest chase card; a set's sealed products (packs,
boxes, a case: TCGplayer's own, else 12 boxes worked out) and its ten dearest cards, in order.
Run: python -m unittest discover -s next/tests
"""
import unittest

from test_next import site, sync_playwright, price

GROUPS = [[1, "Chaos Origins", "CORI", "2026-07-03"], [2, "Old Set", "OLD", "2002-03-08"], [3, "Promo Pack", "PRO", "2026-01-01"]]
# CORI: 12 cards (so the top ten leaves two out), a pack, a box, a tuck box; no case
CORI = [[100 + i, 0, "Card %d" % i, "CORI-EN%03d" % i, 0, price(i + 1.0, d7=i + 0.5)] for i in range(12)]
CORI += [[200, 0, "Chaos Origins Booster Box [1st Edition]", "", 4, price(87.06, 79.99, 88.27), 1],
         [201, 0, "Chaos Origins Booster Pack [1st Edition]", "", 4, price(4.79, 4.0), 1],
         [202, 0, "Chaos Origins Tuck Box (Retail Exclusive)", "", 4, price(27.16), 1]]
# OLD: two boxes (1st Edition and Unlimited) and its own case on TCGplayer
OLD = [[300, 1, "Old Card", "OLD-001", 0, price(500)],
       [301, 1, "Old Set Booster Box [Unlimited Edition]", "", 4, price(3500), 1],     # (made up dearer: the 1st Edition box is still the one shown)
       [302, 1, "Old Set Booster Box [1st Edition]", "", 4, price(3000), 1],
       [303, 1, "Old Set Booster Box Case [1st Edition]", "", 4, price(40000), 1]]
# PRO: cards only, no box (not a booster set)
PRO = [[400, 2, "Promo Card", "PRO-EN001", 0, price(3)]]
PRODUCTS = CORI + OLD + PRO


@unittest.skipIf(sync_playwright is None, "Playwright isn't installed")
class Market(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.url, cls.stop = site(PRODUCTS, GROUPS)
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch()

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()
        cls.stop()

    def open(self, hash_="#/market", width=390, height=844):
        ctx = self.browser.new_context(viewport={"width": width, "height": height})
        self.addCleanup(ctx.close)
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        self.addCleanup(lambda: self.assertEqual(errors, []))
        page.goto(self.url + hash_)
        page.wait_for_function("window.cvn && window.cvn.store.db.loaded && window.cvn.data.info.ready", timeout=15000)
        return page

    def test_the_sets(self):
        page = self.open()
        page.wait_for_selector(".market-row")
        rows = page.locator(".market-row")
        self.assertEqual(rows.count(), 2)                                          # (booster sets: not the promo)
        self.assertIn("Box $87.06 · Pack $4.79", rows.nth(0).inner_text())        # (newest first)
        self.assertIn("$12.00", rows.nth(0).inner_text())                          # (its biggest chase card)
        self.assertIn("Box $3,000.00", rows.nth(1).inner_text())                   # (of two boxes, the 1st Edition one)
        page.locator(".chip", has_text="Every set").click()
        page.wait_for_function("document.querySelectorAll('.market-row').length === 3")
        page.fill("input[type=search]", "old")
        page.wait_for_function("document.querySelectorAll('.market-row').length === 1")

    def test_a_sets_sealed_products_and_case(self):
        page = self.open("#/market/1")
        page.wait_for_selector(".pack")
        names = page.eval_on_selector_all(".pack .pack-name", "e => e.map(x => x.textContent)")
        self.assertEqual(names, ["Booster Pack", "Booster Box", "Tuck Box (Retail Exclusive)", "Case"])
        self.assertEqual(page.eval_on_selector_all(".pack .pack-tag", "e => e.map(x => x.textContent.trim())")[:2], ["1st Edition", "1st Edition"])
        case = page.inner_text(".pack-estimate")
        self.assertIn("$1,044.72", case)                                           # (12 x $87.06)
        self.assertIn("TCGplayer doesn't list a case of this set", case)
        self.assertIn("−$1.21 this week", page.locator(".pack").nth(1).inner_text())
        # a set whose case TCGplayer sells: that one, not worked out
        page.evaluate("location.hash = '#/market/2'")
        page.wait_for_function("document.querySelectorAll('.pack').length === 3")
        self.assertEqual(page.locator(".pack-estimate").count(), 0)
        self.assertEqual(page.eval_on_selector_all(".pack .pack-name", "e => e.map(x => x.textContent)"), ["Booster Box", "Booster Box", "Booster Box Case"])
        self.assertIn("$40,000.00", page.locator(".pack").nth(2).inner_text())

    def test_top_ten_chase_cards(self):
        page = self.open("#/market/1")
        page.evaluate("() => { window.cvn.store.put('items', {id: 'x', pid: 110, ed: '1st Edition', cond: 'NM', qty: 1, place: '', stock: false, added: '2026-12-01'}); }")
        page.wait_for_selector(".chase-row")
        rows = page.locator(".chase-row")
        self.assertEqual(rows.count(), 10)
        self.assertIn("Card 11", rows.nth(0).inner_text())
        self.assertIn("$12.00", rows.nth(0).inner_text())
        self.assertIn("Card 2", rows.nth(9).inner_text())                          # (Card 0 and Card 1 are the cheapest: left out)
        self.assertIn("You have it", rows.nth(1).inner_text())                    # (Card 10)
        self.assertIn("+$0.50", rows.nth(0).inner_text())
        self.assertIn("$75.00 together", page.inner_text(".section-h >> nth=1"))  # (3 + 4 + ... + 12)
        rows.nth(0).click()
        page.wait_for_selector(".slab-label")
        self.assertIn("CORI-EN011", page.inner_text(".slab-code"))

    def test_a_box_page_and_into_the_shop(self):
        page = self.open("#/market/1")
        page.locator(".pack").nth(1).click()                                       # (the booster box)
        page.wait_for_selector(".slab-label")
        self.assertTrue(page.locator(".slab .sleeve.sealed").count() == 1)
        self.assertIn("$87.06", page.inner_text(".price-big"))
        page.locator("button", has_text="Add to shop stock").click()
        page.click(".sheet [aria-label='One more']")
        page.locator(".sheet .btn-ink").click()
        self.assertEqual(page.evaluate("window.cvn.store.db.items.map(x => [x.pid, x.qty, x.stock])"), [[200, 2, True]])

    def test_names_of_sealed_products(self):
        page = self.open()
        w = lambda name, s: page.evaluate("async ([n, s]) => (await import('./js/screens/market.js')).productWords({name: n}, s)", [name, s])
        self.assertEqual(w("Chaos Origins Booster Box [1st Edition]", "Chaos Origins"), {"short": "Booster Box", "tag": "1st Edition"})
        self.assertEqual(w("The Legend of Blue-Eyes White Dragon Booster Pack - North American English [Unlimited Edition]", "The Legend of Blue Eyes White Dragon"),
                         {"short": "Booster Pack", "tag": "Unlimited Ed."})
        self.assertEqual(w("Quarter Century Bonanza Sleeved Booster Pack", "Quarter Century Bonanza")["short"], "Sleeved Booster Pack")

    def test_five_tabs_down_the_side_on_a_wide_screen(self):
        page = self.open(width=957, height=673)
        boxes = [page.locator(".tab").nth(i).bounding_box() for i in range(5)]
        self.assertTrue(all(b["x"] == 0 and b["x"] + b["width"] <= 88 for b in boxes))
        self.assertEqual(sorted(b["y"] for b in boxes), [b["y"] for b in boxes])
        page = self.open(width=390, height=844)
        ys = {page.locator(".tab").nth(i).bounding_box()["y"] for i in range(5)}
        self.assertEqual(len(ys), 1)                                               # (a phone: one row along the bottom)


if __name__ == "__main__":
    unittest.main()
