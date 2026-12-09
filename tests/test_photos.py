"""Pictures for printings TCGplayer has no photo of, as the old Card Vault did: another printing of the same card (the
same rarity first), a token's card (a field center's), a sealed product's other print run; then the copy of the card's
picture the site keeps (card-images/<plain name>.jpg, YGOPRODeck's); then a drawn stand-in. Shown big, "Similar photo".
Run: python -m unittest discover -s next/tests
"""
import io
import re
import unittest

from test_next import site, sync_playwright, price

try:
    from PIL import Image
except ImportError:
    Image = None

GROUPS = [[1, "Chaos Origins", "CORI", "2026-07-03"], [2, "Yu-Gi-Oh! Tokens", "TKN", "2006-07-20"], [3, "Winner's Pack", "WP", "2026-11-01"]]
# (a product: id, set, name, number, rarity, prices, sealed, no TCGplayer photo; rarities 0 Common 1 Ultra 2 Secret 3 QCSR)
PRODUCTS = [
    [100, 0, "Magician of Dark Chaos", "CORI-EN027", 1, price(10)],
    [101, 0, "Magician of Dark Chaos (Secret Rare)", "CORI-EN027", 2, price(60)],
    [102, 0, "Magician of Dark Chaos (Quarter Century Secret Rare)", "CORI-EN027", 3, price(90), 0, 1],
    [103, 0, "Griffoh", "CORI-ENSP1", 2, price(4), 0, 1],
    [104, 2, "Griffoh", "WP-EN011", 1, price(2)],
    [105, 2, "Griffoh (Secret Rare)", "WP-EN010", 2, price(5)],
    [110, 1, "Field Center Token: Magician of Dark Chaos (Chaos Origins)", "", 4, price(5), 1, 1],
    [120, 2, "Zenet Revelator Nefertari", "WP-EN001", 1, price(3), 0, 1],
    [130, 0, "Chaos Origins Booster Box [1st Edition]", "", 4, price(90), 1, 1],
    [131, 0, "Chaos Origins Booster Box [Unlimited]", "", 4, price(80), 1],
    [140, 0, "Dark Spell", "CORI-EN002", 0, price(0.4)],
    # tokens: one with the same name elsewhere is another picture, and the card a token names isn't the token
    [150, 0, "Token: Yugi", "TKN5-EN047", 1, price(2), 0, 1],
    [151, 2, "Token: Yugi", "TKN4-EN001", 1, price(1)],
    [152, 0, 'Token: Kite and "Number 62: Galaxy-Eyes Prime Photon Dragon"', "TKN5-EN049", 1, price(0.3), 0, 1],
    [153, 2, "Number 62: Galaxy-Eyes Prime Photon Dragon", "WP-EN020", 1, price(4)],
]
CDN = re.compile(r"/product/(\d+)_(200w|in_1000x1000)\.jpg$")


def jpeg():
    b = io.BytesIO()
    Image.new("RGB", (20, 29), (200, 30, 40)).save(b, "JPEG")
    return b.getvalue()


