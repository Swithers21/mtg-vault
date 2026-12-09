"""Your collection's value over time (Insights): the days noted, today's value, and before them an estimate from
TCGplayer's prices a day, a week and a month back for the cards you had then; the change, split into cards added and
prices; reading a day off the line; the numbers as a table; the days noted going across between devices.
Run: python -m unittest discover -s next/tests
"""
import unittest

from test_next import site, sync_playwright, GROUPS
from test_sync import FakeDrive, SIGNED_IN

# prices: [edition, market, low, a day ago, a week ago, a month ago]
PRODUCTS = [
    [11, 0, "Old Card", "CORI-EN001", 0, [0, 10, 9, 9.5, 9, 8]],
    [12, 0, "New Card", "CORI-EN002", 1, [0, 20, 20, 20, 18, 15]],
]
# Old Card x2, added 40 days ago; New Card, added 3 days ago
SETUP = """() => { const ago = n => new Date(Date.now() - n * 864e5).toISOString();
  window.cvn.store.put('items', [{id: 'a', pid: 11, ed: '1st Edition', cond: 'NM', qty: 2, paid: null, place: '', stock: false, added: ago(40)},
                                {id: 'b', pid: 12, ed: '1st Edition', cond: 'NM', qty: 1, paid: null, place: '', stock: false, added: ago(3)}]); }"""


@unittest.skipIf(sync_playwright is None, "Playwright isn't installed")
class Value(unittest.TestCase):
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

    def open(self, hash_="#/insights/value", width=390):
        ctx = self.browser.new_context(viewport={"width": width, "height": 844})
        self.addCleanup(ctx.close)
        ctx.route("https://tcgplayer-cdn.tcgplayer.com/**", lambda r: r.fulfill(status=404, body=""))
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        self.addCleanup(lambda: self.assertEqual(errors, []))
        page.goto(self.url)
        page.wait_for_function("window.cvn && window.cvn.data.info.ready && window.cvn.store.db.loaded", timeout=15000)
        page.evaluate(SETUP)
        page.evaluate("h => { location.hash = h; }", hash_)
        return page

    def test_the_line_and_what_moved_it(self):
        page = self.open("#/insights")                     # (Insights opens on it)
        page.wait_for_selector(".value-chart svg")
        self.assertEqual(page.inner_text(".chip[aria-pressed=true] >> nth=0"), "Value over time")
        page.get_by_role("button", name="Month", exact=True).click()
        self.assertEqual(" ".join(page.inner_text(".value-now").split())[:20], "$40.00 +$24.00 (+150")
        # (a month back: 2 Old Cards at $8; a week: at $9; yesterday: at $9.50, and New Card at $20; today $40)
        page.locator("button", has_text="Show the numbers").click()
        rows = [" ".join(t.split()) for t in page.locator(".value-table tbody tr").all_inner_texts()]
        self.assertEqual([r.split(" ", 3)[-1] for r in rows], ["$40.00", "(estimate) $39.00", "(estimate) $18.00", "(estimate) $16.00"])
        facts = " ".join(page.inner_text(".value-facts").split())
        self.assertIn("+$20.00 cards you added since", facts)
        self.assertIn("+$4.00 prices moving", facts)
        self.assertIn("$40.00 its highest", facts)
        self.assertIn("The dashed part is an estimate", page.inner_text(".value-note"))
        self.assertEqual(page.locator(".value-line.value-est").count(), 1)
        # read a day: touch the line, then the arrow keys
        box = page.locator(".value-chart").bounding_box()
        page.mouse.click(box["x"] + 12, box["y"] + 100)
        tip = page.inner_text(".value-tip")
        self.assertIn("$16.00", tip)
        self.assertIn("estimate", tip)
        page.keyboard.press("ArrowRight")
        self.assertIn("$18.00", page.inner_text(".value-tip"))
        page.keyboard.press("Escape")
        self.assertEqual(page.locator(".value-tip").count(), 0)
        # (the range is kept)
        page.reload()
        page.wait_for_selector(".value-chart svg")
        self.assertEqual(page.locator(".chip[aria-pressed=true]").nth(1).inner_text(), "Month")

    def test_the_days_noted(self):
        page = self.open("#/cards")
        page.wait_for_selector(".worth-value")
        # (opening your cards notes today's value; days another device noted come in)
        page.wait_for_function("Object.keys(window.cvn.store.db.worth).length === 1")
        page.evaluate("() => { const ago = n => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10); window.cvn.store.takeInWorth({[ago(2)]: 35, [ago(5)]: 30, bad: 1}); }")
        page.click(".spark-link")
        page.wait_for_selector(".value-chart svg")
        page.get_by_role("button", name="Month", exact=True).click()
        page.locator("button", has_text="Show the numbers").click()
        rows = [" ".join(t.split()) for t in page.locator(".value-table tbody tr").all_inner_texts()]
        # (estimates only before the first day noted: a week and a month back)
        self.assertEqual([r.split(" ", 3)[-1] for r in rows], ["$40.00", "$35.00", "$30.00", "(estimate) $18.00", "(estimate) $16.00"])

    def test_no_cards(self):
        page = self.open()
        page.evaluate("() => window.cvn.store.remove('items', ['a', 'b'])")
        page.wait_for_selector("text=Add cards to see their value over time.")


@unittest.skipIf(sync_playwright is None, "Playwright isn't installed")
class ValueSync(unittest.TestCase):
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

    def device(self, drive):
        ctx = self.browser.new_context(viewport={"width": 390, "height": 844})
        self.addCleanup(ctx.close)
        ctx.add_init_script(SIGNED_IN)
        ctx.route("https://www.googleapis.com/**", drive.handle)
        page = ctx.new_page()
        page.goto(self.url)
        page.wait_for_function("window.cvn && window.cvn.store.db.loaded && window.cvn.data.info.ready", timeout=15000)
        return page

    def test_both_devices_days(self):
        drive = FakeDrive()
        duo, pc = self.device(drive), self.device(drive)
        for d in (duo, pc):                              # (each one's sync on opening, done)
            d.evaluate("() => window.cvn.sync.syncNow()")
        duo.evaluate("() => window.cvn.store.takeInWorth({'2026-12-01': 100, '2026-12-02': 110})")
        duo.evaluate("() => window.cvn.sync.syncNow()")
        self.assertEqual(drive.data()["worth"], {"2026-12-01": 100, "2026-12-02": 110})
        pc.evaluate("() => window.cvn.store.takeInWorth({'2026-12-02': 999, '2026-12-03': 120})")
        pc.evaluate("() => window.cvn.sync.syncNow()")
        # (a day both noted keeps each device's own; a day only one noted goes to the other)
        self.assertEqual(pc.evaluate("window.cvn.store.db.worth"), {"2026-12-01": 100, "2026-12-02": 999, "2026-12-03": 120})
        self.assertEqual(drive.data()["worth"]["2026-12-03"], 120)
        duo.evaluate("() => window.cvn.sync.syncNow()")
        self.assertEqual(duo.evaluate("window.cvn.store.db.worth"), {"2026-12-01": 100, "2026-12-02": 110, "2026-12-03": 120})


if __name__ == "__main__":
    unittest.main()
