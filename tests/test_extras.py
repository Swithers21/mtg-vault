"""A master set's extras: its promos ("BETB-ENSP1"), its tokens, and its field center cards, which TCGplayer files in
its "Yu-Gi-Oh! Tokens" group (the data builder links them to their set by the set named in them, or by the card on
them). In binder order after the set's cards, each with a button to leave tokens or field centers out.
Run: python -m unittest discover -s next/tests
"""
import unittest

from test_next import site, sync_playwright, price, tcg_data, build_data

GROUPS = [[10, "Beyond the Brave", "BETB", "2026-10-09"], [11, "Yu-Gi-Oh! Tokens", "TKN", "2006-07-20"],
          [12, "Chaos Origins", "CORI", "2026-07-03"], [13, "Starstrike Blast", "STBL", "2009-05-12"],
          [14, "Sneak Preview Series 5", "STBL-ENSP", "2009-05-12"], [15, "Doom of Dimensions", "DOOD", "2025-07-01"]]
# (rarities, as test_next has them: 0 Common, 1 Ultra Rare, 2 Secret Rare, 3 Quarter Century Secret Rare, 4 none)
PRODUCTS = [
    # Beyond the Brave: two printings of a card, a common, its Premiere promo, a token (numbered, as TCGplayer files
    # the new sets' tokens), a card about tokens that isn't one, and a booster box
    [100, 0, "Red-Eyes Black Dragon Exceed", "BETB-EN036", 1, price(2)],
    [101, 0, "Red-Eyes Black Dragon Exceed (Quarter Century Secret Rare)", "BETB-EN036", 3, price(80)],
    [102, 0, "Dark Time Wizard (Secret Rare)", "BETB-ENSP1", 2, price(25)],
    [103, 0, "Fisherman", "BETB-EN100", 0, price(0.5)],
    [104, 0, "Token: Joey and Red-Eyes Black Dragon", "TKN5-EN052", 1, price(300)],
    [106, 0, "Token Stampede", "BETB-EN050", 0, price(0.3)],
    [105, 0, "Beyond the Brave Booster Box [1st Edition]", "", 4, price(90), 1],
    # TCGplayer's tokens group: field center cards
    [150, 1, "Field Center Token: Red-Eyes Black Dragon Exceed", "", 4, price(6), 1],            # (Beyond the Brave's card)
    [151, 1, "Field Center Token: Magician of Dark Chaos (Chaos Origins)", "", 4, price(5), 1],   # (says its set)
    [156, 1, "Field Center Token: Starstrike Blast Premiere! Event", "", 4, price(4), 1],         # (a Premiere's)
    [155, 1, "Field Center Token: Doom Dragon (Doom of Dimension)", "", 4, price(3), 1],          # (the set, near enough)
    [90000, 1, "Field Center Token: Red Dragon Archfiend", "", 4, price(3), 1],                    # (an old card: no set)
    [153, 1, "Official Judge Field Center Token: Dark Magician", "", 4, price(9), 1],             # (judges': no set)
    [154, 1, "Field Center Token: Queen's Knight (Yu-Gi-Oh! Day)", "", 4, price(2), 1],           # (an event's: no set)
    [200, 2, "Magician of Dark Chaos", "CORI-EN027", 1, price(10)],
    [201, 2, "Griffoh", "CORI-ENSP1", 2, price(4)],
    # an old set, whose Sneak Preview promo TCGplayer keeps in a group of its own
    [300, 3, "Red Dragon Archfiend", "STBL-EN001", 0, price(1)],
    [301, 3, "Archfiend Empress", "STBL-EN020", 1, price(5)],
    [400, 4, "Archfiend Empress", "STBL-ENSP1", 1, price(7)],
    [500, 5, "Doom Dragon", "DOOD-EN001", 0, price(1)],
]


class Links(unittest.TestCase):
    def test_field_centers_and_promos_go_with_their_sets(self):
        catalog, _ = build_data.build(tcg_data(PRODUCTS, GROUPS))
        self.assertEqual(catalog["links"], {"10": [150], "12": [151], "13": [156, 400], "15": [155]})

    def test_set_names_loosely(self):
        for a, b in (("Doom of Dimension", "Doom of Dimensions"), ("Duelist Advanced", "Duelist's Advance"),
                     ("Infinite Forbidden", "The Infinite Forbidden"), ("Battles of Legend Monster Mayhem", "Battles of Legend: Monster Mayhem"),
                     ("Dawn Of Majesty", "Dawn of Majesty")):
            self.assertEqual(build_data.set_key(a), build_data.set_key(b))
        self.assertNotEqual(build_data.set_key("Chaos Origins"), build_data.set_key("Battle of Chaos"))


