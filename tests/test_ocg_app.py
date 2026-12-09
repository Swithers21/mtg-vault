"""Japanese and Korean cards in the new Card Vault (ocg.json and ocg-prices.json, build_ocg.py): found like any card
(by English name, Japanese name, card number, or with "jp"/"kr" to ask for a language), added with no edition to pick,
priced in dollars with where the price is from, pictured with their own photo (else a similar one), a Manga-Style
card's black-and-white and colour versions each their own printing; their sets to start a master set of, by language,
without flooding the new-sets list; and Cards sorted by language and narrowed down by filters, kept between visits.
These use made-up data (test_next.py's English cards, test_ocg_data.py's Japanese and Korean ones).
Run: python -m unittest discover -s next/tests
"""
import re
import unittest

from test_next import site, sync_playwright, GROUPS, price
from test_ocg_data import CARDS, MARKET

# English cards: the same Dark Magician as the Japanese one (a similar photo for it), and Ash Blossom
PRODUCTS = [
    [31, 0, "Dark Magician", "LOB-005", 1, price(25)],
    [32, 0, "Ash Blossom & Joyous Spring", "CORI-EN010", 2, price(5)],
    [33, 0, "Chaos Dragon", "CORI-EN001", 0, price(0.5)],
]
PIXEL_JPG = bytes.fromhex("ffd8ffe000104a46494600010100000100010000ffdb004300080606070605080707070909080a0c140d0c0b0b0c1912130f141d1a1f1e1d1a1c1c20242e2720222c231c1c2837292c30313434341f27393d38323c2e333432ffc0000b080001000101011100ffc4001f0000010501010101010100000000000000000102030405060708090a0bffc400b5100002010303020403050504040000017d01020300041105122131410613516107227114328191a1082342b1c11552d1f02433627282090a161718191a25262728292a3435363738393a434445464748494a535455565758595a636465666768696a737475767778797a838485868788898a92939495969798999aa2a3a4a5a6a7a8a9aab2b3b4b5b6b7b8b9bac2c3c4c5c6c7c8c9cad2d3d4d5d6d7d8d9dae1e2e3e4e5e6e7e8e9eaf1f2f3f4f5f6f7f8f9faffda0008010100003f00fbd3ffd9")


