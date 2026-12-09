"""Listing the shop's stock: a file for SortSwift's inventory import (productId, condition, language, printing,
quantity, price, cost: graded copies and European prints left out) or a spreadsheet; priced at a share of the market
price; what's gone out in a file marked, so the next has only new stock; sales (recorded here or brought in from
orders) taking that down.  Run: python -m unittest discover -s next/tests
"""
import csv
import io
import unittest

from test_next import site, sync_playwright
from test_openings import GROUPS, PRODUCTS

STOCK = [
    "{id: 'a', pid: 300, ed: '1st Edition', cond: 'NM', qty: 2, paid: 1.5, place: '', stock: true, added: '2026-12-01'}",
    "{id: 'b', pid: 301, ed: '1st Edition', cond: 'LP', qty: 1, paid: null, place: '', stock: true, added: '2026-12-02'}",
    "{id: 'c', pid: 320, ed: '1st Edition', cond: 'NM', qty: 1, paid: 40, place: '', stock: true, added: '2026-12-03', grade: {co: 'PSA', g: '10', cert: '9'}}",
    "{id: 'd', pid: 351, ed: '1st Edition', cond: 'NM', qty: 3, paid: 2.5, place: '', stock: true, added: '2026-12-04'}",
    "{id: 'mine', pid: 304, ed: '1st Edition', cond: 'NM', qty: 4, paid: null, place: '', stock: false, added: '2026-12-04'}",
]


