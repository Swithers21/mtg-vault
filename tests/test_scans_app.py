"""Yugipedia's scans of English tokens and field center cards in the new Card Vault (scans.json, build_scans.py), and
the Wrong photo button: a token or field center card TCGplayer has no photo of shows its scan (one found by name
tagged as a similar photo); a TCGplayer photo marked as the wrong card's isn't shown, the scan, another printing's
photo or the card's name instead, kept between visits and undone the same way (going across devices: test_sync.py).
These use made-up data. Run: python -m unittest discover -s next/tests
"""
import json
import os
import tempfile
import unittest

from test_next import site, sync_playwright, GROUPS, price, build_scans
from test_ocg_app import PIXEL_JPG

PRODUCTS = [
    [11, 0, "Magician of Dark Chaos (Secret Rare)", "CORI-EN027", 2, price(60)],
    [12, 0, "Magician of Dark Chaos", "CORI-EN027", 1, price(10)],
    [15, 0, "Dark Spell", "CORI-EN002", 0, price(0.4)],
    [16, 0, "Chaos Origins Booster Box", "", 4, price(90), 1],
    [41, 0, "Token: Sheep", "", 4, price(1), 1, 1],                                                      # (no photo)
    [42, 0, "Field Center Token: Magician of Dark Chaos (Chaos Origins)", "", 4, price(2), 1, 1],         # (no photo)
    [43, 0, "Token: Chaos Sheep", "", 4, price(1), 1],                                                   # (a photo, and a scan)
    [44, 0, "Token: Lonely", "", 4, price(1), 1],                                                        # (a photo, no scan)
]
SCANS = {"41": ["Sheep-TKN5-EN-C.png", 0], "42": ["FieldCenter-MagicianofDarkChaos-EN.png", 1], "43": ["ChaosSheep-CORI-EN-C.png", 0],
         "15": ["../../oops.png", 0], "x": ["Bad.png", 0]}


class Builder(unittest.TestCase):
    def test_scans_json_and_its_stamp(self):
        data = build_scans.build({"v": 1, "scans": SCANS})
        # (only product numbers, and plain file names: nothing that reaches outside card-scans/)
        self.assertEqual(data, {"format": 1, "scans": {"41": ["Sheep-TKN5-EN-C.png", 0], "42": ["FieldCenter-MagicianofDarkChaos-EN.png", 1],
                                                       "43": ["ChaosSheep-CORI-EN-C.png", 0]}})
        out = tempfile.mkdtemp()
        with open(os.path.join(out, "version.json"), "w") as f:
            json.dump({"catalog": "a", "prices": "b"}, f)
        stamp = build_scans.write(out, data)
        with open(os.path.join(out, "version.json")) as f:
            self.assertEqual(json.load(f), {"catalog": "a", "prices": "b", "scans": stamp})
        with open(os.path.join(out, "scans.json")) as f:
            self.assertEqual(json.load(f), data)
        self.assertEqual(build_scans.write(out, data), stamp)                                      # (the same scans: the same stamp)
        self.assertNotEqual(build_scans.write(out, build_scans.build({"scans": {"41": ["Other.png", 0]}})), stamp)
        self.assertEqual(build_scans.build(None), {"format": 1, "scans": {}})


