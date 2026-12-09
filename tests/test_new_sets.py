"""New sets: the first time, every set there is counts as seen; a set TCGplayer adds after that shows at the top of
Master sets (when it comes out, how many printings so far), counted on the Sets tab and marked New in the market,
until you start its master set, dismiss it (or all of them), or look at its market. Shared between devices.
Run: python -m unittest discover -s next/tests
"""
import unittest

from test_next import site, sync_playwright, price

OLD = [[1, "Chaos Origins", "CORI", "2026-07-03"], [2, "Beyond the Brave", "BETB", "2026-04-17"]]
NEW = OLD + [[90, "Immortal Phoenix", "IMPH", "2027-01-23"], [91, "Some Tin", "TIN1", "2026-11-28"]]
PRODUCTS = [[13, 0, "Chaos Dragon", "CORI-EN001", 0, price(0.5)], [14, 1, "Brave Card", "BETB-EN001", 0, price(1)],
            [900, 2, "Phoenix Card", "IMPH-EN001", 0, price(2)], [901, 2, "Phoenix Two", "IMPH-EN002", 0, price(3)],
            [902, 2, "Immortal Phoenix Booster Box [1st Edition]", "", 4, price(90), 1], [910, 3, "Tin Card", "TIN1-EN001", 0, price(1)]]


@unittest.skipIf(sync_playwright is None, "Playwright isn't installed")
class NewSets(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch()

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()

    def app(self, groups, ctx=None):
        url, stop = site([p for p in PRODUCTS if p[1] < len(groups)], groups)
        self.addCleanup(stop)
        if ctx is None:
            ctx = self.browser.new_context(viewport={"width": 390, "height": 844})
            self.addCleanup(ctx.close)
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        self.addCleanup(lambda: self.assertEqual(errors, []))
        page.goto(url)
        page.wait_for_function("window.cvn && window.cvn.data.info.ready && window.cvn.store.db.loaded", timeout=15000)
        return page

    def badge(self, page):
        b = page.locator(".tab[href='#/sets'] .tab-badge")
        return b.inner_text() if b.count() else None

    def test_a_new_set_after_the_first_look(self):
        # the first look: everything is seen, nothing is new
        page = self.app(OLD)
        page.wait_for_function("!!window.cvn.store.db.settings.setsSeen")
        seen = page.evaluate("window.cvn.store.db.settings.setsSeen")
        self.assertEqual(seen, {"upTo": 2, "seen": []})
        page.evaluate("location.hash = '#/sets'")
        page.wait_for_timeout(500)
        self.assertEqual(page.locator(".new-sets").count(), 0)
        self.assertIsNone(self.badge(page))
        # (the same device later, when TCGplayer has added two sets: the settings carried over)
        settings = page.evaluate("JSON.stringify(window.cvn.store.db.settings)")
        page2 = self.app(NEW)
        page2.evaluate("s => window.cvn.store.setSetting('setsSeen', JSON.parse(s).setsSeen)", settings)
        page2.evaluate("location.hash = '#/sets'")
        page2.wait_for_selector(".new-sets")
        rows = page2.locator(".new-set")
        self.assertEqual([t.split("\n")[0] for t in rows.locator(".row-title").all_inner_texts()], ["Immortal Phoenix", "Some Tin"])   # (the newest first)
        self.assertIn("Comes out Jan 23, 2027 · 2 printings so far", rows.first.inner_text())
        self.assertEqual(self.badge(page2), "2")
        # marked New in the market
        page2.evaluate("location.hash = '#/market'")
        page2.locator(".chip", has_text="Every set").click()
        page2.wait_for_selector(".new-tag")
        self.assertEqual(page2.locator(".market-row", has=page2.locator(".new-tag")).count(), 2)
        # dismissed: one goes
        page2.evaluate("location.hash = '#/sets'")
        page2.locator(".new-set", has_text="Some Tin").locator("button", has_text="Dismiss").click()
        page2.wait_for_function("document.querySelectorAll('.new-set').length === 1")
        self.assertEqual(self.badge(page2), "1")
        # started: its master set, and it's not new any more
        page2.locator(".new-set button", has_text="Start its master set").click()
        page2.wait_for_function("location.hash.startsWith('#/set/')")
        self.assertEqual(page2.evaluate("window.cvn.store.db.lists.map(l => [l.kind, l.setId, l.code])"), [["set", 90, "IMPH"]])
        self.assertIsNone(self.badge(page2))
        self.assertEqual(page2.evaluate("window.cvn.store.db.settings.setsSeen"), {"upTo": 2, "seen": [91, 90]})
        # (shared between devices: sent with when it changed)
        self.assertGreater(page2.evaluate("window.cvn.store.sharedSettings().setsSeenMod"), 0)

    def test_dismiss_all_and_market(self):
        page = self.app(NEW)
        page.evaluate("() => window.cvn.store.setSetting('setsSeen', {upTo: 2, seen: []})")
        page.evaluate("location.hash = '#/sets'")
        page.wait_for_selector(".new-sets")
        # its market: looked at, so not new
        page.locator(".new-set", has_text="Some Tin").locator("a", has_text="Its market").click()
        page.wait_for_function("location.hash === '#/market/91'")
        page.evaluate("location.hash = '#/sets'")
        page.wait_for_function("document.querySelectorAll('.new-set').length === 1")
        # Dismiss all (one left: no "Dismiss all" for one, so add another back)
        page.evaluate("() => window.cvn.store.setSetting('setsSeen', {upTo: 2, seen: []})")
        page.locator("button", has_text="Dismiss all").click()
        page.wait_for_function("!document.querySelector('.new-sets')")
        self.assertEqual(page.evaluate("window.cvn.store.db.settings.setsSeen"), {"upTo": 91, "seen": []})


if __name__ == "__main__":
    unittest.main()