@unittest.skipIf(sync_playwright is None, "Playwright isn't installed")
class Listing(unittest.TestCase):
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

    def open(self, items=STOCK):
        ctx = self.browser.new_context(viewport={"width": 390, "height": 844}, accept_downloads=True)
        self.addCleanup(ctx.close)
        ctx.route("https://tcgplayer-cdn.tcgplayer.com/**", lambda r: r.fulfill(status=404, body=""))
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        self.addCleanup(lambda: self.assertEqual(errors, []))
        page.goto(self.url)
        page.wait_for_function("window.cvn && window.cvn.data.info.ready && window.cvn.store.db.loaded", timeout=15000)
        for it in items:
            page.evaluate("() => window.cvn.store.put('items', %s)" % it)
        page.evaluate("location.hash = '#/shop'")
        page.wait_for_selector("text=Stock, 7 cards" if items is STOCK else ".facts")
        return page

    def sheet(self, page):
        page.locator("button", has_text="List your stock").click()
        page.wait_for_selector("#listTitle")

    def make(self, page):
        with page.expect_download() as d:
            page.locator(".sheet .btn-ink", has_text="Make the file").click()
        text = open(d.value.path(), encoding="utf-8-sig").read()
        return d.value.suggested_filename, list(csv.reader(io.StringIO(text)))

    def listed(self, page):
        return page.evaluate("Object.fromEntries(window.cvn.store.db.items.filter(x => x.stock).map(x => [x.id, [x.qty, x.listed || 0]]))")

    def test_sortswift_file_then_only_whats_new(self):
        page = self.open()
        self.assertIn("7 cards not listed yet", page.inner_text("#main"))
        self.sheet(page)
        self.assertIn("Not listed yet (6)", page.inner_text(".sheet"))                     # (the graded one isn't in SortSwift's file)
        self.assertIn("Graded copies and European prints aren't in SortSwift's file", page.inner_text(".sheet"))
        name, rows = self.make(page)
        self.assertTrue(name.startswith("Withering TCG stock for SortSwift "), name)
        self.assertEqual(rows[0], ["productId", "condition", "language", "printing", "quantity", "price", "cost"])
        self.assertEqual(sorted(rows[1:]), [
            ["300", "NM", "EN", "1st Edition", "2", "2.50", "1.50"],
            ["301", "LP", "EN", "1st Edition", "1", "6.80", ""],                         # ($8 market, lightly played: 85%)
            ["351", "NM", "EN", "1st Edition", "3", "3.20", "2.50"],
        ])
        # marked as listed: none left to list but the graded one
        self.assertEqual(self.listed(page), {"a": [2, 2], "b": [1, 1], "c": [1, 0], "d": [3, 3]})
        self.assertIn("1 card not listed yet", page.inner_text("#main"))
        self.sheet(page)
        self.assertIn("Everything in your stock is listed already", page.inner_text(".sheet"))
        self.assertTrue(page.locator(".sheet .btn-ink").is_disabled())
        page.locator(".sheet [aria-label='Close']").click()
        # one more of a listed card (a spare moved in): just that one in the next file, priced at 90% now
        page.evaluate("() => window.cvn.store.put('items', Object.assign({}, window.cvn.store.db.items.find(x => x.id === 'a'), {qty: 3}))")
        self.sheet(page)
        page.fill(".sheet input[aria-label^='Price']", "90")
        name, rows = self.make(page)
        self.assertEqual(rows[1:], [["300", "NM", "EN", "1st Edition", "1", "2.25", "1.50"]])
        self.assertEqual(self.listed(page)["a"], [3, 3])
        self.assertEqual(page.evaluate("window.cvn.store.db.settings.listPct"), 90)          # (remembered)
        # all of it again, on purpose
        self.sheet(page)
        page.locator(".sheet .chip", has_text="All your stock").click()
        name, rows = self.make(page)
        self.assertEqual(sum(int(r[4]) for r in rows[1:]), 7)

    def test_a_sale_takes_it_off_the_listed_count(self):
        page = self.open()
        self.sheet(page)
        self.make(page)
        # sold here: 1 of 2 listed copies
        page.locator(".tile", has_text="Dragonmaid Sheou").click()
        page.locator(".sheet .btn-ink", has_text="Record the sale").click()
        page.wait_for_function("window.cvn.store.db.items.find(x => x.id === 'a').qty === 1")
        self.assertEqual(self.listed(page)["a"], [1, 1])
        # brought in from orders: 2 of the 3 packs
        page.evaluate("""() => import('./js/screens/orders.js').then(m => m.recordOrders({lines: [{state: 'new', date: '2026-12-04', pid: 351, name: 'Pack',
          price: 4, channel: 'TCGplayer', order: 'X1', ref: 'X1-1', cond: 'NM', ed: '1st Edition', qty: 2, fees: 0.5, takes: [{id: 'd', n: 2, cost: 2.5}], short: 0}]}))""")
        page.wait_for_function("window.cvn.store.db.items.find(x => x.id === 'd').qty === 1")
        self.assertEqual(self.listed(page)["d"], [1, 1])
        # (and a copy added later still shows as new)
        page.evaluate("() => window.cvn.store.put('items', Object.assign({}, window.cvn.store.db.items.find(x => x.id === 'd'), {qty: 2}))")
        self.sheet(page)
        self.assertIn("Not listed yet (1)", page.inner_text(".sheet"))

    def test_a_spreadsheet(self):
        page = self.open()
        self.sheet(page)
        page.locator(".sheet .chip", has_text="A spreadsheet").click()
        self.assertNotIn("aren't in SortSwift's file", page.inner_text(".sheet"))
        page.locator(".sheet input[type=checkbox]").uncheck()                                 # (just a look: not marked)
        name, rows = self.make(page)
        self.assertTrue(name.startswith("Withering TCG stock 20"), name)
        self.assertEqual(rows[0][:8], ["Card", "Number", "Set", "Rarity", "Edition", "Condition", "Graded", "Quantity"])
        by = {r[0]: r for r in rows[1:]}
        self.assertEqual(sorted(by), ["Battles of Legend: Monster Mayhem Booster Pack [1st Edition]", "Dragonmaid Sheou", "Orcustrated Babel", "Primite Lordly Lode"])
        self.assertEqual(by["Primite Lordly Lode"][6], "PSA 10")                             # (the graded one is here)
        self.assertEqual(by["Orcustrated Babel"][5], "Lightly Played")
        self.assertEqual(by["Dragonmaid Sheou"][1:3], ["BLMM-EN001", "Battles of Legend: Monster Mayhem"])
        self.assertEqual(by["Dragonmaid Sheou"][-1], "https://www.tcgplayer.com/product/300")
        self.assertEqual(self.listed(page)["a"], [2, 0])
        self.assertEqual(page.evaluate("window.cvn.store.db.settings.listKind"), "sheet")

    def test_no_stock_no_button(self):
        page = self.open(items=[STOCK[-1]])
        self.assertEqual(page.locator("button", has_text="List your stock").count(), 0)


if __name__ == "__main__":
    unittest.main()