@unittest.skipIf(sync_playwright is None, "Playwright isn't installed")
class JapaneseAndKorean(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.url, cls.stop = site(PRODUCTS, GROUPS, ocg=(CARDS, MARKET))
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch()

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()
        cls.stop()

    def page(self, hash="#/cards", width=673):
        ctx = self.browser.new_context(viewport={"width": width, "height": 957})
        self.addCleanup(ctx.close)
        self.asked = []
        ctx.on("request", lambda r: self.asked.append(r.url))
        ctx.route("https://tcgplayer-cdn.tcgplayer.com/**", lambda r: r.fulfill(status=200, content_type="image/jpeg", body=PIXEL_JPG))
        # (BIGWEB's photos turned away; Yugipedia's scans, kept with the website, there)
        ctx.route("https://image.bigweb.co.jp/**", lambda r: r.fulfill(status=403, body=""))
        ctx.route("**/card-scans/*", lambda r: r.fulfill(status=200, content_type="image/jpeg", body=PIXEL_JPG))
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        self.addCleanup(lambda: self.assertEqual(errors, []))
        page.goto(self.url)
        page.wait_for_function("window.cvn && window.cvn.store.db.loaded && window.cvn.data.info.ready", timeout=15000)
        page.evaluate("h => { location.hash = h; }", hash)
        return page

    def search(self, page, q):
        return page.evaluate("async q => (await window.cvn.data.search(q, {limit: 40, cards: true})).items.map(p => [p.number, p.rarity, p.lang])", q)

    def own(self, page, rows):
        """Copies in the collection: [(number, rarity, extra)]."""
        page.evaluate("""async rows => {
          const items = [];
          for (const [num, rar, extra] of rows) {
            const p = (await window.cvn.data.search(num, {limit: 40, cards: true})).items.find(x => x.number === num && (!rar || x.rarity === rar));
            items.push(Object.assign({id: num + rar, pid: p.id, ed: p.lang === "English" ? "1st Edition" : p.lang, cond: "NM", qty: 1, paid: null, place: "", stock: false, note: "", added: "2026-11-20T10:00:00Z"}, extra || {}));
          }
          window.cvn.store.put("items", items);
        }""", rows)

    def test_found_like_any_card(self):
        page = self.page("#/add")
        # (by card number: every printing of it, the Manga-Style versions each one)
        rows = self.search(page, "YAC1-JP071")
        self.assertEqual(sorted(r[1] for r in rows), ["Secret Rare (Manga Color)", "Secret Rare (Manga Monochrome)", "Ultra Rare (Manga Color)", "Ultra Rare (Manga Monochrome)"])
        self.assertTrue(all(r[2] == "Japanese" for r in rows))
        self.assertEqual(self.search(page, "RC04-K025"), [["RC04-K025", "Secret Rare", "Korean"]])
        # (by name: the English printing first; "jp" or "kr" asks for that language only)
        rows = self.search(page, "dark magician")
        self.assertEqual(rows[0], ["LOB-005", "Ultra Rare", "English"])
        self.assertEqual({r[2] for r in rows}, {"English", "Japanese", "Korean"})
        self.assertEqual({r[2] for r in self.search(page, "dark magician jp")}, {"Japanese"})
        self.assertEqual({r[0] for r in self.search(page, "ash blossom kr")}, {"RC04-K025"})
        # (by its Japanese name)
        self.assertEqual({r[0] for r in self.search(page, "ブラック・マジシャン")}, {"YAC1-JP071"})
        self.assertEqual({r[0] for r in self.search(page, "青眼")}, {"YAC1-JP072"})
        # (and the camera's list of codes has them)
        codes = page.evaluate("async () => [...(await window.cvn.data.allCodes())]")
        self.assertIn("YAC1-JP071", codes)
        self.assertIn("RC04-K025", codes)
        # on the screen: the version first under each picture, so it shows however narrow
        page.fill("input[type=search]", "dark magician jp")
        page.wait_for_function("document.querySelectorAll('.cards .tile').length === 4")
        subs = page.locator(".cards .tile .tile-sub").all_inner_texts()
        self.assertIn("Ultra Mono · YAC1-JP071", subs)
        self.assertIn("Secret Color · YAC1-JP071", subs)

    def test_added_with_no_edition_and_priced_in_dollars(self):
        page = self.page("#/add")
        page.fill("input[type=search]", "YAC1-JP071")
        page.wait_for_function("document.querySelectorAll('.cards .tile').length === 4")
        page.locator(".cards .tile", has_text="Ultra Mono").click()
        page.wait_for_selector(".sheet #addTitle")
        sheet = page.inner_text(".sheet")
        self.assertIn("Ultra Rare (Manga Monochrome)", sheet)
        self.assertIn("$20.00", sheet)
        self.assertIn("BIGWEB's price (Japan), in dollars", sheet)
        self.assertNotIn("Edition", sheet)
        page.locator(".sheet .btn-ink", has_text="Add to collection").click()
        page.wait_for_function("window.cvn.store.db.items.length === 1")
        self.assertEqual(page.evaluate("window.cvn.store.db.items[0].ed"), "Japanese")
        page.evaluate("location.hash = '#/cards'")
        page.wait_for_selector(".worth-value")
        self.assertEqual(page.inner_text(".worth-value"), "$20.00")

    def test_photos(self):
        page = self.page("#/add")
        page.fill("input[type=search]", "YAC1-JP071")
        page.wait_for_function("document.querySelectorAll('.cards .tile').length === 4")
        # (a scan of its own: Yugipedia's, kept with the website)
        color = page.locator(".cards .tile", has_text="Ultra Color").locator("img")
        color.wait_for()
        self.assertTrue(re.search(r"/card-scans/YAC1-JP071-UR-Color\.jpg$", color.get_attribute("src")), color.get_attribute("src"))
        # (BIGWEB's photo, turned away: the English card's, a similar photo)
        page.wait_for_function("[...document.querySelectorAll('.cards .tile')].find(t => t.innerText.includes('Ultra Mono')).querySelector('img').src.includes('tcgplayer-cdn')", timeout=10000)
        # (BIGWEB's photos live in folders named for the first six of the photo's eight digits)
        self.assertTrue(any("image.bigweb.co.jp/new/imgc/035/869/3586935.jpg" in u for u in self.asked), [u for u in self.asked if "bigweb" in u])
        self.assertTrue(any("tcgplayer-cdn.tcgplayer.com/product/31_" in u for u in self.asked))

    def test_the_card_page(self):
        page = self.page()
        self.own(page, [("RC04-K025", "Secret Rare", None)])
        pid = page.evaluate("window.cvn.store.db.items[0].pid")
        page.evaluate("id => { location.hash = '#/card/' + id; }", pid)
        page.wait_for_selector("text=Bunjang's price (Korea), in dollars")
        body = page.inner_text("main") if page.locator("main").count() else page.inner_text("body")
        self.assertIn("$20.00", body)
        self.assertNotIn("Lowest listing", body)
        self.assertEqual(page.locator("a.btn", has_text="TCGplayer").count(), 0)
        self.assertIn("yugipedia.com/index.php?search=RC04-K025", page.locator("a.btn", has_text="Yugipedia").get_attribute("href"))

    def test_a_master_set_of_a_japanese_set(self):
        page = self.page("#/sets")
        page.wait_for_selector("text=Your master sets")
        # (the Japanese and Korean sets aren't new English sets)
        self.assertEqual(page.locator(".new-sets").count(), 0)
        page.evaluate("location.hash = '#/new-set/set'")
        page.wait_for_selector(".rows .row")
        self.assertNotIn("Original Artwork Collection", page.inner_text(".rows"))
        page.get_by_role("button", name="Japanese").click()
        page.wait_for_selector("text=Original Artwork Collection (Japanese)")
        self.assertNotIn("Chaos Origins", page.inner_text(".rows"))
        page.get_by_role("button", name="Korean").click()
        page.wait_for_selector("text=Rarity Collection Quarter Century Edition (Korean)")
        page.get_by_role("button", name="Japanese").click()
        page.locator(".rows .row", has_text="Original Artwork Collection (Japanese)").click()
        page.wait_for_function("location.hash.startsWith('#/set/')")
        page.wait_for_selector("text=0 of 5", timeout=10000)

    def test_sorted_by_language(self):
        page = self.page()
        self.own(page, [("LOB-005", None, None), ("YAC1-JP071", "Secret Rare (Manga Color)", None), ("RC04-K025", "Secret Rare", None)])
        page.wait_for_selector(".tile")
        page.locator(".sort-chip", has_text="Language").click()
        page.wait_for_selector(".group-h h2")
        self.assertEqual(page.locator(".group-h h2").all_inner_texts(), ["English", "Japanese", "Korean"])
        self.assertIn("English, then Japanese, then Korean", page.inner_text(".order-line"))
        page.locator(".sort-chip", has_text="Language").click()
        page.wait_for_function("document.querySelector('.group-h h2').innerText === 'Korean'")
        self.assertEqual(page.locator(".group-h h2").all_inner_texts(), ["Korean", "Japanese", "English"])

    def test_filters(self):
        page = self.page()
        self.own(page, [("LOB-005", None, {"place": "Binder 2"}), ("CORI-EN010", None, {"qty": 2}), ("CORI-EN001", None, {"cond": "LP"}),
                        ("YAC1-JP071", "Secret Rare (Manga Color)", {"place": "Manga binder"}), ("YAC1-JP071", "Ultra Rare (Manga Monochrome)", {"place": "Manga binder"}),
                        ("RC04-K025", "Secret Rare", None)])
        page.wait_for_function("document.querySelectorAll('.tile').length === 6")
        names = lambda: sorted(page.locator(".tile .tile-sub").all_inner_texts())
        page.locator(".filter-btn").click()
        page.wait_for_selector(".filter-sheet")
        # (each kind with what your cards have of it, and how many)
        sheet = page.inner_text(".filter-sheet")
        for word in ("Language", "English", "Japanese", "Korean", "Rarity", "Set", "Location", "Manga binder", "Condition", "Value of each card", "More than one copy"):
            self.assertIn(word, sheet)
        page.locator(".filter-sheet .chip", has_text="Japanese").click()
        self.assertIn("Show 2 cards", page.inner_text(".filter-foot"))
        # (two of a kind: either; two kinds: both)
        page.locator(".filter-sheet .chip", has_text="Korean").click()
        self.assertIn("Show 3 cards", page.inner_text(".filter-foot"))
        page.locator(".filter-sheet .chip", has_text="Secret Rare (Manga Color)").click()
        self.assertIn("Show 1 card", page.inner_text(".filter-foot"))
        page.locator(".filter-foot .btn-ink").click()
        page.wait_for_function("document.querySelectorAll('.tile').length === 1")
        self.assertEqual(names(), ["Secret Color · YAC1-JP071"])
        # (each filter in use a chip to take it off; how much is shown)
        chips = page.locator(".filter-line .chip-off").all_inner_texts()
        self.assertEqual([c.strip() for c in chips], ["Japanese", "Korean", "Secret Color"])
        self.assertIn("Showing 1 card of 7 cards", page.inner_text(".filter-sum"))
        page.locator(".filter-line .chip-off", has_text="Secret Color").click()
        page.wait_for_function("document.querySelectorAll('.tile').length === 3")
        # (kept between visits: once it's saved on the phone (a moment; a busy machine reloading sooner lost it))
        page.wait_for_function("""() => new Promise(res => { const r = indexedDB.open('mtgvault');
          r.onsuccess = () => { const g = r.result.transaction('meta').objectStore('meta').get('settings');
            g.onsuccess = () => { const v = g.result && g.result.v; r.result.close();
              res(!!v && JSON.stringify(v.cardsFilter) === JSON.stringify(window.cvn.store.db.settings.cardsFilter)); };
            g.onerror = () => res(false); };
          r.onerror = () => res(false); })""", timeout=10000)
        page.reload()
        page.wait_for_function("window.cvn && window.cvn.store.db.loaded && window.cvn.data.info.ready", timeout=15000)
        page.wait_for_function("document.querySelectorAll('.tile').length === 3")
        self.assertEqual(page.inner_text(".filter-btn .chip-n"), "2")
        page.get_by_role("button", name="Clear filters").click()
        page.wait_for_function("document.querySelectorAll('.tile').length === 6")
        self.assertEqual(page.locator(".filter-sum").count(), 0)
        # the rest: a place, a condition, a price range, more than one copy
        def only(setup, want):
            page.locator(".filter-btn").click()
            page.wait_for_selector(".filter-sheet")
            setup()
            page.locator(".filter-foot .btn-ink").click()
            page.wait_for_function("n => document.querySelectorAll('.tile').length === n", arg=len(want))
            self.assertEqual(names(), sorted(want))
            page.evaluate("window.cvn.store.setSetting('cardsFilter', null)")
            page.wait_for_function("document.querySelectorAll('.tile').length === 6")
        only(lambda: page.locator(".filter-sheet .chip", has_text="Binder 2").click(), ["LOB-005 · Ultra"])
        only(lambda: page.locator(".filter-sheet .chip", has_text="Lightly Played").click(), ["CORI-EN001 · Common"])
        only(lambda: page.fill(".filter-sheet input[aria-label='Value from']", "21"), ["LOB-005 · Ultra", "Secret Color · YAC1-JP071"])
        only(lambda: (page.fill(".filter-sheet input[aria-label='Value from']", "1"), page.fill(".filter-sheet input[aria-label='Value up to']", "20")),
             ["CORI-EN010 · Secret", "Ultra Mono · YAC1-JP071", "RC04-K025 · Secret"])
        only(lambda: page.locator(".filter-sheet .chip", has_text="More than one copy").click(), ["CORI-EN010 · Secret"])
        only(lambda: page.locator(".filter-sheet .row", has_text="Original Artwork Collection (Japanese)").click(), ["Secret Color · YAC1-JP071", "Ultra Mono · YAC1-JP071"])


if __name__ == "__main__":
    unittest.main()
