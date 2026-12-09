"""The shop's sales from an order file (SortSwift's, or TCGplayer's): matched to printings, taken out of the shop's
stock (the same condition first), logged once with fees; and every sale exported as a spreadsheet.
Run: python -m unittest discover -s next/tests
"""
import json
import unittest

from test_next import site, sync_playwright

HEAD = "Order Number,Order Date,Channel,Product Name,Set Name,Card Number,Rarity,Condition,Printing,Quantity,Price,Fees,Customer Name,Status\n"
ORDERS = HEAD + (
    "1001,10/14/2026 3:22 PM,TCGplayer,Chaos Dragon,Chaos Origins,CORI-EN001,Common,Near Mint,1st Edition,3,$0.50,0.30,Jane Buyer,Completed\n"
    "1001,10/14/2026 3:22 PM,TCGplayer,Dark Spell,Chaos Origins,CORI-EN002,Common,Lightly Played,1st Edition,1,0.40,0.10,Jane Buyer,Completed\n"
    "1002,2026-10-15,eBay,Magician of Dark Chaos,Chaos Origins,CORI-EN027,Secret Rare,NM,1st Edition,1,12.00,1.80,Bob Bidder,Shipped\n"
    "1003,2026-10-16,eBay,Other Card,Some Other Set,SOME-EN001,Common,NM,1st Edition,1,2.00,0.40,Al,Cancelled\n")
STOCK = [
    {"id": "a", "pid": 13, "ed": "1st Edition", "cond": "LP", "qty": 2, "paid": 0.05},
    {"id": "b", "pid": 13, "ed": "1st Edition", "cond": "NM", "qty": 2, "paid": 0.10},
    {"id": "c", "pid": 15, "ed": "1st Edition", "cond": "LP", "qty": 1, "paid": None},
    {"id": "mine", "pid": 11, "ed": "1st Edition", "cond": "NM", "qty": 1, "paid": 40, "stock": False},
]