@unittest.skipIf(sync_playwright is None, "Playwright isn't installed")
class MasterSetExtras(unittest.TestCase):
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

    def open(self, hash_=""):
        ctx = self.browser.new_context(viewport={"width": 390, "height": 844})
        self.addCleanup(ctx.close)
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(self.url + hash_)
        page.wait_for_function("window.cvn && window.cvn.data.info.ready && window.cvn.store.db.loaded", timeout=15000)
        self.addCleanup(lambda: self.assertEqual(errors, []))
        return page

    def start(self, page, code, name):
        page.evaluate("location.hash = '#/new-set/set'")
        page.fill("input[type=search]", code)
        page.locator(".rows .row", has_text=name).click()
        page.wait_for_selector(".pocket")

    def tags(self, page):
        return [t.strip() for t in page.locator(".pocket-tag span").all_inner_texts()]

    def test_promo_tokens_and_field_center_in_binder_order(self):
        page = self.open()
        self.start(page, "betb", "Beyond the Brave")
        page.wait_for_function("document.querySelectorAll('.pocket').length === 7")
        # the set's cards in number order (Token Stampede is a card), then its promo, its token, its field center
        self.assertEqual(self.tags(page), ["EN036 Ultra", "EN036 QCSR", "EN050 Common", "EN100 Common", "ENSP1 Secret", "TKN5-EN052 Token", "Field center"])
        self.assertIn("0 of 7", page.inner_text(".worth"))
        self.assertIn("Every card in every rarity, plus 1 promo, 1 token and 1 field center card.", page.inner_text("#main"))
        # having the field center counts
        page.evaluate("() => { window.cvn.store.put('items', {id: 'a', pid: 150, ed: 'Unlimited', cond: 'NM', qty: 1, place: '', stock: false, added: '2026-12-01'}); }")
        page.wait_for_function("document.querySelector('.worth').innerText.includes('1 of 7')")
        # leaving field centers out, then tokens
        page.locator(".chip", has_text="Field centers").click()
        page.wait_for_function("document.querySelectorAll('.pocket').length === 6")
        self.assertIn("plus 1 promo and 1 token.", page.inner_text("#main"))
        self.assertEqual(page.evaluate("window.cvn.store.db.lists[0].centers"), False)
        page.locator(".chip", has_text="Tokens").click()
        page.wait_for_function("document.querySelectorAll('.pocket').length === 5")
        self.assertIn("plus 1 promo.", page.inner_text("#main"))
        self.assertNotIn("TKN5-EN052 Token", self.tags(page))
        page.locator(".chip", has_text="Field centers").click()
        page.wait_for_function("document.querySelectorAll('.pocket').length === 6")
        self.assertEqual(self.tags(page)[-1], "Field center")

    def test_a_master_set_started_before_field_centers_counts_them(self):
        page = self.open()
        page.evaluate("() => { window.cvn.store.put('lists', {id: 'old', kind: 'set', setId: 12, code: 'CORI', name: 'Chaos Origins', tokens: true, extra: [151], skip: [], added: '2026-11-01'}); }")
        page.evaluate("location.hash = '#/set/old'")
        page.wait_for_function("document.querySelectorAll('.pocket').length === 3")   # (the field center added by hand isn't counted twice)
        self.assertEqual(self.tags(page), ["EN027 Ultra", "ENSP1 Secret", "Field center"])
        self.assertEqual(page.locator(".chip", has_text="Tokens").count(), 0)            # (this set has none)

    def test_an_old_sets_sneak_preview_promo_and_premiere_field_center(self):
        page = self.open()
        self.start(page, "stbl", "Starstrike Blast")
        page.wait_for_function("document.querySelectorAll('.pocket').length === 4")
        self.assertEqual(self.tags(page), ["EN001 Common", "EN020 Ultra", "STBL-ENSP1 Ultra", "Field center"])
        self.assertIn("plus 1 promo and 1 field center card.", page.inner_text("#main"))

    def test_field_center_page_and_chase_cards(self):
        page = self.open("#/card/150")
        page.wait_for_selector(".slab-label")
        self.assertEqual(page.inner_text("header.top h1"), "Beyond the Brave")
        self.assertIn("Field center", page.inner_text(".slab-code"))
        self.assertNotIn("TKN", page.inner_text(".slab-code"))                         # (TCGplayer's tokens group: not shown)
        # the market's chase cards are the set's cards: not its token, however dear
        chase = page.evaluate("""async () => { const s = (await window.cvn.data.sets()).find(x => x.id === 10);
            return (await window.cvn.data.setMarket(s.i)).chase.map(p => p.id); }""")
        self.assertEqual(chase, [101, 102, 100, 103, 106])
        # finding a token when adding: labelled a token
        page.evaluate("location.hash = '#/add'")
        page.fill("input[type=search]", "joey and red-eyes")
        page.wait_for_selector(".cards .tile")
        self.assertIn("TKN5-EN052 · Token", page.inner_text(".cards"))

    def test_finding_promos_by_code_and_field_centers_as_cards(self):
        page = self.open()
        find = lambda q: page.evaluate("async q => (await window.cvn.data.search(q, {limit: 48, cards: true})).items.map(p => p.id)", q)
        for q in ("BETB-ENSP1", "betbensp1", "betb ensp1"):
            self.assertEqual(find(q), [102], q)
        self.assertEqual(find("STBL-ENSP1"), [400])
        self.assertEqual(find("CORI-ENSP1"), [201])
        self.assertEqual(sorted(find("BETB-EN036")), [100, 101])                          # (as before)
        self.assertEqual(find("field center card red-eyes"), [150])
        self.assertEqual(find("Field Center Card Magician of Dark Chaos"), [151])
        # on the add screen, what was "Nothing matches"
        page.evaluate("location.hash = '#/add'")
        page.fill("input[type=search]", "BETB-ENSP1")
        page.wait_for_selector(".cards .tile")
        self.assertIn("Dark Time Wizard", page.inner_text(".cards"))


if __name__ == "__main__":
    unittest.main()