@unittest.skipIf(sync_playwright is None or Image is None, "Playwright or Pillow isn't installed")
class Photos(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.url, cls.stop = site(PRODUCTS, GROUPS)
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch()
        cls.jpg = jpeg()

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()
        cls.stop()

    def open(self, have=(), hosted=()):
        """The app, with TCGplayer having photos of just the products in have (ids, or (id, size)), and the site
        keeping pictures for the names in hosted."""
        ctx = self.browser.new_context(viewport={"width": 673, "height": 957})
        self.addCleanup(ctx.close)
        asked = []

        def cdn(route):
            m = CDN.search(route.request.url)
            asked.append((int(m.group(1)), m.group(2)) if m else route.request.url)
            if m and (int(m.group(1)) in have or (int(m.group(1)), m.group(2)) in have):
                route.fulfill(status=200, content_type="image/jpeg", body=self.jpg)
            else:
                route.fulfill(status=404, body="")

        def kept(route):
            name = route.request.url.rsplit("/", 1)[1][:-4]
            asked.append("kept:" + name)
            if name in hosted:
                route.fulfill(status=200, content_type="image/jpeg", body=self.jpg)
            else:
                route.fulfill(status=404, body="")
        ctx.route("https://tcgplayer-cdn.tcgplayer.com/**", cdn)
        ctx.route("**/card-images/*.jpg", kept)
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(self.url)
        page.wait_for_function("window.cvn && window.cvn.data.info.ready && window.cvn.store.db.loaded", timeout=15000)
        self.addCleanup(lambda: self.assertEqual(errors, []))
        return page, asked

    def slab(self, page, pid):
        page.evaluate("id => { location.hash = '#/card/' + id; }", pid)
        page.wait_for_selector(".slab-label")
        page.wait_for_function("() => { const s = document.querySelector('.slab .sleeve'); return s && (s.querySelector('img') && s.querySelector('img').complete && s.querySelector('img').naturalWidth > 0 || s.querySelector('.stand-in')); }")
        sl = page.locator(".slab .sleeve").first
        img = sl.locator("img")
        return (img.get_attribute("src") if img.count() else None), sl.locator(".similar-tag").count() == 1

    def test_what_stands_in(self):
        page, _ = self.open()
        got = page.evaluate("""async () => (await window.cvn.data.products([102, 103, 110, 120, 130, 140, 150, 152]))
            .map(p => ({id: p.id, noPhoto: p.noPhoto, alt: p.alt || null, pkey: p.pkey || null}))""")
        self.assertEqual(got, [
            {"id": 102, "noPhoto": True, "alt": [100, 101], "pkey": None},       # (the same card's other printings)
            {"id": 103, "noPhoto": True, "alt": [105, 104], "pkey": None},       # (the same rarity first)
            {"id": 110, "noPhoto": True, "alt": [], "pkey": "fieldcentertokenmagicianofdarkchaos"},   # (a field center: not its card's)
            {"id": 120, "noPhoto": True, "alt": [], "pkey": "zenetrevelatornefertari"},   # (no printing has a photo: the site's copy)
            {"id": 130, "noPhoto": True, "alt": [131], "pkey": None},            # (a box: its other print run)
            {"id": 140, "noPhoto": False, "alt": None, "pkey": None},
            {"id": 150, "noPhoto": True, "alt": [], "pkey": "tokenyugi"},          # (not another "Token: Yugi")
            {"id": 152, "noPhoto": True, "alt": [], "pkey": "tokenkiteandnumber62galaxyeyesprimephotondragon"}])   # (not Number 62)

    def test_the_pictures_shown(self):
        page, asked = self.open(have={100, 101, 104, 131, 140}, hosted={"zenetrevelatornefertari"})
        # its own photo, big
        src, similar = self.slab(page, 140)
        self.assertTrue(src.endswith("/product/140_in_1000x1000.jpg"), src)
        self.assertFalse(similar)
        # another printing's, marked
        src, similar = self.slab(page, 102)
        self.assertTrue(src.endswith("/product/100_in_1000x1000.jpg"), src)
        self.assertTrue(similar)
        self.assertNotIn((102, "in_1000x1000"), asked)                                  # (TCGplayer has none of its own: not asked)
        # the same rarity's first; it isn't there, so the next
        src, similar = self.slab(page, 103)
        self.assertTrue(src.endswith("/product/104_in_1000x1000.jpg"), src)
        self.assertLess(asked.index((105, "200w")), asked.index((104, "in_1000x1000")))
        # back on a card with a photo of its own: its own again (not where the last one got to)
        src, similar = self.slab(page, 140)
        self.assertTrue(src.endswith("/product/140_in_1000x1000.jpg"), src)
        # no printing has a photo: the site's copy of the card's picture
        src, similar = self.slab(page, 120)
        self.assertTrue(src.endswith("/card-images/zenetrevelatornefertari.jpg"), src)
        self.assertTrue(similar)
        # a box: its other print run
        src, _ = self.slab(page, 130)
        self.assertTrue(src.endswith("/product/131_in_1000x1000.jpg"), src)

    def test_a_token_with_no_photo_shows_its_name(self):
        page, asked = self.open(have={151, 153})
        src, similar = self.slab(page, 152)
        self.assertIsNone(src)
        self.assertIn("Token: Kite", page.inner_text(".slab .stand-in"))
        self.assertFalse(any(isinstance(a, tuple) and a[0] in (151, 153) for a in asked), asked)   # (never asked for)

    def test_nothing_to_show(self):
        page, _ = self.open(have=set(), hosted=set())
        src, similar = self.slab(page, 120)
        self.assertIsNone(src)
        self.assertIn("Zenet Revelator Nefertari", page.inner_text(".slab .stand-in"))
        self.assertFalse(similar)

    def test_small_pictures(self):
        # in a list of cards: the small ones, and no "Similar photo" label
        page, asked = self.open(have={100, 101, 140})
        page.evaluate("location.hash = '#/add'")
        page.fill("input[type=search]", "magician of dark chaos")
        page.wait_for_function("document.querySelectorAll('.cards .tile img').length >= 3")
        srcs = page.evaluate("[...document.querySelectorAll('.cards .tile img')].map(i => i.getAttribute('src'))")
        self.assertTrue(all(s.endswith("_200w.jpg") for s in srcs if "/product/" in s), srcs)
        self.assertEqual(page.locator(".cards .similar-tag").count(), 0)


if __name__ == "__main__":
    unittest.main()
