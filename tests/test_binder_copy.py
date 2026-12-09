"""Copying a binder's pack art (a stand-in for one, a field center) and pasting it again: in each pocket tapped until
you're done, keeping how the pack art is cut (unless the binder has one cut for every pack art) and a stand-in's words;
undone one paste at a time; and pasted later from Add, in this binder or another.
Run: python -m unittest discover -s next/tests
"""
import unittest

from test_next import site, sync_playwright, price

GROUPS = [[1, "Chaos Origins", "CORI", "2026-07-03"], [2, "Other Set", "OTH", "2025-01-01"], [4, "Yu-Gi-Oh! Tokens", "TKN", "2006-01-01"]]
PRODUCTS = [[100 + i, 0, "Card %d" % (i + 1), "CORI-EN%03d" % (i + 1), 0, price(1 + i)] for i in range(6)]
PRODUCTS += [
    [120, 0, "Chaos Origins Booster Pack [1st Edition]", "", 4, price(4.5), 1],
    [200, 1, "Other Card", "OTH-EN001", 0, price(1)],
    [201, 1, "Other Set Booster Pack", "", 4, price(3), 1],
    [400, 2, "Field Center Token: Magician of Dark Chaos (Chaos Origins)", "", 4, price(5), 1],
]
LIST = "{id: 'cori', kind: 'set', setId: 1, code: 'CORI', name: 'Chaos Origins', tokens: true, centers: false, extra: [], skip: [], added: '2026-12-01'}"
OTHER = "{id: 'oth', kind: 'set', setId: 2, code: 'OTH', name: 'Other Set', tokens: true, centers: false, extra: [], skip: [], added: '2026-12-02'}"


