"""Field center cards from any set in a binder's pockets, to decorate with: this set's first, then every other set's
(newest first), found by a card on it or its set; shown as had once you've a copy, not counted as one of the set's
cards; moved, shown up close and taken out like any pocket.
Run: python -m unittest discover -s next/tests
"""
import unittest

from test_next import site, sync_playwright, price

GROUPS = [[1, "Chaos Origins", "CORI", "2026-07-03"], [2, "Other Set", "OTH", "2025-01-01"], [3, "Old Set", "OLD", "2019-01-01"],
          [4, "Yu-Gi-Oh! Tokens", "TKN", "2006-01-01"]]
PRODUCTS = [[100 + i, 0, "Card %d" % (i + 1), "CORI-EN%03d" % (i + 1), 0, price(1 + i)] for i in range(4)]
PRODUCTS += [
    [200, 1, "Other Card", "OTH-EN001", 0, price(1)],
    [300, 2, "Old Card", "OLD-EN001", 0, price(1)],
    [400, 3, "Field Center Token: Magician of Dark Chaos (Chaos Origins)", "", 4, price(5), 1],
    [401, 3, "Field Center Token: Blue Dragon (Other Set)", "", 4, price(7), 1],
    [402, 3, "Field Center Card: Old Hero (Old Set)", "", 4, price(3), 1],
]
LIST = "{id: 'cori', kind: 'set', setId: 1, code: 'CORI', name: 'Chaos Origins', tokens: true, centers: false, extra: [], skip: [], added: '2026-12-01'}"


@unittest.skipIf(sync_playwright is None, "Playwright isn't installed")
class BinderCenters(unittest.TestCase):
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
        ctx = self.browser.new_context(viewport={"width": 673, "height": 957})
        self.addCleanup(ctx.close)
        ctx.route("https://tcgplayer-cdn.tcgplayer.com/**", lambda r: r.fulfill(status=404, body=""))
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        self.addCleanup(lambda: self.assertEqual(errors, []))
        page.goto(self.url)
        page.wait_for_function("window.cvn && window.cvn.data.info.ready && window.cvn.store.db.loaded", timeout=15000)
        page.evaluate("() => { window.cvn.store.put('lists', %s); }" % LIST)
        page.evaluate("location.hash = '#/set/cori'")
        page.wait_for_function("document.querySelectorAll('.pocket').length === 4")
        return page

    def arrange(self, page):
        page.click("[aria-label='Binder layout']")
        page.locator(".sheet .btn-ink", has_text="Arrange the pockets").click()
        page.wait_for_selector(".arrange-bar")

    def picker(self, page):
        page.locator(".arrange-bar button", has_text="Add").click()
        page.locator(".arrange-bar button", has_text="Field center").click()
        page.wait_for_selector(".sheet .pack-pick .pocket")

    def names(self, page):
        return [t.split("\n")[0] for t in page.locator(".sheet .pack-pick .pocket-tag").all_inner_texts()]

    def test_any_sets_field_center(self):
        page = self.open()
        self.arrange(page)
        self.picker(page)
        # this set's first, then every other set's, newest set first
        self.assertEqual([h.strip() for h in page.locator(".sheet .pick-h").all_inner_texts()], ["This set's", "Every other set's"])
        self.assertEqual(self.names(page), ["Magician of Dark Chaos", "Blue Dragon", "Old Hero"])
        # found by a card on it, or by its set
        page.fill(".sheet input[aria-label='Find a field center']", "old set")
        page.wait_for_function("document.querySelectorAll('.sheet .pack-pick .pocket').length === 1")
        self.assertEqual(self.names(page), ["Old Hero"])
        page.fill(".sheet input[aria-label='Find a field center']", "dragon")
        page.wait_for_function("document.querySelectorAll('.sheet .pack-pick .pocket').length === 1")
        page.locator(".sheet .pack-pick .pocket").click()
        self.assertIn("Tap the pocket where the field center goes", page.inner_text(".arrange-bar"))
        page.locator(".pocket[aria-label^='Card 2']").click()
        page.wait_for_selector(".pocket-center")
        lay = page.evaluate("window.cvn.store.db.lists[0].layout")
        self.assertTrue(lay[1].startswith("center:401:"), lay)
        self.assertEqual(page.locator(".pocket-center").get_attribute("aria-label"), "the field center Blue Dragon")
        page.locator(".arrange-bar button", has_text="Done").click()
        # not one of the set's cards; still to get (its price), had once you've a copy
        self.assertIn("0 of 4", page.inner_text(".worth"))
        center = page.locator(".pocket-center")
        self.assertIn("missing", center.get_attribute("class"))
        self.assertIn("$7.00", center.inner_text())
        self.assertIn("Blue Dragon", center.inner_text())
        self.assertEqual(center.get_attribute("href"), "#/card/401")
        page.evaluate("() => window.cvn.store.put('items', {id: 'fc', pid: 401, ed: '', cond: 'NM', qty: 1, place: '', stock: false, added: '2026-12-03'})")
        page.wait_for_function("!document.querySelector('.pocket-center').classList.contains('missing')")
        self.assertIn("0 of 4", page.inner_text(".worth"))
        # flipping: shown up close like any card
        page.evaluate("() => { const l = window.cvn.store.db.lists[0]; window.cvn.store.put('lists', Object.assign({}, l, {view: 'flip'})); }")
        page.wait_for_selector(".spread button.pocket-center")
        page.locator(".spread button.pocket-center").click()
        page.wait_for_selector(".zoom")
        self.assertIn("Blue Dragon", page.inner_text(".zoom"))
        page.locator(".zoom-close").click()
        # taken out
        page.evaluate("() => { const l = window.cvn.store.db.lists[0]; window.cvn.store.put('lists', Object.assign({}, l, {view: 'scroll'})); }")
        self.arrange(page)
        page.locator(".pocket-center").click()
        page.locator(".arrange-bar button", has_text="Remove").click()
        page.wait_for_function("!document.querySelector('.pocket-center')")
        self.assertFalse(any(str(k).startswith("center:") for k in page.evaluate("window.cvn.store.db.lists[0].layout")))

    def test_two_of_the_same_and_a_custom_checklist(self):
        page = self.open()
        self.arrange(page)
        for target in ("Card 1", "Card 3"):
            self.picker(page)
            page.locator(".sheet .pack-pick .pocket").first.click()
            page.locator(".pocket[aria-label^='%s']" % target).click()
            page.wait_for_function("t => document.querySelectorAll('.pocket-center').length === t", arg=1 if target == "Card 1" else 2)
        keys = [k for k in page.evaluate("window.cvn.store.db.lists[0].layout") if str(k).startswith("center:400:")]
        self.assertEqual(len(set(keys)), 2)
        # a checklist of your own: every field center to pick from, none as "this set's"
        page.evaluate("() => window.cvn.store.put('lists', {id: 'mine', kind: 'custom', name: 'Favourites', pids: [100], added: '2026-12-01'})")
        page.evaluate("location.hash = '#/set/mine'")
        page.wait_for_function("document.querySelectorAll('.pocket').length === 1")
        self.arrange(page)
        self.picker(page)
        self.assertEqual(page.locator(".sheet .pick-h").count(), 0)
        self.assertEqual(self.names(page), ["Magician of Dark Chaos", "Blue Dragon", "Old Hero"])


if __name__ == "__main__":
    unittest.main()
