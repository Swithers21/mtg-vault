"""Older European cards: the European English prints of the first sets (MRD-E065 where North America's is MRD-065),
each a printing of its own in a set of its own, its photo and price the North American card's (TCGplayer doesn't list
European prints), found first when its number's typed; and for any other print (LOB-E045, another language), the code
on your card kept with your copy and shown for it.
Run: python -m unittest discover -s next/tests
"""
import re
import unittest

from test_next import build_data
from test_next import site, sync_playwright, price, tcg_data

GROUPS = [[10, "Metal Raiders", "MRD", "2002-06-26"], [11, "Metal Raiders (Worldwide English)", "MRD-EN", "2004-12-01"],
          [12, "The Legend of Blue Eyes White Dragon", "LOB", "2002-03-08"], [13, "Pharaoh's Servant", "PSV", "2002-10-20"],
          [14, "Retro Pack", "RP01", "2009-01-01"]]
PRODUCTS = [
    [78105, 4, "Time Wizard", "RP01-EN035", 1, price(2)],   # (another Ultra Rare printing of the card, first in the list)
    [22523, 0, "Time Wizard", "MRD-065", 1, price(40, 35) + price(12, 10, 12, 1)],
    [22524, 0, "Gate Guardian", "MRD-069", 2, price(25)],
    [22525, 0, "Metal Raiders Booster Box", "", 4, price(5000), 1],
    [22526, 0, "Metal Raiders Promo", "MRD-SE1", 1, price(3)],
    [476589, 1, "Time Wizard", "MRD-EN065", 1, price(8)],
    [30001, 2, "Dark Magician", "LOB-005", 1, price(90)],
    [40001, 3, "Jinzo", "PSV-000", 2, price(20)],
]
TWIN = build_data.TWIN


PIXEL = bytes.fromhex(
    "89504e470d0a1a0a0000000d4948445200000002000000030802000000368849d60000001449"
    "444154785e633cb1258a81818189010ca0140023a401dc3c6a048a0000000049454e44ae426082")   # (a tiny picture, standing in for a card's photo)


class EuropeanData(unittest.TestCase):
    def test_twins(self):
        cat, pr = build_data.build(tcg_data(PRODUCTS, GROUPS))
        sets = {s[0]: s for s in cat["sets"]}
        self.assertEqual(sets[TWIN + 10][1:3], ["Metal Raiders (European print)", "MRD-E"])
        self.assertEqual(sets[TWIN + 13][1:3], ["Pharaoh's Servant (European print)", "PSV-E"])
        self.assertNotIn(TWIN + 11, sets)   # (the Worldwide English set: no)
        self.assertNotIn(TWIN + 12, sets)   # (Legend of Blue Eyes: Europe's was numbered again; no)
        c = cat["cards"]
        twins = {c["id"][r]: (c["num"][r], c["kind"][r]) for r in range(len(c["id"])) if c["id"][r] >= TWIN}
        # each card numbered like the set's own (not the box, not the promo), no photo of its own
        self.assertEqual(twins, {TWIN + 22523: ("MRD-E065", 4), TWIN + 22524: ("MRD-E069", 4), TWIN + 40001: ("PSV-E000", 4)})
        self.assertEqual(cat["twins"], {str(TWIN + 22523): 22523, str(TWIN + 22524): 22524, str(TWIN + 40001): 40001})
        prices = dict(zip(pr["prices"]["id"], pr["prices"]["p"]))
        self.assertEqual(prices[TWIN + 22523], prices[22523])


