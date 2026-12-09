"""Checklists of your own built from rules, so they keep themselves up to date: card numbers (ranges work, and every
rarity of each number counts: how the chibi cards are found, since TCGplayer's names don't say "chibi"), names with
some words (an archetype), rarities (every Quarter Century Secret Rare); ready-made starting points; changing the rules
later; leaving a card out and putting it back.  Run: python -m unittest discover -s next/tests
"""
import unittest

from test_next import site, sync_playwright, price

GROUPS = [[1, "Battles of Legend: Monster Mayhem", "BLMM", "2025-06-13"], [2, "Legendary 5D's Decks", "L5DD", "2025-11-21"],
          [3, "Legend of Blue Eyes White Dragon", "LOB", "2002-03-08"], [4, "Other Set", "OTH", "2026-01-01"]]
# (rarities: 0 Common, 1 Ultra Rare, 2 Secret Rare, 3 Quarter Century Secret Rare)
PRODUCTS = [
    [100, 0, "Blue-Eyes White Dragon", "BLMM-EN001", 1, price(3)],
    [101, 0, "Blue-Eyes White Dragon (Secret Rare)", "BLMM-EN001", 2, price(20)],
    [102, 0, "Skull Servant", "BLMM-EN002", 1, price(1)],
    [103, 0, "Skull Servant (Secret Rare)", "BLMM-EN002", 2, price(9)],
    [104, 0, "Some Other Card", "BLMM-EN011", 0, price(0.2)],
    [110, 1, "Token (Yusei)", "L5DD-ENS04", 2, price(4)],
    [111, 1, "Token (Akiza)", "L5DD-ENS05", 2, price(4)],
    [112, 1, "Token (Crow)", "L5DD-ENS06", 2, price(4)],
    [113, 1, "Stardust Charge Warrior", "L5DD-EN004", 0, price(0.3)],   # (not L5DD-ENS04)
    [120, 2, "Blue-Eyes White Dragon", "LOB-001", 1, price(90)],
    [121, 2, "Dark Magician", "LOB-005", 1, price(40)],
    [130, 3, "Blue-Eyes Alternative White Dragon", "OTH-EN001", 3, price(30)],
    [131, 3, "Kuriboh", "OTH-EN002", 3, price(12)],
    [140, 0, "Battles of Legend: Monster Mayhem Box", "", 4, price(60), 1],
]


