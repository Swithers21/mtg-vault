"""Sharp pictures: TCGplayer's photo asked for as big as each card is shown (in the screen's own pixels: a sharp screen
asks for more), its smaller sizes if a bigger one isn't there; your own photos saved from the picture full size, not
the smaller copy they're lined up on.
Run: python -m unittest discover -s next/tests
"""
import io
import re
import unittest

from test_next import site, sync_playwright
from test_photos import PRODUCTS, GROUPS, Image
from test_binder import LIST

CDN = re.compile(r"/product/(\d+)_([a-z0-9_]+)\.jpg$")


def jpeg(w=40, h=58):
    b = io.BytesIO()
    Image.new("RGB", (w, h), (40, 90, 200)).save(b, "JPEG")
    return b.getvalue()


@unittest.skipIf(sync_playwright is None or Image is None, "Playwright or Pillow isn't installed")
class Sharp(unittest.TestCase):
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

    def open(self, scale, width=673, height=957, missing=()):
        ctx = self.browser.new_context(viewport={"width": width, "height": height}, device_scale_factor=scale)
        self.addCleanup(ctx.close)
        asked = []

        def cdn(route):
            m = CDN.search(route.request.url)
            asked.append((int(m.group(1)), m.group(2)))
            if m.group(2) in missing:
                return route.fulfill(status=404, body="")
            route.fulfill(body=jpeg(), content_type="image/jpeg")
        ctx.route("https://tcgplayer-cdn.tcgplayer.com/**", cdn)
        ctx.route("**/card-images/*.jpg", lambda r: r.fulfill(status=404, body=""))
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        self.addCleanup(lambda: self.assertEqual(errors, []))
        page.goto(self.url)
        page.wait_for_function("window.cvn && window.cvn.store.db.loaded && window.cvn.data.info.ready", timeout=15000)
        page.evaluate("() => window.cvn.store.put('items', [100, 101, 140, 104].map((pid, i) => ({id: 'i' + i, pid, ed: '1st Edition', cond: 'NM', qty: 1, place: '', stock: false, added: '2026-11-0' + (i + 1)})))")
        return page, asked

    def shown(self, page, sel):
        page.wait_for_function("s => document.querySelectorAll(s).length && [...document.querySelectorAll(s)].every(i => i.complete && i.naturalWidth)", arg=sel)
        return [re.sub(r"^.*/product/", "", i) for i in page.eval_on_selector_all(sel, "els => els.map(e => e.src)")]

    def test_as_big_as_its_shown(self):
        # the Duo (a sharp screen): small tiles 400 across, the card's own page its full photo
        page, asked = self.open(2.4)
        page.evaluate("location.hash = '#/'")
        tiles = self.shown(page, ".cards .tile .sleeve img")
        self.assertTrue(tiles and all(t.endswith("_400w.jpg") for t in tiles), tiles)
        page.evaluate("location.hash = '#/card/100'")
        self.assertEqual(self.shown(page, ".slab .sleeve img"), ["100_in_1000x1000.jpg"])
        # a computer's screen: the same tiles at 200 across
        page, asked = self.open(1, width=1280, height=900)
        page.evaluate("location.hash = '#/'")
        tiles = self.shown(page, ".cards .tile .sleeve img")
        self.assertTrue(tiles and all(t.endswith("_200w.jpg") for t in tiles), tiles)

    def test_a_binders_pockets(self):
        page, asked = self.open(2.4)
        page.evaluate("() => window.cvn.store.put('lists', Object.assign(%s, {per: 4}))" % LIST)
        page.evaluate("location.hash = '#/set/cori'")
        pockets = self.shown(page, ".pocket .sleeve img")
        self.assertTrue(pockets and all(p.endswith("_400w.jpg") for p in pockets), pockets)
        # a card grown big enough for more (tiles one across, as if on a bigger screen): its full photo, and never asked
        # for smaller again when it shrinks back
        page.evaluate("location.hash = '#/'")
        self.shown(page, ".cards .tile .sleeve img")
        page.evaluate("document.querySelectorAll('.cards').forEach(g => g.style.setProperty('--cols', '1'))")   # (every grid: one under each heading)
        page.wait_for_function("[...document.querySelectorAll('.cards .tile .sleeve img')].every(i => i.src.endsWith('_in_1000x1000.jpg'))")
        page.evaluate("document.querySelectorAll('.cards').forEach(g => g.style.setProperty('--cols', '5'))")
        page.wait_for_timeout(300)
        self.assertTrue(all(p.endswith("_in_1000x1000.jpg") for p in self.shown(page, ".cards .tile .sleeve img")))

    def test_a_size_that_isnt_there(self):
        page, asked = self.open(2.4, missing=("400w",))
        page.evaluate("location.hash = '#/'")
        tiles = self.shown(page, ".cards .tile .sleeve img")
        self.assertTrue(tiles and all(t.endswith("_200w.jpg") for t in tiles), tiles)
        self.assertIn((100, "400w"), asked)

    def test_your_photo_from_the_full_size_picture(self):
        # a scan 4000 tall with a card 1600 tall on it, its art in stripes a pixel wide: lined up on a copy half the
        # size (the stripes a grey blur there), saved from the scan itself (the stripes still stripes)
        card = Image.new("RGB", (1100, 1600), (196, 110, 52))
        art = Image.new("RGB", (800, 700), (255, 255, 255))
        for x in range(0, 800, 2):
            art.paste((0, 0, 0), (x, 0, x + 1, 700))
        card.paste(art, (150, 280))
        card.paste((238, 228, 205), (90, 1190, 1010, 1520))
        bed = Image.new("RGB", (2800, 4000), (248, 248, 248))
        bed.paste(card, (850, 1200))
        b = io.BytesIO()
        bed.save(b, "PNG")
        page, asked = self.open(1)
        page.evaluate("location.hash = '#/card/100'")
        page.wait_for_selector(".slab-label")
        page.get_by_role("button", name="Add your photo").click()
        page.locator("input[data-photo-file]").set_input_files(files=[{"name": "scan.png", "mimeType": "image/png", "buffer": b.getvalue()}])
        page.wait_for_selector(".crop-canvas")
        page.get_by_role("button", name="Save photo").click()
        page.wait_for_function("window.cvn.photos.ownPhoto(100)")
        row = page.evaluate("""async () => {
          const bmp = await createImageBitmap(await (await fetch(window.cvn.photos.ownPhoto(100))).blob());
          const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
          const g = c.getContext('2d'); g.drawImage(bmp, 0, 0);
          const d = g.getImageData(Math.round(bmp.width / 2) - 30, Math.round(bmp.height * 0.4), 60, 1).data, out = [];
          for (let i = 0; i < d.length; i += 4) out.push(d[i]);
          return [bmp.width, bmp.height, out];
        }""")
        self.assertEqual(row[:2], [1180, 1720])
        self.assertGreater(max(row[2]) - min(row[2]), 150, row[2])


if __name__ == "__main__":
    unittest.main()