@unittest.skipIf(sync_playwright is None, "Playwright isn't installed")
class TokensAndWrongPhotos(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.url, cls.stop = site(PRODUCTS, GROUPS, scans=SCANS)
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch()

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()
        cls.stop()

    def page(self, ctx=None):
        if ctx is None:
            ctx = self.browser.new_context(viewport={"width": 673, "height": 957})
            self.addCleanup(ctx.close)
            ctx.route("https://tcgplayer-cdn.tcgplayer.com/**", lambda r: r.fulfill(status=200, content_type="image/jpeg", body=PIXEL_JPG))
            ctx.route("**/card-scans/*", lambda r: r.fulfill(status=200, content_type="image/jpeg", body=PIXEL_JPG))
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        self.addCleanup(lambda: self.assertEqual(errors, []))
        page.goto(self.url)
        page.wait_for_function("window.cvn && window.cvn.store.db.loaded && window.cvn.data.info.ready", timeout=15000)
        return page

    def card(self, page, pid):
        page.evaluate("id => { location.hash = '#/card/' + id; }", pid)
        page.wait_for_selector(".slab .sleeve")

    def photo(self, page):
        """The card page's picture: (its address after the site, or "(name)" for the card's name; its tag)."""
        page.wait_for_function("() => document.querySelector('.slab .sleeve img, .slab .sleeve .stand-in')")
        el = page.locator(".slab .sleeve")
        src = el.locator("img").get_attribute("src") if el.locator("img").count() else "(name)"
        src = src.replace("https://tcgplayer-cdn.tcgplayer.com/product/", "tcgplayer:").split("/card-scans/")[-1]
        tag = el.locator(".similar-tag").inner_text() if el.locator(".similar-tag").count() else ""
        return src, tag

    def test_tokens_and_field_centers_with_no_photo_show_their_scan(self):
        page = self.page()
        self.card(page, 41)
        self.assertEqual(self.photo(page), ("Sheep-TKN5-EN-C.png", ""))
        self.card(page, 42)
        self.assertEqual(self.photo(page), ("FieldCenter-MagicianofDarkChaos-EN.png", "Similar photo"))
        # (no Wrong photo button for one that has no TCGplayer photo, or a box)
        self.assertEqual(page.locator(".btn", has_text="Wrong photo").count(), 0)
        self.card(page, 16)
        self.assertEqual(page.locator(".btn", has_text="Wrong photo").count(), 0)
        # (and in a list: the scan, not the card's name)
        p = page.evaluate("async () => (await window.cvn.data.products([41, 42, 12])).map(x => [x.pic || '', !!x.picSimilar])")
        self.assertTrue(p[0][0].endswith("/card-scans/Sheep-TKN5-EN-C.png"), p)
        self.assertEqual([x[1] for x in p], [False, True, False])
        self.assertEqual(p[2][0], "")                                                              # (a card with no scan)

    def test_wrong_photo_shows_the_scan_and_is_kept(self):
        page = self.page()
        self.card(page, 43)
        self.assertEqual(self.photo(page), ("tcgplayer:43_in_1000x1000.jpg", ""))
        page.locator(".btn", has_text="Wrong photo").click()
        self.assertEqual(self.photo(page), ("ChaosSheep-CORI-EN-C.png", ""))
        self.assertIn("TCGplayer's photo hidden for this card", page.inner_text(".toast"))
        self.assertEqual(page.locator(".btn[aria-pressed=true]").inner_text(), "Undo wrong photo")
        self.assertEqual(page.evaluate("window.cvn.store.db.settings.wrongPhotos"), [43])
        self.assertGreater(page.evaluate("window.cvn.store.db.settings.wrongPhotosMod"), 0)      # (so it goes to your other devices)
        # (kept after closing the app)
        page.reload()
        page.wait_for_function("window.cvn && window.cvn.store.db.loaded && window.cvn.data.info.ready", timeout=15000)
        self.assertEqual(self.photo(page), ("ChaosSheep-CORI-EN-C.png", ""))
        # (undone)
        page.locator(".btn", has_text="Undo wrong photo").click()
        self.assertEqual(self.photo(page), ("tcgplayer:43_in_1000x1000.jpg", ""))
        self.assertEqual(page.evaluate("window.cvn.store.db.settings.wrongPhotos"), [])
        # (undone from the message, straight after)
        page.locator(".btn", has_text="Wrong photo").click()
        page.locator(".toast button", has_text="Undo").click()
        self.assertEqual(self.photo(page), ("tcgplayer:43_in_1000x1000.jpg", ""))
        self.assertEqual(page.evaluate("window.cvn.store.db.settings.wrongPhotos"), [])

    def test_wrong_photo_with_no_scan(self):
        page = self.page()
        # (a card: another printing's photo, tagged)
        self.card(page, 12)
        self.assertEqual(self.photo(page), ("tcgplayer:12_in_1000x1000.jpg", ""))
        page.locator(".btn", has_text="Wrong photo").click()
        self.assertEqual(self.photo(page), ("tcgplayer:11_in_1000x1000.jpg", "Similar photo"))
        # (one with no other printing, or a token with no scan: its name)
        self.card(page, 15)
        page.locator(".btn", has_text="Wrong photo").click()
        self.assertEqual(self.photo(page), ("(name)", ""))
        self.card(page, 44)
        page.locator(".btn", has_text="Wrong photo").click()
        self.assertEqual(self.photo(page), ("(name)", ""))
        self.assertEqual(page.evaluate("window.cvn.store.db.settings.wrongPhotos"), [12, 15, 44])


if __name__ == "__main__":
    unittest.main()
