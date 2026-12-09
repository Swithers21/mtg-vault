"""MTG Vault in a real browser, with made-up card data (harness.py): every tab opens without an error; finding a card by
its name, its set and number every way it's typed, and its Japanese name; adding a foil copy; the card page; a master
set with foils counted apart and its extras taken in; your own deck pasted in, and a tournament deck; and a deck list
read the way Moxfield, Arena and MTGO write them.  Run: python -m unittest discover -s tests
"""
import unittest

from harness import site, open_app, sync_playwright


@unittest.skipIf(sync_playwright is None, "Playwright isn't installed")
class App(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.url, cls.stop = site()
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch()

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()
        cls.stop()

    def open(self, **kw):
        ctx, page, errs = open_app(self.browser, self.url, **kw)
        self.addCleanup(ctx.close)
        self.addCleanup(lambda: self.assertEqual(errs, []))
        return page

    def search(self, page, q):
        return page.evaluate("async q => (await window.cvn.data.search(q)).items.map(p => [p.id, p.number, p.lang])", q)

    def test_every_tab_opens(self):
        page = self.open()
        for tab in ["cards", "sets", "decks", "decks/build", "decks/mine", "market", "hunt", "shop", "add", "settings", "new-set/set", "new-set/custom", "insights", "show"]:
            page.evaluate("t => location.hash = '#/' + t", tab)
            page.wait_for_timeout(250)
        self.assertIn("MTG Vault", page.title())

    def test_finding_cards(self):
        page = self.open()
        for q in ["DSK-107", "dsk 107", "dsk107", "dsk/107", "107 dsk", "DSK-0107"]:
            got = self.search(page, q)
            self.assertTrue(got and got[0][1] == "DSK-107" and got[0][2] == "English", q + ": " + str(got[:2]))
        # (the Japanese printing after the English one)
        self.assertEqual([x[2] for x in self.search(page, "dsk 107")[:2]], ["English", "Japanese"])
        self.assertEqual(self.search(page, "dmu 107")[0][0], 1401)
        self.assertEqual(self.search(page, "tdsk 12")[0][1], "TDSK-12")
        # (by name, the newest printings first; a double-faced card by its front)
        self.assertEqual(self.search(page, "fable of the mirror")[0][0], 1301)
        names = self.search(page, "kaito bane")
        self.assertEqual(names[0][0], 1001)
        self.assertIn(1201, [x[0] for x in names])
        # (a Japanese name; "japanese" as a word asks for Japanese printings)
        self.assertEqual(self.search(page, "海東")[0][2], "Japanese")
        self.assertTrue(all(x[2] == "Japanese" for x in self.search(page, "kaito japanese")))
        p = page.evaluate("async () => (await window.cvn.data.search('dsk 220 jp')).items[0]")
        self.assertEqual(p["ja"], "悪夢の災い魔、海東")
        self.assertIn("cards.scryfall.io/normal/front/0/d/0d3c6a5e-1111", p["pic"])
        self.assertEqual(p["prices"]["Foil"]["m"], 15)

    def test_adding_a_foil(self):
        page = self.open()
        page.evaluate("location.hash = '#/add'")
        page.fill("input[type=search]", "kaito bane")
        page.locator(".tile", has_text="DSK-354").first.click()
        page.wait_for_selector(".sheet")
        self.assertIn("Showcase", page.inner_text(".sheet"))
        page.locator(".sheet .chip", has_text="Foil").click()
        page.locator(".sheet button", has_text="Add to collection").click()
        item = page.evaluate("window.cvn.store.db.items[0]")
        self.assertEqual((item["pid"], item["ed"], item["qty"]), (1002, "Foil", 1))
        page.evaluate("location.hash = '#/cards'")
        page.wait_for_selector(".tile")
        self.assertIn("$20.00", page.inner_text(".worth"))

    def test_card_page(self):
        page = self.open()
        page.evaluate("location.hash = '#/card/1002'")
        page.wait_for_selector(".slab-code")
        label = page.inner_text(".slab-code")
        self.assertIn("DSK-354", label)
        self.assertIn("Showcase", label)
        self.assertEqual(page.inner_text(".slab-name").strip(), "Kaito, Bane of Nightmares")
        link = page.get_attribute("a:has-text('Scryfall')", "href")
        self.assertEqual(link, "https://scryfall.com/card/dsk/354")
        self.assertIn("Other printings", page.inner_text("main"))

    def test_master_set_with_foils_and_extras(self):
        page = self.open()
        page.evaluate("""() => window.cvn.store.put('items', [
          {id: 'a', pid: 1001, ed: 'Normal', cond: 'NM', qty: 1, place: '', stock: false, added: '2026-12-01'},
          {id: 'b', pid: 1004, ed: 'Foil', cond: 'NM', qty: 1, place: '', stock: false, added: '2026-12-01'}])""")
        page.evaluate("location.hash = '#/new-set/set'")
        page.fill("input[type=search]", "dsk")
        page.locator(".row", has_text="Duskmourn: House of Horror").filter(has_not_text="Commander").first.click()
        page.wait_for_selector(".pocket")
        # (cards, versions and the token; not sealed product: 6 printings)
        self.assertIn("2 of 6", page.inner_text(".worth"))
        page.locator(".seg .chip", has_text="Foils too").click()
        page.wait_for_function("document.querySelector('.worth').innerText.includes('of 9')")
        # (Kaito has a non-foil copy, Live or Die a foil one: each fills its own pocket; the Plains has no foil, the
        # textured foil Kaito is only foil, the token stays one pocket)
        self.assertIn("2 of 9", page.inner_text(".worth"))
        self.assertEqual(page.locator(".pocket.missing", has_text="Foil").count(), 3)
        page.locator(".seg .chip", has_text="Commander decks").click()
        page.wait_for_function("document.querySelector('.worth').innerText.includes('of 11')")
        page.locator(".seg .chip", has_text="Promo Pack").click()
        page.wait_for_function("document.querySelector('.worth').innerText.includes('of 12')")
        lst = page.evaluate("window.cvn.store.db.lists[0]")
        self.assertTrue(lst["foils"])
        self.assertEqual(sorted(lst["extras"]), [101, 102])

    def test_my_deck(self):
        page = self.open()
        page.evaluate("""() => window.cvn.store.put('items', [{id: 'a', pid: 1401, ed: 'Normal', cond: 'NM', qty: 2, place: '', stock: false, added: '2026-12-01'}])""")
        page.evaluate("location.hash = '#/decks/mine'")
        page.locator("button", has_text="Add a deck").first.click()
        page.fill(".sheet input.input", "Sheoldred deck")
        page.fill("textarea.deck-paste", "Deck\n4 Sheoldred, the Apocalypse (DMU) 107 *F*\n4 Lightning Bolt\n2 Fable of the Mirror-Breaker\n1 Not A Real Card\n20 Swamp\n\nSideboard\n2 Sol Ring")
        page.locator(".sheet button", has_text="Add the deck").click()
        page.wait_for_selector(".deck-have")
        have = page.inner_text(".deck-have")
        self.assertIn("22 of 33", have.replace("\n", " "))   # (2 Sheoldred and the 20 basic lands)
        self.assertIn("Not A Real Card", page.inner_text(".deck-unknown"))
        missing = page.inner_text(".rows")
        self.assertIn("Lightning Bolt", missing)
        self.assertIn("Need 2 more (you have 2 of 4)", missing)
        self.assertEqual(page.evaluate("window.cvn.store.db.decks.length"), 1)
        page.evaluate("location.hash = '#/decks/mine'")
        page.wait_for_selector(".deck-row .deck-n")
        self.assertIn("22/33", page.inner_text(".deck-row"))

    def test_tournament_deck(self):
        page = self.open()
        page.evaluate("location.hash = '#/decks/all'")
        page.locator(".format-row", has_text="Standard").click()
        page.locator(".deck-row", has_text="Rakdos Midrange").click()
        page.wait_for_selector(".deck-have")
        self.assertIn("Standard Challenge 32", page.inner_text(".deck-where"))
        self.assertEqual(page.get_attribute("a:has-text('See it on MTGO')", "href"), "https://www.mtgo.com/decklist/standard-challenge-32-2026-11-30#deck_a")
        self.assertIn("Sideboard", page.inner_text("main"))

    def test_reading_lists(self):
        page = self.open()
        r = page.evaluate("""async () => (await import('./js/decklist.js')).parseList(
          'Commander\\n1 Kaito, Bane of Nightmares\\n\\nDeck\\n1x Sol Ring (DMU) 236\\n1 Lightning Bolt *F*\\nSB: 2 Duress\\n\\nMaybeboard\\n1 Nope')""")
        self.assertEqual(r["commander"], [["Kaito, Bane of Nightmares", 1]])
        self.assertEqual(r["main"], [["Sol Ring", 1], ["Lightning Bolt", 1]])
        self.assertEqual(r["side"], [["Duress", 2]])
        # (MTGO's way: no headings, a blank line before the sideboard)
        r = page.evaluate("""async () => (await import('./js/decklist.js')).parseList('4 Lightning Bolt\\n20 Mountain\\n\\n3 Pyroblast')""")
        self.assertEqual(r["main"], [["Lightning Bolt", 4], ["Mountain", 20]])
        self.assertEqual(r["side"], [["Pyroblast", 3]])

    def test_pricecharting_key_from_card_vault(self):
        ctx = self.browser.new_context()
        self.addCleanup(ctx.close)
        page = ctx.new_page()
        page.goto(self.url + "index.html?blank")
        page.evaluate("localStorage.setItem('cvn.pcKey', 'abc123')")
        page.goto(self.url)
        page.wait_for_function("window.cvn && window.cvn.data.info.ready")
        self.assertEqual(page.evaluate("localStorage.getItem('mtgv.pcKey')"), "abc123")
        # (removed here: it stays removed, Card Vault's key or not)
        page.evaluate("async () => (await import('./js/pricecharting.js')).setPcKey('')")
        page.reload()
        page.wait_for_function("window.cvn && window.cvn.data.info.ready")
        self.assertIsNone(page.evaluate("localStorage.getItem('mtgv.pcKey')"))

    def test_own_google_sign_in_page(self):
        ctx = self.browser.new_context()
        self.addCleanup(ctx.close)
        page = ctx.new_page()
        # (signing in from MTG Vault itself: Google comes back to its own page, which keeps the sign-in and goes back)
        page.goto(self.url + "index.html?blank")
        page.evaluate("localStorage.setItem('mtgv.gdriveState', 's1'); localStorage.setItem('mtgv.gdrivePending', 'resume')")
        page.goto(self.url + "oauth.html#access_token=tok123&expires_in=3600&state=s1")
        page.wait_for_url(self.url, timeout=10000)
        tok = page.evaluate("JSON.parse(localStorage.getItem('mtgv.gdriveToken'))")
        self.assertEqual(tok["token"], "tok123")
        self.assertIsNone(page.evaluate("localStorage.getItem('cardvault.v2.gdriveToken')"), "Card Vault's sign-in left alone")
        # (one that didn't come from MTG Vault on this device isn't kept)
        page.evaluate("localStorage.removeItem('mtgv.gdriveToken'); localStorage.setItem('mtgv.gdriveState', 's2')")
        page.goto(self.url + "oauth.html#access_token=evil&expires_in=3600&state=nope")
        page.wait_for_timeout(500)
        self.assertIsNone(page.evaluate("localStorage.getItem('mtgv.gdriveToken')"))
        self.assertIn("Not signed in", page.inner_text("h1"))
        # (and the address MTG Vault gives Google is its own page)
        page.goto(self.url)
        page.wait_for_function("window.cvn && window.cvn.sync")
        url = page.evaluate("window.cvn.sync.signInAddress()")
        self.assertIn("redirect_uri=" + __import__("urllib.parse").parse.quote(self.url + "oauth.html", safe=""), url)

    def test_market(self):
        page = self.open()
        page.evaluate("location.hash = '#/market/100'")
        page.wait_for_function("document.querySelector('main').innerText.includes('Play Booster Display')")
        text = page.inner_text("main")
        self.assertIn("Play Booster Display", text)
        self.assertIn("Kaito", text)

    def test_phone_size(self):
        page = self.open(width=390, height=844)
        page.evaluate("location.hash = '#/card/1401'")
        page.wait_for_selector(".slab-code")
        self.assertLessEqual(page.evaluate("document.documentElement.scrollWidth"), 390)


if __name__ == "__main__":
    unittest.main()