@unittest.skipIf(sync_playwright is None, "Playwright isn't installed")
class Rules(unittest.TestCase):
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
        ctx = self.browser.new_context(viewport={"width": 673, "height": 957})
        self.addCleanup(ctx.close)
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(self.url + hash_)
        page.wait_for_function("window.cvn && window.cvn.data.info.ready && window.cvn.store.db.loaded", timeout=15000)
        self.addCleanup(lambda: self.assertEqual(errors, []))
        return page

    def find(self, page, rules):
        return page.evaluate("r => window.cvn.data.ruleCards(r).then(x => ({ids: x.items.map(p => p.id), total: x.total, cards: x.cards}))", rules)

    def tags(self, page):
        return [t.strip() for t in page.locator(".pocket-tag span").all_text_contents()]

    def test_what_rules_find(self):
        page = self.open()
        # card numbers: every rarity of each, ranges written different ways; the oldest set first
        got = self.find(page, {"numbers": "BLMM-EN001-002, L5DD-ENS04 to ENS06"})
        self.assertEqual(got, {"ids": [100, 101, 102, 103, 110, 111, 112], "total": 7, "cards": 5})
        self.assertEqual(self.find(page, {"numbers": "blmm-en001 - BLMM-EN002"})["total"], 4)
        self.assertEqual(self.find(page, {"numbers": "L5DD-EN004"})["ids"], [113])     # (EN004 and ENS04 are different cards)
        # names with some words: an archetype, in any set
        self.assertEqual(self.find(page, {"words": "Blue-Eyes"})["ids"], [120, 100, 101, 130])
        # just a rarity: every printing in it
        self.assertEqual(self.find(page, {"rarities": ["Quarter Century Secret Rare"]})["ids"], [130, 131])
        # a name and a rarity together: just those
        self.assertEqual(self.find(page, {"words": "blue eyes", "rarities": ["Ultra Rare"]})["ids"], [120, 100])
        # (sealed products never count; nothing matching is nothing)
        self.assertEqual(self.find(page, {"words": "monster mayhem"})["total"], 0)
        self.assertEqual(self.find(page, {"numbers": "XXXX-EN001"})["total"], 0)

    def test_making_one_from_a_ready_made_start(self):
        page = self.open("#/new-set/custom")
        page.wait_for_selector(".rules")
        page.locator(".chip", has_text="Chibi art cards").click()
        self.assertEqual(page.input_value("input[placeholder='Chibi cards']"), "Chibi art cards")
        self.assertIn("BLMM-EN001-010", page.input_value("textarea"))
        page.wait_for_function("document.querySelector('.rules-found b') && document.querySelector('.rules-found b').textContent === '7 printings'")
        self.assertIn("of 5 cards", page.inner_text(".rules-found"))
        page.locator(".btn-ink", has_text="Make the checklist").click()
        page.wait_for_function("document.querySelectorAll('.pocket').length === 7")
        lst = page.evaluate("window.cvn.store.db.lists[0]")
        self.assertEqual((lst["kind"], lst["name"], lst["pids"]), ("custom", "Chibi art cards", []))      # (rules, not a frozen list)
        self.assertIn("The card numbers you listed, in every rarity.", page.inner_text(".rules-line"))
        self.assertEqual(self.tags(page)[:2], ["BLMM-EN001 Ultra", "BLMM-EN001 Secret"])                 # (whole numbers: cards from several sets)
        self.assertIn("0 of 7", page.inner_text(".worth"))

    def test_changing_the_rules_and_adding_by_hand(self):
        page = self.open()
        page.evaluate("() => { window.cvn.store.put('lists', {id: 'c', kind: 'custom', name: 'Mine', pids: [121, 100], every: [], rules: {numbers: 'BLMM-EN001'}, added: '2026-12-01'}); }")
        page.evaluate("location.hash = '#/set/c'")
        page.wait_for_function("document.querySelectorAll('.pocket').length === 3")   # (BLMM-EN001 in 2 rarities, and Dark Magician; 100 not twice)
        page.locator(".rules-line .link", has_text="Change").click()
        page.fill(".sheet input[aria-label='Names with']", "kuriboh")
        page.locator(".sheet .chip", has_text="Quarter Century Secret Rare").click()
        page.wait_for_function("document.querySelector('.sheet .rules-found b') && document.querySelector('.sheet .rules-found b').textContent === '1 printing'")
        page.locator(".sheet .btn-ink", has_text="Save").click()
        # (the rules now find just Kuriboh; the two added by hand stay)
        page.wait_for_function("[...document.querySelectorAll('.pocket-tag span')].some(s => s.textContent.includes('OTH-EN002'))")
        self.assertEqual(sorted(self.tags(page)), ["BLMM-EN001 Ultra", "LOB-005 Ultra", "OTH-EN002 QCSR"])
        self.assertIn("in Quarter Century Secret Rare", page.inner_text(".rules-line"))
        page.click(".toast button")                                                    # (Undo)
        page.wait_for_function("[...document.querySelectorAll('.pocket-tag span')].some(s => s.textContent.includes('BLMM-EN001 Secret'))")
        # a checklist with no rules yet says how to build one
        page.evaluate("() => { window.cvn.store.put('lists', {id: 'd', kind: 'custom', name: 'Empty', pids: [], every: [], added: '2026-12-01'}); }")
        page.evaluate("location.hash = '#/set/d'")
        page.wait_for_selector(".rules-line")
        self.assertIn("Build it from rules", page.inner_text(".rules-line"))

    def test_leaving_a_card_out(self):
        page = self.open()
        page.evaluate("() => { window.cvn.store.put('lists', {id: 'c', kind: 'custom', name: 'Blue-Eyes', pids: [], every: [], rules: {words: 'blue-eyes'}, added: '2026-12-01'}); }")
        page.evaluate("location.hash = '#/set/c'")
        page.wait_for_function("document.querySelectorAll('.pocket').length === 4")
        page.click("[aria-label='Binder layout']")
        page.locator(".sheet .btn-ink", has_text="Arrange the pockets").click()
        page.locator(".pocket[aria-label^='Blue-Eyes Alternative White Dragon']").click()
        page.locator(".arrange-bar button", has_text="Leave out").click()
        page.wait_for_function("document.querySelectorAll('.pocket').length === 3")
        self.assertEqual(page.evaluate("window.cvn.store.db.lists[0].skip"), [130])
        page.locator(".arrange-bar .arrange-done").click()
        page.click("[aria-label='Binder layout']")
        page.locator(".sheet .btn", has_text="Put back 1 left-out card").click()
        page.wait_for_function("document.querySelectorAll('.pocket').length === 4")
        self.assertEqual(page.evaluate("window.cvn.store.db.lists[0].skip"), [])

    def test_summaries(self):
        page = self.open()
        got = page.evaluate("""async () => {
            const m = await import(new URL('js/screens/rules.js', location.href));
            return [m.rulesSummary({numbers: 'BLMM-EN001'}), m.rulesSummary({words: 'Blue-Eyes', rarities: ['Ultra Rare', 'Secret Rare']}),
                    m.rulesSummary({rarities: ['Ghost Rare']}), m.rulesSummary({numbers: 'X-1', words: 'Kuriboh'}), m.hasRules({numbers: '  ', rarities: []})];
        }""")
        self.assertEqual(got, ["The card numbers you listed, in every rarity.", "Names with “Blue-Eyes”, in Ultra Rare and Secret Rare.",
                               "Every Ghost Rare.", "The card numbers you listed and names with “Kuriboh”, in every rarity.", False])


if __name__ == "__main__":
    unittest.main()