@unittest.skipIf(sync_playwright is None, "Playwright isn't installed")
class European(unittest.TestCase):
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
        self.asked = []

        def cdn(route):
            self.asked.append(route.request.url)
            # (the North American card's photo is there; nothing else is)
            if "/22523_" in route.request.url:
                route.fulfill(status=200, content_type="image/png", body=PIXEL)
            else:
                route.fulfill(status=404, body="")
        ctx.route("https://tcgplayer-cdn.tcgplayer.com/**", cdn)
        ctx.route("**/card-images/*.jpg", lambda r: r.fulfill(status=404, body=""))
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        self.addCleanup(lambda: self.assertEqual(errors, []))
        page.goto(self.url)
        page.wait_for_function("window.cvn && window.cvn.store.db.loaded && window.cvn.data.info.ready", timeout=15000)
        return page

    def test_time_wizard_mrd_e065(self):
        page = self.open()
        page.evaluate("location.hash = '#/add'")
        page.fill("input[type=search]", "MRD-E065")
        page.wait_for_function("document.querySelectorAll('.cards .tile').length === 3")
        # the European print first, then the others with that number
        subs = page.locator(".cards .tile .tile-sub").all_inner_texts()
        self.assertTrue(subs[0].startswith("MRD-E065"), subs)
        self.assertEqual(sorted(s.split(" ")[0] for s in subs[1:]), ["MRD-065", "MRD-EN065"])
        # its photo: the North American card's (not another printing of the card's)
        for _ in range(50):   # (pictures are asked for as they come on screen: a moment, on a busy test run)
            if any("/22523_" in u for u in self.asked):
                break
            page.wait_for_timeout(100)
        self.assertTrue(any("/22523_" in u for u in self.asked), self.asked)
        self.assertEqual(page.evaluate("async id => (await (await import('./js/data.js')).products([id]))[0].alt[0]", TWIN + 22523), 22523)
        page.locator(".cards .tile").first.click()
        page.wait_for_selector(".sheet")
        self.assertIn("MRD-E065", page.inner_text(".sheet"))
        self.assertIn("$40.00", page.inner_text(".sheet"))
        self.assertIn("North American card's (MRD-065)", page.inner_text(".sheet"))
        self.assertEqual(page.locator(".sheet").get_by_role("button", name=re.compile("different code")).count(), 0)
        page.locator(".sheet .btn-ink").click()
        page.wait_for_selector(".sheet", state="detached")
        self.assertEqual(page.evaluate("window.cvn.store.db.items.map(x => x.pid)"), [TWIN + 22523])
        # your cards: it, with its own number and the North American price
        page.evaluate("location.hash = '#/'")
        page.wait_for_function("[...document.querySelectorAll('.cards .tile .tile-sub')].some(t => t.innerText.startsWith('MRD-E065'))")
        self.assertIn("$40.00", page.inner_text(".cards .tile"))
        # its page says what it is, and links to the North American card
        page.evaluate("location.hash = '#/card/%d'" % (TWIN + 22523))
        page.wait_for_selector(".twin-note")
        self.assertIn("MRD-E065", page.inner_text(".slab-code"))
        note = page.locator(".twin-note")
        self.assertIn("European print", note.inner_text())
        self.assertEqual(note.get_by_role("link").get_attribute("href"), "#/card/22523")
        # (shown with the North American card's photo, marked as a similar one)
        page.wait_for_function("document.querySelector('.slab').innerText.includes('Similar photo')", timeout=10000)
        self.assertIn("/22523_", page.get_attribute(".slab .sleeve img", "src"))

    def test_a_set_of_its_own(self):
        # (to master-set like any: its cards in number order)
        page = self.open()
        got = page.evaluate("""async () => {
          const {search, setCards} = await import('./js/data.js');
          const s = (await search('mrd-e')).sets.find(s => s.code === 'MRD-E');
          return [s.name, (await setCards(s.i)).map(p => p.number)]; }""")
        self.assertEqual(got, ["Metal Raiders (European print)", ["MRD-E065", "MRD-E069"]])

    def test_the_code_on_your_card(self):
        page = self.open()
        page.evaluate("location.hash = '#/card/30001'")
        page.wait_for_selector(".slab-label")
        page.get_by_role("button", name="Add to collection").click()
        page.get_by_role("button", name=re.compile("different code")).click()
        page.fill(".sheet input[placeholder*='LOB-E045']", " lob-e005 ")
        page.locator(".sheet .btn-ink").click()
        page.wait_for_selector(".sheet", state="detached")
        self.assertEqual(page.evaluate("window.cvn.store.db.items.map(x => x.print)"), ["LOB-E005"])
        # another, same code: one record, two copies; one with no code: a record of its own
        for code in ("LOB-E005", None):
            page.get_by_role("button", name="Add another").click()
            if code:
                page.get_by_role("button", name=re.compile("different code")).click()
                page.fill(".sheet input[placeholder*='LOB-E045']", code)
            page.locator(".sheet .btn-ink").click()
            page.wait_for_selector(".sheet", state="detached")
        self.assertEqual(sorted(page.evaluate("window.cvn.store.db.items.map(x => [x.print || '', x.qty])")), [["", 1], ["LOB-E005", 2]])
        self.assertIn("Code on the card LOB-E005", page.inner_text(".rows"))
        # shown for that copy, and found by it
        page.evaluate("location.hash = '#/'")
        page.wait_for_selector(".cards .tile")
        self.assertEqual(sorted(t.split(" ")[0] for t in page.locator(".cards .tile .tile-sub").all_inner_texts()), ["LOB-005", "LOB-E005"])
        page.click("[aria-label='Find in your cards']")
        page.fill("input[aria-label='Find in your cards']", "lob-e")
        page.wait_for_function("document.querySelectorAll('.cards .tile').length === 1")
        page.locator(".cards .tile").click()
        page.wait_for_selector(".slab-code")
        self.assertIn("LOB-E005", page.inner_text(".slab-code"))
        # changed back to the printing's own code: none kept
        page.locator(".rows .row", has_text="LOB-E005").click()
        page.fill(".sheet input[placeholder*='LOB-E045']", "LOB-005")
        page.locator(".sheet .btn-ink", has_text="Save").click()
        page.wait_for_selector(".sheet", state="detached")
        self.assertEqual(sorted(page.evaluate("window.cvn.store.db.items.map(x => x.print || '')")), ["", ""])


if __name__ == "__main__":
    unittest.main()