@unittest.skipIf(sync_playwright is None, "Playwright isn't installed")
class Orders(unittest.TestCase):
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

    def open(self):
        ctx = self.browser.new_context(viewport={"width": 390, "height": 844}, accept_downloads=True)
        self.addCleanup(ctx.close)
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        self.addCleanup(lambda: self.assertEqual(errors, []))
        page.goto(self.url + "#/shop")
        page.wait_for_function("window.cvn && window.cvn.store.db.loaded && window.cvn.data.info.ready", timeout=15000)
        stock = [dict({"place": "", "stock": True, "added": "2026-10-01"}, **x) for x in STOCK]
        page.evaluate("(s) => { window.cvn.store.put('items', s); }", stock)
        return page

    def plan(self, page, text):
        return page.evaluate("""async (t) => { const m = await import('./js/screens/orders.js'); const p = await m.planOrders(t);
            return p.error ? p : {fileFees: p.fileFees, lines: p.lines.map(x => ({state: x.state, pid: x.pid, date: x.date, qty: x.qty, price: x.price, fees: x.fees,
              cond: x.cond, ed: x.ed, takes: x.takes, short: x.short}))}; }""", text)

    def record(self, page, text):
        return page.evaluate("""async (t) => { const m = await import('./js/screens/orders.js'); const r = m.recordOrders(await m.planOrders(t)); window.lastUndo = r.undo; delete r.undo; return r; }""", text)

    def test_lines_find_their_cards_in_the_stock(self):
        page = self.open()
        p = self.plan(page, ORDERS)
        L = p["lines"]
        self.assertEqual([x["state"] for x in L], ["new", "new", "new", "off"])
        self.assertEqual([x["pid"] for x in L], [13, 15, 11, 21])
        self.assertEqual([x["date"] for x in L], ["2026-10-14", "2026-10-14", "2026-10-15", "2026-10-16"])
        # (near mint first: both of b, then one of a)
        self.assertEqual(L[0]["takes"], [{"id": "b", "n": 2, "cost": 0.1}, {"id": "a", "n": 1, "cost": 0.05}])
        self.assertEqual(L[1]["takes"], [{"id": "c", "n": 1, "cost": None}])
        # (your own copy isn't the shop's: not taken)
        self.assertEqual((L[2]["takes"], L[2]["short"]), ([], 1))
        self.assertTrue(p["fileFees"])

    def test_recorded_once_and_undone(self):
        page = self.open()
        self.assertEqual(self.record(page, ORDERS), {"sales": 4, "copies": 5, "gross": 13.9})
        items = page.evaluate("window.cvn.store.db.items.map(x => [x.id, x.qty]).sort()")
        self.assertEqual(items, [["a", 1], ["mine", 1]])
        sales = page.evaluate("window.cvn.store.db.sales.map(s => [s.pid, s.qty, s.price, s.fees, s.cost, s.channel, s.order]).sort()")
        self.assertEqual(sales, [[11, 1, 12, 1.8, None, "eBay", "1002"], [13, 1, 0.5, 0.1, 0.05, "TCGplayer", "1001"],
                                 [13, 2, 0.5, 0.2, 0.1, "TCGplayer", "1001"], [15, 1, 0.4, 0.1, None, "TCGplayer", "1001"]])
        self.assertNotIn("Jane", json.dumps(page.evaluate("window.cvn.store.db.sales")))
        # again, and a later file that overlaps it: only what's new
        self.assertEqual([x["state"] for x in self.plan(page, ORDERS)["lines"]], ["done", "done", "done", "off"])
        later = ORDERS + "1005,2026-10-18,eBay,Chaos Dragon,Chaos Origins,CORI-EN001,Common,LP,1st Edition,1,0.75,0.20,Al,Completed\n"
        self.assertEqual([x["state"] for x in self.plan(page, later)["lines"]], ["done", "done", "done", "off", "new"])
        page.evaluate("() => { window.lastUndo(); }")
        self.assertEqual(page.evaluate("window.cvn.store.db.sales.length"), 0)
        self.assertEqual(page.evaluate("window.cvn.store.db.items.map(x => [x.id, x.qty]).sort()"), [["a", 2], ["b", 2], ["c", 1], ["mine", 1]])

    def test_a_tcgplayer_export(self):
        page = self.open()
        # the printing in the condition, a line total, no fees (from Settings: 13.25% of each line, $0.30 once an order)
        tcg = ("Order #,Order Date,Product Name,Set Name,Number,Rarity,Condition,Quantity,Total,Buyer Name\n"
               "77,2026-10-20,Chaos Dragon,Chaos Origins,CORI-EN001,Common,Near Mint 1st Edition,2,$20.00,Pat\n"
               "77,2026-10-20,Dark Spell,Chaos Origins,CORI-EN002,Common,Lightly Played 1st Edition,1,$1.00,Pat\n")
        L = self.plan(page, tcg)["lines"]
        self.assertEqual([(x["pid"], x["cond"], x["ed"], x["qty"], x["price"], x["fees"]) for x in L],
                         [(13, "NM", "1st Edition", 2, 10, 2.95), (15, "LP", "1st Edition", 1, 1, 0.13)])
        self.assertIn("price", self.plan(page, "Order Number,Product Name,Quantity\n1,Chaos Dragon,1\n")["error"])
        self.assertIn("card name", self.plan(page, "Order Number,Price\n1,2.00\n")["error"])

    def test_from_the_shop_and_exported(self):
        page = self.open()
        page.locator("button", has_text="Bring in SortSwift orders").click()
        page.set_input_files(".sheet input[type=file]", files=[{"name": "orders.csv", "mimeType": "text/csv", "buffer": ORDERS.encode()}])
        page.wait_for_selector(".sheet .btn-ink:not([disabled])")
        text = page.inner_text(".sheet")
        self.assertIn("5 cards sold for $13.90", text)
        self.assertIn("4 cards come out of your shop stock", text)
        self.assertIn("1 card wasn't in your stock", text)
        self.assertIn("1 cancelled or refunded line left out", text)
        page.locator(".sheet .btn-ink").click()
        self.assertIn("Recorded 4 sales, $13.90", page.inner_text(".toast"))
        page.locator("button", has_text="Export sales").click()
        with page.expect_download() as dl:
            page.locator(".sheet .btn-ink", has_text="Download").click()
        lines = open(dl.value.path(), encoding="utf-8-sig").read().splitlines()
        self.assertEqual(lines[0], "Date,Card,Edition,Condition,Quantity,Price each,Total,Fees,Cost each,Cost total,Profit,Sold on,Order")
        self.assertTrue(any(l.startswith("2026-10-14,Chaos Dragon (CORI-EN001),") and l.endswith(",2,0.50,1.00,0.20,0.10,0.20,0.60,TCGplayer,1001") for l in lines), lines)
        self.assertEqual(len(lines), 7)                         # (4 sales, a blank line, the totals)
        self.assertTrue(lines[-1].startswith("Totals,4 sales,"), lines[-1])

    def test_reading_files(self):
        page = self.open()
        text = "﻿" + 'a,"b, c","d ""q"""' + "\r\n" + '1,"two' + "\n" + 'lines",3' + "\n\n"
        rows = page.evaluate("async (t) => (await import('./js/screens/orders.js')).parseCSV(t)", text)
        self.assertEqual(rows, [["a", "b, c", 'd "q"'], ["1", "two\nlines", "3"]])
        days = page.evaluate("async () => { const m = await import('./js/screens/orders.js'); return ['10/14/26', 'Oct 14, 2026', '2026-10-14'].map(m.dayOf); }")
        self.assertEqual(days, ["2026-10-14"] * 3)


if __name__ == "__main__":
    unittest.main()
