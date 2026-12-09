"""Open or sell sealed: from your finished openings of a set, what a pack has pulled at today's prices; on a sealed
product's page, a box opened (its packs, as last time) against selling it sealed; on the set's market page, a pack's
worth against a pack's price. Nothing until an opening of the set is done.  Run: python -m unittest discover -s next/tests
"""
import unittest

from test_next import site, sync_playwright
from test_openings import GROUPS, PRODUCTS

# two finished openings of Monster Mayhem: 3 packs ($14.15) and 2 of 4 loose packs ($60); one still going
BREAKS = [
    "{id: 'b1', pid: 350, name: 'Box', loose: false, packsIn: 3, opened: 3, paid: null, mode: 'packs', ed: '1st Edition', started: '2026-12-01T00:00:00Z', done: '2026-12-01T01:00:00Z',"
    " pulls: [{id: 'p1', pid: 301, ed: '1st Edition', qty: 1, pack: 1}, {id: 'p2', pid: 309, ed: '1st Edition', qty: 1, pack: 2}, {id: 'p3', pid: 304, ed: '1st Edition', qty: 1, pack: 2},"
    " {id: 'p4', pid: 308, ed: '1st Edition', qty: 1, pack: 3}]}",
    "{id: 'b2', pid: 351, name: 'Packs', loose: true, packsIn: 4, opened: 2, paid: 6, mode: 'all', ed: '1st Edition', started: '2026-12-02T00:00:00Z', done: '2026-12-02T01:00:00Z',"
    " pulls: [{id: 'q1', pid: 300, ed: '1st Edition', qty: 2, pack: 0}, {id: 'q2', pid: 320, ed: '1st Edition', qty: 1, pack: 0}]}",
    "{id: 'b3', pid: 350, name: 'Box', loose: false, packsIn: 24, opened: 10, paid: null, mode: 'all', ed: '1st Edition', started: '2026-12-04T00:00:00Z', done: null,"
    " pulls: [{id: 'r1', pid: 320, ed: '1st Edition', qty: 5, pack: 0}]}",
]


@unittest.skipIf(sync_playwright is None, "Playwright isn't installed")
class OpenOrSell(unittest.TestCase):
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

    def open(self, breaks=BREAKS):
        ctx = self.browser.new_context(viewport={"width": 390, "height": 844})
        self.addCleanup(ctx.close)
        ctx.route("https://tcgplayer-cdn.tcgplayer.com/**", lambda r: r.fulfill(status=404, body=""))
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        self.addCleanup(lambda: self.assertEqual(errors, []))
        page.goto(self.url)
        page.wait_for_function("window.cvn && window.cvn.data.info.ready && window.cvn.store.db.loaded", timeout=15000)
        for b in breaks:
            page.evaluate("() => window.cvn.store.put('breaks', %s)" % b)
        return page

    def test_on_the_box_and_the_pack(self):
        page = self.open()
        page.evaluate("location.hash = '#/card/350'")
        page.wait_for_selector("text=Open or sell?")
        text = page.inner_text("#main")
        # (5 packs pulled $14.15 + $60 = $74.15: $14.83 a pack; the one still going isn't counted)
        self.assertIn("a pack of this set has pulled $14.83 for you, at today's prices: 5 packs from 2 openings", text)
        facts = page.inner_text(".open-sell-facts")
        self.assertIn("$44.49", facts)                                                    # (3 packs, as the box had last time)
        self.assertIn("Opened, 3 packs", facts)
        self.assertIn("$64.95", facts)
        self.assertIn("Selling it sealed comes out $20.46 ahead", text)
        # a box's packs from Open it, when there's been no finished opening of it: as remembered, else 24
        page.evaluate("() => window.cvn.store.setSetting('packsIn', {'350': 24})")
        page.evaluate("() => window.cvn.store.put('breaks', Object.assign({}, window.cvn.store.db.breaks.find(b => b.id === 'b1'), {pid: 351, loose: true}))")
        page.wait_for_function("document.querySelector('.open-sell-facts') && document.querySelector('.open-sell-facts').innerText.includes('24 packs')")
        self.assertIn("Opening it has come out $290.97 ahead", page.inner_text("#main"))   # ($14.83 × 24 = $355.92, against $64.95)
        # a single pack
        page.evaluate("location.hash = '#/card/351'")
        page.wait_for_selector(".open-sell-facts")
        self.assertIn("Opening it has come out $11.63 ahead", page.inner_text("#main"))    # ($14.83 against $3.20)

    def test_on_the_market_page_and_not_without_openings(self):
        page = self.open()
        page.evaluate("location.hash = '#/market/1'")
        page.wait_for_selector(".set-pulls")
        self.assertIn("Your openings: $14.83 a pack pulled (5 packs, at today's prices), against $3.20 for a pack", page.inner_text(".set-pulls"))
        # another set: nothing
        page.evaluate("location.hash = '#/market/2'")
        page.wait_for_selector("text=Chaos Origins")
        page.wait_for_timeout(500)
        self.assertEqual(page.locator(".set-pulls").count(), 0)
        # no finished openings: nothing on the box either
        page = self.open(breaks=BREAKS[2:])
        page.evaluate("location.hash = '#/card/350'")
        page.wait_for_selector("text=Your openings")
        self.assertEqual(page.locator("text=Open or sell?").count(), 0)


if __name__ == "__main__":
    unittest.main()