@unittest.skipIf(sync_playwright is None, "Playwright isn't installed")
class BinderCopy(unittest.TestCase):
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

    def open(self, extra=None, width=390, height=844):
        ctx = self.browser.new_context(viewport={"width": width, "height": height})
        self.addCleanup(ctx.close)
        ctx.route("https://tcgplayer-cdn.tcgplayer.com/**", lambda r: r.fulfill(status=404, body=""))
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        self.addCleanup(lambda: self.assertEqual(errors, []))
        page.goto(self.url)
        page.wait_for_function("window.cvn && window.cvn.data.info.ready && window.cvn.store.db.loaded", timeout=15000)
        page.evaluate("() => { window.cvn.store.put('lists', Object.assign(%s, %s)); window.cvn.store.put('lists', %s); }" % (LIST, extra or "{}", OTHER))
        page.evaluate("location.hash = '#/set/cori'")
        page.wait_for_function("document.querySelectorAll('.pocket').length >= 6")
        return page

    def list(self, page, id="cori"):
        return page.evaluate("id => window.cvn.store.db.lists.find(l => l.id === id)", id)

    def arrange(self, page):
        page.click("[aria-label='Binder layout']")
        page.locator(".sheet .btn-ink", has_text="Arrange the pockets").click()
        page.wait_for_selector(".arrange-bar")

    def bar(self, page, text):
        page.locator(".arrange-bar button", has_text=text).click()

    def tap(self, page, label):
        page.locator(".pocket[aria-label^='%s']" % label).click()

    def count(self, page, sel, n):
        page.wait_for_function("([s, n]) => document.querySelectorAll(s).length === n", arg=[sel, n])

    def test_paste_a_pack_art_in_several_pockets(self):
        page = self.open("{layout: ['pack:120:aa', 100, 101, 102, 103, 104, 105]}")
        self.arrange(page)
        page.locator(".pocket-pack").click()
        self.bar(page, "Copy")
        self.assertIn("Copied the pack art. Tap a pocket to paste it there.", page.inner_text(".arrange-bar"))
        # each pocket tapped gets one (what was there shifts along), until you're done
        self.tap(page, "Card 3 (")
        self.count(page, ".pocket-pack", 2)
        self.assertIn("Pasted one copy", page.inner_text(".arrange-bar"))
        self.tap(page, "Card 5 (")
        self.count(page, ".pocket-pack", 3)
        self.tap(page, "Card 6 (")
        self.count(page, ".pocket-pack", 4)
        self.assertIn("Pasted 3 copies", page.inner_text(".arrange-bar"))
        lay = self.list(page)["layout"]
        self.assertEqual([str(k).split(":")[0] if isinstance(k, str) else k for k in lay],
                         ["pack", 100, 101, "pack", 102, 103, "pack", 104, "pack", 105])
        self.assertTrue(all(k.startswith("pack:120:") for k in lay if isinstance(k, str)))
        self.assertEqual(len(set(k for k in lay if isinstance(k, str))), 4)              # (each its own pocket)
        # undone one at a time
        self.bar(page, "Undo")
        self.count(page, ".pocket-pack", 3)
        self.assertIn("Pasted 2 copies", page.inner_text(".arrange-bar"))
        self.bar(page, "Done pasting")
        self.assertIn("Hold a card and drag it", page.inner_text(".arrange-bar"))
        self.assertEqual(self.list(page)["layout"][7:], [104, 105])                      # (the last paste gone)
        # a pasted one is a pack art like any: it taps through to the pack
        self.bar(page, "Done")
        self.assertEqual(page.locator("a.pocket-pack").nth(2).get_attribute("href"), "#/card/120")
        self.assertIn("0 of 6", page.inner_text(".worth"))                              # (pack art isn't a card to collect)

    def test_a_pack_art_cut_its_own_way_keeps_its_cut(self):
        cut = {"z": 1.4, "x": -0.3, "y": 0.2}
        page = self.open("{layout: ['pack:120:aa', 100, 101, 102, 103, 104, 105], packSame: false, fit: {'pack:120:aa': {z: 1.4, x: -0.3, y: 0.2}}}")
        self.arrange(page)
        page.locator(".pocket-pack").click()
        self.bar(page, "Copy")
        self.tap(page, "Card 2 (")
        self.count(page, ".pocket-pack", 2)
        l = self.list(page)
        new = [k for k in l["layout"] if isinstance(k, str) and k != "pack:120:aa"][0]
        self.assertEqual(l["fit"], {"pack:120:aa": cut, new: cut})

    def test_one_cut_for_every_pack_art_goes_on_applying(self):
        page = self.open("{layout: ['pack:120:aa', 100, 101, 102, 103, 104, 105], packFit: {z: 1.2, x: 0.5}}")
        self.arrange(page)
        page.locator(".pocket-pack").click()
        self.bar(page, "Copy")
        self.tap(page, "Card 2 (")
        self.count(page, ".pocket-pack", 2)
        l = self.list(page)
        self.assertEqual(l["fit"], {})                    # (no cut of its own: the binder's one cut)
        self.assertEqual(l["packFit"], {"z": 1.2, "x": 0.5})

    def test_paste_later_and_in_another_binder(self):
        page = self.open("{layout: ['pack:120:aa', 100, 101, 102, 103, 104, 105], packSame: false, fit: {'pack:120:aa': {z: 2}}}")
        self.arrange(page)
        # nothing copied yet: nothing to paste
        self.bar(page, "Add")
        self.assertEqual(page.locator(".arrange-bar button", has_text="Paste").count(), 0)
        self.bar(page, "Cancel")
        page.locator(".pocket-pack").click()
        self.bar(page, "Copy")
        self.bar(page, "Done pasting")                    # (copied, not pasted yet)
        self.assertEqual(page.locator(".pocket-pack").count(), 1)
        # pasted later, from Add
        self.bar(page, "Add")
        self.bar(page, "Paste pack art")
        self.tap(page, "Card 4 (")
        self.count(page, ".pocket-pack", 2)
        self.bar(page, "Done pasting")
        self.bar(page, "Done")
        # and in another binder: the pack keeps its cut there too
        page.evaluate("location.hash = '#/set/oth'")
        page.wait_for_function("document.querySelectorAll('.pocket').length === 1")
        self.arrange(page)
        self.bar(page, "Add")
        self.bar(page, "Paste pack art")
        self.tap(page, "Other Card")
        self.count(page, ".pocket-pack", 1)
        l = self.list(page, "oth")
        self.assertTrue(l["layout"][0].startswith("pack:120:"), l["layout"])
        self.assertEqual(l["fit"], {l["layout"][0]: {"z": 2}})

    def test_a_stand_in_and_a_field_center(self):
        page = self.open("{layout: ['hold:aa', 100, 101, 102, 103, 104, 105, 'center:400:bb'], labels: {'hold:aa': 'Legend of Blue Eyes'}}")
        self.arrange(page)
        page.locator(".pocket-hold").click()
        self.bar(page, "Copy")
        self.assertIn("Copied the stand-in", page.inner_text(".arrange-bar"))
        self.tap(page, "Card 2 (")
        self.count(page, ".pocket-hold", 2)
        self.bar(page, "Done pasting")
        l = self.list(page)
        holds = [k for k in l["layout"] if str(k).startswith("hold:")]
        self.assertEqual(len(set(holds)), 2)
        self.assertEqual(l["labels"], {k: "Legend of Blue Eyes" for k in holds})
        self.assertEqual(page.locator(".pocket-hold").nth(1).inner_text().count("Legend of Blue Eyes"), 1)
        # a field center
        page.locator(".pocket-center").click()
        self.bar(page, "Copy")
        self.tap(page, "Card 1 (")
        self.count(page, ".pocket-center", 2)
        self.bar(page, "Done pasting")
        centers = [k for k in self.list(page)["layout"] if str(k).startswith("center:")]
        self.assertTrue(all(k.startswith("center:400:") for k in centers) and len(set(centers)) == 2, centers)
        # cards themselves: an extra copy, not Copy
        self.tap(page, "Card 1 (")
        self.assertEqual(page.locator(".arrange-bar button", has_text="Copy").all_inner_texts(), ["Add a copy"])
        self.bar(page, "Leave it here")
        # (and an empty spot: nothing to copy)
        self.bar(page, "Add")
        self.bar(page, "Empty spot")
        self.tap(page, "Card 1 (")
        page.locator(".pocket-gap").click()
        self.assertEqual(page.locator(".arrange-bar button", has_text="Copy").count(), 0)


if __name__ == "__main__":
    unittest.main()
