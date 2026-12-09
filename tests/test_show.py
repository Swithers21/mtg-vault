"""Card show mode: find a card, its price and your offer at the percentage you buy at; a stack of cards, each one's
edition, condition and how many; the totals; Bought it: what you paid shared across the cards by their prices, into
your collection or the shop's stock in one go. The stack kept on the device until then.
Run: python -m unittest discover -s next/tests
"""
import unittest

from test_next import site, sync_playwright, GROUPS

# prices: [edition, market, low, a day ago, a week ago, a month ago]
PRODUCTS = [
    [11, 0, "Old Card", "CORI-EN001", 0, [0, 10, 9, 10, 10, 10, 1, 4, 4, 4, 4, 4]],      # (1st Edition $10, Unlimited $4)
    [12, 0, "New Card", "CORI-EN002", 1, [0, 20, 20, 20, 20, 20]],
    [13, 0, "Priceless Card", "CORI-EN003", 0, []],
]


@unittest.skipIf(sync_playwright is None, "Playwright isn't installed")
class Show(unittest.TestCase):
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

    def open(self, hash_="#/show"):
        ctx = self.browser.new_context(viewport={"width": 390, "height": 844})
        self.addCleanup(ctx.close)
        ctx.route("https://tcgplayer-cdn.tcgplayer.com/**", lambda r: r.fulfill(status=404, body=""))
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        self.addCleanup(lambda: self.assertEqual(errors, []))
        page.goto(self.url)
        page.wait_for_function("window.cvn && window.cvn.data.info.ready && window.cvn.store.db.loaded", timeout=15000)
        page.evaluate("h => { location.hash = h; }", hash_)
        return page

    def find(self, page, text, pick):
        page.fill(".show-search input", text)
        page.locator(".show-result", has_text=pick).first.click()
        page.wait_for_function("document.querySelector('.show-search input').value === ''")

    def lines(self, page):
        """Each line of the stack: its name, number and rarity, and its price and offer."""
        return page.evaluate("""[...document.querySelectorAll('.show-line')].map(l => [l.querySelector('.row-title'), l.querySelector('.row-sub'), l.querySelector('.row-end')]
          .map(e => e.innerText.split(/\\s+/).join(' ').trim()).join(' '))""")

    def total(self, page):
        return " ".join(page.inner_text(".show-total").split())

    def test_a_stack_and_its_offer(self):
        page = self.open("#/shop")
        page.locator(".btn", has_text="Card show").click()
        page.wait_for_selector(".show-search")
        self.assertEqual(page.locator(".tab[aria-current=page]").inner_text(), "Shop")
        page.fill(".show-search input", "old card")
        self.assertIn("Old Card CORI-EN001 · Common $10.00 offer $7.00", " ".join(page.locator(".show-result").first.inner_text().split()))
        page.locator(".show-result", has_text="Old Card").click()
        self.find(page, "CORI-EN002", "New Card")
        self.assertEqual(self.lines(page), ["Old Card CORI-EN001 · Common $10.00 offer $7.00", "New Card CORI-EN002 · Ultra $20.00 offer $14.00"])
        self.assertEqual(page.locator(".show-line").first.locator("select").count(), 2)            # (its editions, its condition)
        self.assertEqual(page.locator(".show-line").nth(1).locator("select").count(), 1)          # (just one edition)
        self.assertIn("Market $30.00 Your offer at 70% $21.00", self.total(page))
        # Old Card: Lightly Played, two of them
        line = page.locator(".show-line").first
        line.locator("select[aria-label=Condition]").select_option("LP")
        line.locator("button[aria-label='One more']").click()
        self.assertIn("$17.00 offer $11.90", self.lines(page)[0])
        self.assertIn("Market $37.00 Your offer at 70% $25.90", self.total(page))
        # (the Unlimited printing's price)
        line.locator("select[aria-label=Edition]").select_option("Unlimited")
        self.assertIn("$6.80 offer $4.76", self.lines(page)[0])
        line.locator("select[aria-label=Edition]").select_option("1st Edition")
        # buying at 60%
        page.locator(".show-pct .chip", has_text="60%").click()
        self.assertIn("Your offer at 60% $22.20", self.total(page))
        # a card with no price yet: in the stack, not in the totals
        self.find(page, "priceless", "Priceless Card")
        self.assertIn("No price", self.lines(page)[2])
        self.assertIn("1 card with no price yet: not in the totals.", self.total(page))
        page.locator(".show-line", has_text="Priceless Card").locator(".show-drop").click()
        self.assertEqual(len(self.lines(page)), 2)
        # kept: the stack and the percentage, after closing the app
        page.reload()
        page.wait_for_selector(".show-line")
        self.assertEqual(len(self.lines(page)), 2)
        # (once the prices have come in again: a slow machine shows the stack a moment before)
        page.wait_for_function("() => (document.querySelector('.show-total') || {}).innerText.includes('$37.00')", timeout=10000)
        self.assertIn("Market $37.00 Your offer at 60% $22.20", self.total(page))

    def test_bought_it(self):
        page = self.open()
        page.evaluate("() => localStorage.setItem('mtgv.showStack', JSON.stringify([{k: 'a', pid: 11, ed: '1st Edition', cond: 'LP', qty: 2}, {k: 'b', pid: 12, ed: '1st Edition', cond: 'NM', qty: 1}]))")
        page.reload()
        page.wait_for_selector(".show-total")
        page.locator(".show-total .btn-ink", has_text="Bought it").click()
        page.wait_for_selector(".sheet")
        self.assertEqual(page.input_value(".sheet input[type=number]"), "26")           # (the offer, $25.90, rounded)
        # (shared by price: Old Card's two $8.50 copies $17 of the $37, New Card $20; the cent left over on the dearest)
        shares = [" ".join(t.split()) for t in page.locator(".show-shares .row").all_inner_texts()]
        self.assertEqual(shares, ["Old Card ×2 CORI-EN001 · 1st Edition · LP $5.97 each", "New Card CORI-EN002 · 1st Edition · NM $14.06 each"])
        page.fill(".sheet input[type=number]", "30")
        self.assertIn("$6.89 each", " ".join(page.locator(".show-shares .row").first.inner_text().split()))
        page.locator(".sheet .chip", has_text="The shop's stock").click()
        page.locator(".sheet .btn-ink", has_text="Add 3 cards to the shop").click()
        page.wait_for_function("window.cvn.store.db.items.length === 2")
        items = page.evaluate("window.cvn.store.db.items.map(x => [x.pid, x.ed, x.cond, x.qty, x.paid, x.stock, x.note.startsWith('Card show, ')]).sort()")
        self.assertEqual(items, [[11, "1st Edition", "LP", 2, 6.89, True, True], [12, "1st Edition", "NM", 1, 16.22, True, True]])
        self.assertAlmostEqual(6.89 * 2 + 16.22, 30, places=2)
        self.assertEqual(page.inner_text(".toast").split("\n")[0], "Added 3 cards to the shop")
        self.assertEqual(page.locator(".show-line").count(), 0)
        self.assertEqual(page.evaluate("localStorage.getItem('mtgv.showStack')"), "[]")
        page.click(".toast button")                                                  # (undone)
        page.wait_for_function("window.cvn.store.db.items.length === 0")

    def test_clear_the_stack(self):
        page = self.open()
        page.evaluate("() => localStorage.setItem('mtgv.showStack', JSON.stringify([{k: 'a', pid: 11, ed: '1st Edition', cond: 'NM', qty: 1}]))")
        page.reload()
        page.wait_for_selector(".show-total")
        page.locator(".btn", has_text="Clear the stack").click()
        self.assertEqual(page.locator(".show-line").count(), 0)
        page.click(".toast button")
        page.wait_for_selector(".show-line")


if __name__ == "__main__":
    unittest.main()
