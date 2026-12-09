"""Your price on a want: set from the hunt (typed, or a share of the market price), taken off again; wants whose market
price is down to yours at the top of the hunt (the biggest saving first) and counted on the Hunt tab; shown on the
card's page.  Run: python -m unittest discover -s next/tests
"""
import unittest

from test_next import site, sync_playwright
from test_openings import GROUPS, PRODUCTS

WANTS = [
    "{id: 'w1', pid: 300, target: 3, note: '', added: '2026-12-01'}",     # Sheou, market $2.50: at your price
    "{id: 'w2', pid: 301, target: 5, note: '', added: '2026-12-01'}",     # Babel, market $8: not yet
    "{id: 'w3', pid: 302, target: null, note: '', added: '2026-12-01'}",  # P.U.N.K. JAM Session, no price
]


@unittest.skipIf(sync_playwright is None, "Playwright isn't installed")
class WantTargets(unittest.TestCase):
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

    def open(self):
        ctx = self.browser.new_context(viewport={"width": 390, "height": 844})
        self.addCleanup(ctx.close)
        ctx.route("https://tcgplayer-cdn.tcgplayer.com/**", lambda r: r.fulfill(status=404, body=""))
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        self.addCleanup(lambda: self.assertEqual(errors, []))
        page.goto(self.url)
        page.wait_for_function("window.cvn && window.cvn.data.info.ready && window.cvn.store.db.loaded", timeout=15000)
        for w in WANTS:
            page.evaluate("() => window.cvn.store.put('wants', %s)" % w)
        page.evaluate("localStorage.setItem('mtgv.huntOpen', JSON.stringify({'want-card:Battles of Legend: Monster Mayhem': 1}))")
        page.evaluate("location.hash = '#/hunt'")
        page.wait_for_selector(".want-price")
        return page

    def badge(self, page):
        b = page.locator(".tab-badge")
        return b.inner_text() if b.count() else None

    def deals(self, page):
        return [t.split("\n")[0] for t in page.locator(".deals .row-title").all_inner_texts()]

    def test_at_your_price(self):
        page = self.open()
        page.wait_for_selector(".deals")
        self.assertEqual(self.deals(page), ["Dragonmaid Sheou"])
        self.assertIn("Market $2.50 · your price $3.00", page.inner_text(".deals"))
        self.assertEqual(self.badge(page), "1")
        prices = page.locator(".want-price").all_inner_texts()
        self.assertEqual(sorted(prices), ["Set your price", "Your price $3.00 · at it now", "Your price $5.00"])
        # Babel's price: 80% of the market ($6.40) isn't there yet; $8 is
        page.locator(".want-price", has_text="Your price $5.00").click()
        page.wait_for_selector("#targetTitle")
        self.assertEqual(page.input_value(".sheet input"), "5")
        page.locator(".sheet .chip", has_text="80%").click()
        self.assertEqual(page.input_value(".sheet input"), "6.4")
        page.locator(".sheet .btn-ink", has_text="Save").click()
        page.wait_for_function("window.cvn.store.db.wants.find(w => w.id === 'w2').target === 6.4")
        self.assertEqual(self.badge(page), "1")
        page.locator(".want-price", has_text="Your price $6.40").click()
        page.fill(".sheet input", "9")
        page.locator(".sheet .btn-ink", has_text="Save").click()
        page.wait_for_function("document.querySelectorAll('.deals .row').length === 2")
        self.assertEqual(self.badge(page), "2")
        self.assertEqual(self.deals(page), ["Orcustrated Babel", "Dragonmaid Sheou"])     # (the biggest saving first: $1, then $0.50)
        # a price set where there was none
        page.locator(".want-price", has_text="Set your price").click()
        page.fill(".sheet input", "0.5")
        page.locator(".sheet .btn-ink", has_text="Save").click()
        page.wait_for_function("window.cvn.store.db.wants.find(w => w.id === 'w3').target === 0.5")
        self.assertEqual(self.badge(page), "2")                                           # ($0.60 market: not yet)
        # taken off again (and undone)
        page.locator(".want-price", has_text="Your price $3.00").click()
        page.locator(".sheet button", has_text="No price").click()
        page.wait_for_function("document.querySelectorAll('.deals .row').length === 1")
        self.assertEqual(self.badge(page), "1")
        page.locator(".toast button", has_text="Undo").click()
        page.wait_for_function("document.querySelectorAll('.deals .row').length === 2")
        # on the card's page
        page.evaluate("location.hash = '#/card/301'")
        page.wait_for_selector("text=On your want list · $9.00")

    def test_no_prices_no_section(self):
        page = self.open()
        page.evaluate("() => window.cvn.store.db.wants.forEach(w => window.cvn.store.put('wants', Object.assign({}, w, {target: null})))")
        page.wait_for_function("document.querySelectorAll('.want-price').length === 3 && [...document.querySelectorAll('.want-price')].every(b => b.textContent === 'Set your price')")
        self.assertEqual(page.locator(".deals").count(), 0)
        self.assertIsNone(self.badge(page))


if __name__ == "__main__":
    unittest.main()
