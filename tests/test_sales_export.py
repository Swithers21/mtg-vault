"""Exporting the shop's sales: one year's or every year's, with the totals shown first (sold, fees, what the cards
cost, profit; cards with no price paid noted) and at the bottom of the file.  Run: python -m unittest discover -s next/tests
"""
import csv
import io
import unittest

from test_next import site, sync_playwright

SALES = [
    "{id: 's1', date: '2025-11-02', pid: 13, name: 'Card A (CORI-EN001)', qty: 2, price: 5, fees: 1.5, cost: 1, channel: 'TCGplayer', order: 'A1', ed: '1st Edition', cond: 'NM'}",
    "{id: 's2', date: '2025-12-20', pid: 13, name: 'Card B, the \"big\" one', qty: 1, price: 20, fees: 2.95, cost: null, channel: 'eBay', order: '', ed: 'Unlimited', cond: 'LP'}",
    "{id: 's3', date: '2026-01-05', pid: 13, name: 'Card C (CORI-EN003)', qty: 3, price: 2, fees: 1.1, cost: 0.5, channel: 'In person', order: '', ed: '1st Edition', cond: 'NM'}",
]


@unittest.skipIf(sync_playwright is None, "Playwright isn't installed")
class SalesExport(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.url, cls.stop = site()
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch()

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()
        cls.stop()

    def test_by_year_with_totals(self):
        ctx = self.browser.new_context(viewport={"width": 390, "height": 844}, accept_downloads=True)
        self.addCleanup(ctx.close)
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(self.url)
        page.wait_for_function("window.cvn && window.cvn.store.db.loaded", timeout=15000)
        for s in SALES:
            page.evaluate("() => window.cvn.store.put('sales', %s)" % s)
        page.evaluate("location.hash = '#/shop'")
        page.locator("button", has_text="Export sales").click()
        page.wait_for_selector("#salesTitle")
        self.assertEqual(page.locator(".sheet .chip").all_inner_texts(), ["2026", "2025", "Every year"])
        self.assertEqual(page.locator(".sheet .chip[aria-pressed=true]").inner_text(), "2026")   # (this year)
        self.assertIn("$6.00", page.inner_text(".sales-totals"))
        # 2025: two sales, one with no price paid
        page.locator(".sheet .chip", has_text="2025").click()
        totals = page.inner_text(".sales-totals")
        for v in ["$30.00", "Sold, 3 cards", "$4.45", "$2.00", "+$23.55"]:
            self.assertIn(v, totals)
        self.assertIn("1 card sold with no price paid", page.inner_text(".sheet"))
        with page.expect_download() as dl:
            page.locator(".sheet .btn-ink", has_text="Download 2025's sales").click()
        self.assertEqual(dl.value.suggested_filename, "Withering TCG sales 2025.csv")
        rows = list(csv.reader(io.StringIO(open(dl.value.path(), encoding="utf-8-sig").read())))
        self.assertEqual(rows[1], ["2025-11-02", "Card A (CORI-EN001)", "1st Edition", "Near Mint", "2", "5.00", "10.00", "1.50", "1.00", "2.00", "6.50", "TCGplayer", "A1"])
        self.assertEqual(rows[2][:4], ["2025-12-20", 'Card B, the "big" one', "Unlimited", "Lightly Played"])   # (commas and quotes kept)
        self.assertEqual(rows[2][8:11], ["", "", ""])                                                          # (no price paid: no profit worked out)
        self.assertEqual(rows[3], [])
        self.assertEqual(rows[4], ["Totals", "2 sales", "", "", "3", "", "30.00", "4.45", "", "2.00", "23.55", "1 card with no price paid", ""])
        # every year
        page.locator("button", has_text="Export sales").click()
        page.locator(".sheet .chip", has_text="Every year").click()
        with page.expect_download() as dl:
            page.locator(".sheet .btn-ink", has_text="every year's").click()
        rows = list(csv.reader(io.StringIO(open(dl.value.path(), encoding="utf-8-sig").read())))
        self.assertEqual([r[0] for r in rows[1:4]], ["2025-11-02", "2025-12-20", "2026-01-05"])
        self.assertEqual(rows[-1][:2], ["Totals", "3 sales"])
        self.assertEqual(errors, [])


if __name__ == "__main__":
    unittest.main()
