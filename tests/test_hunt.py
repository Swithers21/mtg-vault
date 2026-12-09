"""The hunt: the want list in two, cards and sealed product, each set by itself (the newest set first), and what your
master sets still need, each master set by itself; every group folds open and shut and stays as you left it.
Run: python -m unittest discover -s next/tests
"""
import unittest

from test_next import site, sync_playwright
from test_photos import PRODUCTS, GROUPS

# (Chaos Origins came out 2026-07-03, Winner's Pack 2026-11-01; 110 is Chaos Origins' field center, filed with tokens)
WANTS = [("w1", 100), ("w2", 105), ("w3", 110), ("w4", 130), ("w5", 120), ("w6", 140), ("w7", 131), ("w8", 99999)]


@unittest.skipIf(sync_playwright is None, "Playwright isn't installed")
class Hunt(unittest.TestCase):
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

    def open(self, wants=WANTS, lists=()):
        ctx = self.browser.new_context(viewport={"width": 673, "height": 957})
        self.addCleanup(ctx.close)
        ctx.route("https://tcgplayer-cdn.tcgplayer.com/**", lambda r: r.fulfill(status=404, body=""))
        ctx.route("**/card-images/*.jpg", lambda r: r.fulfill(status=404, body=""))
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        self.addCleanup(lambda: self.assertEqual(errors, []))
        page.goto(self.url)
        page.wait_for_function("window.cvn && window.cvn.store.db.loaded && window.cvn.data.info.ready", timeout=15000)
        page.evaluate("([wants, lists]) => { window.cvn.store.put('wants', wants.map(([id, pid]) => ({id, pid, target: null}))); if (lists.length) window.cvn.store.put('lists', lists); }",
                      [list(wants), list(lists)])
        page.evaluate("location.hash = '#/hunt'")
        page.wait_for_selector(".hunt-group")
        return page

    def sections(self, page):
        """Each section's heading, and its groups: [(heading, [(set, summary, open, [row titles])])]."""
        return page.evaluate("""() => [...document.querySelectorAll('.hunt-head')].map(h => {
          const out = [h.querySelector('h2').innerText, []];
          for (let n = h.nextElementSibling; n && !n.classList.contains('section-h'); n = n.nextElementSibling)
            if (n.classList.contains('hunt-group')) out[1].push([n.querySelector('.hunt-group-title').innerText, n.querySelector('summary .hint').innerText, n.open,
              [...n.querySelectorAll('.row-title')].map(t => t.innerText)]);
          return out;
        })""")

    def test_cards_and_sealed_apart_each_set_by_itself(self):
        page = self.open()
        got = self.sections(page)
        self.assertEqual([s[0] for s in got], ["Cards you want", "Sealed product you want"])
        cards, sealed = got[0][1], got[1][1]
        # the newest set first; the field center with its set's cards; closed until opened, nothing drawn inside
        self.assertEqual([(g[0], g[1], g[2], g[3]) for g in cards],
                         [("Winner's Pack", "2 cards · $8.00", False, []), ("Chaos Origins", "3 cards · $15.40", False, [])])
        self.assertEqual([(g[0], g[1]) for g in sealed], [("Chaos Origins", "2 products · $170.00")])
        self.assertIn("5 cards, about $23.40", page.locator(".hunt-head", has_text="Cards you want").inner_text())
        self.assertIn("2 products, about $170.00", page.locator(".hunt-head", has_text="Sealed product").inner_text())
        # opened: cards by number, the field center (no number) after them; sealed product by name, with its lowest listing
        page.locator(".hunt-group summary", has_text="Chaos Origins").first.click()
        page.locator(".hunt-group summary", has_text="Chaos Origins").nth(1).click()
        page.wait_for_function("document.querySelectorAll('.hunt-group[open] .rows').length === 2")
        got = self.sections(page)
        self.assertEqual(got[0][1][1][3], ["Dark Spell", "Magician of Dark Chaos", "Field Center Token: Magician of Dark Chaos (Chaos Origins)"])
        self.assertEqual(got[1][1][0][3], ["Chaos Origins Booster Box [1st Edition]", "Chaos Origins Booster Box [Unlimited]"])
        box = page.locator(".hunt-group", has_text="Booster Box").locator(".row").first
        self.assertIn("Lowest listing $90.00", box.inner_text())
        self.assertIn("CORI-EN027 · Ultra", page.locator(".hunt-group[open] .row", has_text="Magician of Dark Chaos").first.inner_text())
        # a wanted printing no longer in the card list can still be taken off
        lost = page.locator(".row", has_text="A printing you wanted")
        self.assertEqual(lost.count(), 1)
        lost.get_by_role("button", name="Remove").click()
        page.wait_for_function("window.cvn.store.db.wants.length === 7")

    def test_open_and_shut_stays_as_you_left_it(self):
        page = self.open()
        page.locator(".hunt-group summary", has_text="Winner's Pack").click()
        page.wait_for_selector(".hunt-group[open] .row")
        self.assertEqual(page.locator(".hunt-group[open] .row-title").all_inner_texts(), ["Zenet Revelator Nefertari", "Griffoh"])
        page.reload()
        page.wait_for_selector(".hunt-group[open] .row")
        self.assertEqual([g[0] for g in self.sections(page)[0][1] if g[2]], ["Winner's Pack"])
        # all of a section at once, and back
        head = page.locator(".hunt-head", has_text="Cards you want")
        head.get_by_role("button", name="Open all").click()
        page.wait_for_function("document.querySelectorAll('.hunt-group[open] .rows').length === 2")
        self.assertEqual([g[2] for g in self.sections(page)[1][1]], [False])   # (the sealed section's own)
        head.get_by_role("button", name="Close all").click()
        page.wait_for_function("document.querySelectorAll('.hunt-group[open]').length === 0 && !document.querySelector('.hunt-group .rows')")
        # and with the keyboard
        page.locator(".hunt-group summary", has_text="Winner's Pack").focus()
        page.keyboard.press("Enter")
        page.wait_for_function("document.querySelectorAll('.hunt-group[open] .rows').length === 1")

    def test_master_sets_fold_too(self):
        lists = [{"id": "s1", "kind": "set", "setId": 1, "name": "Chaos Origins", "tokens": True}]
        page = self.open(wants=[], lists=lists)
        self.assertIn("Add cards from their page", page.inner_text("#main"))
        self.assertIn("Add boxes, packs and tins", page.inner_text("#main"))
        group = page.locator(".hunt-group", has_text="Chaos Origins")
        self.assertFalse(group.evaluate("g => g.open"))
        self.assertRegex(group.locator("summary").inner_text(), r"\d+ cards · about \$")
        group.locator("summary").click()
        page.wait_for_selector(".hunt-group[open] .row")
        prices = group.locator(".row-end .num").all_inner_texts()
        values = [float(p.strip("$").replace(",", "")) for p in prices if p != "–"]
        self.assertEqual(values, sorted(values))   # (cheapest first)
        self.assertGreater(len(values), 3)


if __name__ == "__main__":
    unittest.main()
