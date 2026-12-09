"""Placeholders for a real binder: a master set's pockets printed card-sized, nine to a sheet with cut lines, each
card's photo with its rarity on a white label and its number on a black one, in the binder's order. Every card (each
sheet a binder page, pack art and empty spots blank) or just the ones still needed (each saying its page and pocket);
Letter or A4; printed, just the sheets, a page each.
Run: python -m unittest discover -s next/tests
"""
import base64
import re
import struct
import unittest
import zlib

from test_next import site, sync_playwright, price

GROUPS = [[1, "Chaos Origins", "CORI", "2026-07-03"]]
# (rarities: test_next's RARITIES, 0 Common, 1 Ultra Rare, 2 Secret Rare, 3 Quarter Century Secret Rare)
PRODUCTS = [[100 + i, 0, "Card %d" % (i + 1), "CORI-EN%03d" % (i + 1), [0, 1, 2][i % 3], price(1 + i)] for i in range(10)]
PRODUCTS += [
    [110, 0, "Card 11 (Quarter Century Secret Rare)", "CORI-EN011", 3, price(40)],
    [120, 0, "Chaos Origins Booster Pack [1st Edition]", "", 4, price(4.5), 1],
]
LIST = "{id: 'cori', kind: 'set', setId: 1, code: 'CORI', name: 'Chaos Origins', tokens: true, centers: false, extra: [], skip: [], added: '2026-12-01'}"
# the binder: pack art first, the 11 cards, an empty spot
LAYOUT = "{layout: ['pack:120:aa', 100, 101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 'gap:bb']}"
PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==")


def png(w, h):
    """A plain grey picture w x h: the shape of TCGplayer's card photos (686 x 1000), narrower than a placeholder."""
    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xffffffff)
    rows = b"".join(b"\x00" + b"\x90" * w for _ in range(h))
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 0, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b"")


CARD_PHOTO = png(686, 1000)


@unittest.skipIf(sync_playwright is None, "Playwright isn't installed")
class Placeholders(unittest.TestCase):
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

    def open(self, extra=LAYOUT, items=(), hash_="#/print/cori", photo=None):
        """photo: the one product id TCGplayer has a photo of (none otherwise); "all": every one, card-shaped."""
        ctx = self.browser.new_context(viewport={"width": 390, "height": 844})
        self.addCleanup(ctx.close)
        self.photos = []
        def answer(r):
            self.photos.append(r.request.url)
            if photo == "all":
                r.fulfill(status=200, body=CARD_PHOTO, content_type="image/png")
            elif photo and "/product/%d_" % photo in r.request.url:
                r.fulfill(status=200, body=PNG, content_type="image/png")
            else:
                r.fulfill(status=404, body="")
        ctx.route("https://tcgplayer-cdn.tcgplayer.com/**", answer)
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        self.addCleanup(lambda: self.assertEqual(errors, []))
        page.goto(self.url)
        page.wait_for_function("window.cvn && window.cvn.data.info.ready && window.cvn.store.db.loaded", timeout=15000)
        page.evaluate("() => window.cvn.store.put('lists', Object.assign(%s, %s))" % (LIST, extra or "{}"))
        if items:
            recs = [{"id": "i%d" % n, "pid": pid, "ed": "1st Edition", "cond": "NM", "qty": 1, "paid": None, "place": "", "stock": stock, "note": "", "added": "2026-12-01"}
                    for n, (pid, stock) in enumerate(items)]
            page.evaluate("recs => window.cvn.store.put('items', recs)", recs)
        page.evaluate("h => { location.hash = h; }", hash_)
        if hash_.startswith("#/print"):
            page.wait_for_selector(".ph-sheet")
        return page

    def cells(self, page, sheet=0):
        """Each cell of a sheet: 'blank: words' or its labels, 'rarity | number | where'."""
        return page.evaluate("""n => [...document.querySelectorAll('.ph-sheet')[n].querySelectorAll('.ph-cell')].map(c => c.matches('.ph-blank')
          ? 'blank: ' + c.innerText.trim() : [...c.querySelectorAll('.ph-rarity, .ph-code, .ph-where')].map(x => x.textContent).join(' | '))""", sheet)

    def sides(self, page, sheet=0):
        return page.evaluate("n => [...document.querySelectorAll('.ph-sheet')[n].querySelectorAll('.ph-side')].map(x => x.textContent)", sheet)

    def test_every_card_each_sheet_a_binder_page(self):
        page = self.open()
        self.assertEqual(page.locator(".ph-sheet").count(), 2)
        self.assertEqual(self.cells(page), ["blank: Pack art", "Common | CORI-EN001", "Ultra Rare | CORI-EN002", "Secret Rare | CORI-EN003", "Common | CORI-EN004",
                                            "Ultra Rare | CORI-EN005", "Secret Rare | CORI-EN006", "Common | CORI-EN007", "Ultra Rare | CORI-EN008"])
        self.assertEqual(self.cells(page, 1), ["Secret Rare | CORI-EN009", "Common | CORI-EN010", "Quarter Century Secret Rare | CORI-EN011", "blank: "])
        self.assertEqual(self.sides(page), ["Chaos Origins master set", "Binder page 1"])
        self.assertEqual(self.sides(page, 1), ["Chaos Origins master set", "Binder page 2"])
        self.assertEqual(" ".join(page.inner_text(".ph-sum").split()),
                         "11 placeholders on 2 sheets of Letter paper. Each sheet is a page of your binder, pack art and empty spots left blank.")
        # (the longest rarity smaller, to fit across the card; the rest at the size of the real thing)
        sizes = page.evaluate("[...document.querySelectorAll('.ph-rarity')].map(x => x.style.fontSize)")
        self.assertEqual(sizes[0], "13pt")
        self.assertEqual(sizes[-1], "8.5pt")
        # (card-sized: the sheet is the paper's size, the cells a hair over a card)
        self.assertEqual(page.evaluate("document.querySelector('.ph-sheet').style.width"), "8.5in")
        cell = page.evaluate("(() => { const s = document.querySelector('.ph-sheet'); s.style.transform = 'none'; const r = s.querySelectorAll('.ph-cell')[1].getBoundingClientRect(); return [r.width / 96, r.height / 96]; })()")
        self.assertAlmostEqual(cell[0], 2.52, places=2)
        self.assertAlmostEqual(cell[1], 3.505, places=2)
        # the sharpest photo first; with none to be had, a drawn stand-in with the card's name
        self.assertIn("https://tcgplayer-cdn.tcgplayer.com/product/100_in_1000x1000.jpg", self.photos)
        page.wait_for_function("document.querySelectorAll('.ph-stand-in').length === 11")
        self.assertIn("Card 1\nCORI-EN001", page.locator(".ph-stand-in").first.inner_text())

    def test_card_photos_keep_to_the_grid(self):
        # (a photo the shape of a real card is taller for its width than a placeholder: cut to fit, never pushing its
        # row taller, so all nine fit their 3 x 3 grid, on the screen and printed)
        page = self.open(extra="{layout: [100, 101, 102, 103, 104, 105, 106, 107, 108, 109, 110]}", photo="all")
        page.wait_for_function("[...document.querySelectorAll('.ph-sheet')[0].querySelectorAll('img.ph-photo')].filter(i => i.complete && i.naturalWidth === 686).length === 9")
        for media in ("screen", "print"):
            page.emulate_media(media=media)
            boxes = page.evaluate("""(() => { const s = document.querySelectorAll('.ph-sheet')[0]; s.style.transform = 'none';
              const o = s.getBoundingClientRect();
              return [...s.querySelectorAll('.ph-cell')].map(c => { const r = c.getBoundingClientRect(), i = c.querySelector('img').getBoundingClientRect();
                return [(r.left - o.left) / 96, (r.top - o.top) / 96, r.width / 96, r.height / 96, i.height / 96]; }); })()""")
            self.assertEqual(len(boxes), 9, media)
            for n, (x, y, w, h, img) in enumerate(boxes):
                self.assertAlmostEqual(x, 0.47 + (n % 3) * 2.52, places=2, msg=(media, n))
                self.assertAlmostEqual(y, 0.2425 + (n // 3) * 3.505, places=2, msg=(media, n))
                self.assertAlmostEqual(w, 2.52, places=2, msg=(media, n))
                self.assertAlmostEqual(h, 3.505, places=2, msg=(media, n))
                self.assertAlmostEqual(img, 3.47, places=2, msg=(media, n))     # (inside its cut lines)
        page.emulate_media(media="screen")
        pdf = page.pdf(prefer_css_page_size=True, print_background=True)
        self.assertEqual(len(re.findall(rb"/Type\s*/Page[^s]", pdf)), 2)

    def test_just_the_ones_still_needed(self):
        # (cards 1 and 3 in; card 4 only as shop stock, so still needed in the binder)
        page = self.open(items=[(100, False), (102, False), (103, True)], photo=103)
        page.locator(".chip", has_text="Just the ones I still need").click()
        page.wait_for_function("document.querySelectorAll('.ph-sheet').length === 1")
        self.assertEqual(self.cells(page), ["Ultra Rare | CORI-EN002 | Page 1 · 3", "Common | CORI-EN004 | Page 1 · 5", "Ultra Rare | CORI-EN005 | Page 1 · 6",
                                            "Secret Rare | CORI-EN006 | Page 1 · 7", "Common | CORI-EN007 | Page 1 · 8", "Ultra Rare | CORI-EN008 | Page 1 · 9",
                                            "Secret Rare | CORI-EN009 | Page 2 · 1", "Common | CORI-EN010 | Page 2 · 2", "Quarter Century Secret Rare | CORI-EN011 | Page 2 · 3"])
        self.assertEqual(self.sides(page), ["Chaos Origins master set", "Sheet 1 of 1"])
        self.assertIn("9 placeholders on 1 sheet of Letter paper. Each says which binder page and pocket it goes in.", " ".join(page.inner_text(".ph-sum").split()))
        page.reload()
        page.wait_for_selector(".ph-sheet")
        self.assertEqual(page.locator(".ph-where").count(), 9)          # (kept on this device)
        # card 2 comes in: the first placeholder is card 4's now, with card 4's photo (not card 2's stand-in)
        page.wait_for_function("document.querySelectorAll('.ph-stand-in').length === 8")
        page.evaluate("() => window.cvn.store.put('items', {id: 'c2', pid: 101, ed: '1st Edition', cond: 'NM', qty: 1, stock: false, added: '2026-12-01'})")
        page.wait_for_function("document.querySelectorAll('.ph-cell').length === 8")
        self.assertEqual(self.cells(page)[0], "Common | CORI-EN004 | Page 1 · 5")
        page.wait_for_function("(() => { const i = document.querySelector('.ph-cell img.ph-photo'); return i && i.complete && i.naturalWidth > 0; })()")
        self.assertIn("/product/103_in_1000x1000.jpg", page.get_attribute(".ph-cell img.ph-photo", "src"))
        # (every card in: nothing to print)
        page.evaluate("() => window.cvn.store.put('items', [101, 103, 104, 105, 106, 107, 108, 109, 110].map(pid => ({id: 'x' + pid, pid, ed: '1st Edition', cond: 'NM', qty: 1, stock: false, added: '2026-12-01'})))")
        page.wait_for_selector("text=Nothing to print: every card is in.")
        self.assertEqual(page.locator(".ph-sheet").count(), 0)

    def test_a_binder_of_twelve_pockets_a_page(self):
        page = self.open(extra="Object.assign(%s, {per: 12})" % LAYOUT)
        self.assertEqual(page.locator(".ph-sheet").count(), 2)
        self.assertEqual(self.cells(page)[0], "Common | CORI-EN001 | Page 1 · 2")
        self.assertEqual(self.cells(page, 1)[-1], "Quarter Century Secret Rare | CORI-EN011 | Page 1 · 12")
        self.assertIn("(your binder has 12 pockets a page)", page.inner_text(".ph-sum"))

    def sizes(self, pdf):
        return {(round(float(w)), round(float(h))) for w, h in re.findall(rb"/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)\s*\]", pdf)}

    def test_printed(self):
        page = self.open()
        page.locator(".chip", has_text="A4").click()
        self.assertEqual(page.evaluate("document.querySelector('.ph-sheet').style.width"), "8.27in")
        self.assertIn("size:A4 portrait", page.evaluate("document.getElementById('ph-page').textContent"))
        pdf = page.pdf(prefer_css_page_size=True, print_background=True)
        # (a page for each sheet, A4, and nothing else: no tab bar, no buttons)
        self.assertEqual(len(re.findall(rb"/Type\s*/Page[^s]", pdf)), 2)
        self.assertEqual(self.sizes(pdf), {(595, 842)})                  # (A4: 210 x 297 mm, in points)
        page.locator(".chip", has_text="Letter").click()
        pdf = page.pdf(prefer_css_page_size=True, print_background=True)
        self.assertEqual(self.sizes(pdf), {(612, 792)})                  # (Letter: 8.5 x 11 in)
        page.emulate_media(media="print")
        self.assertEqual(page.evaluate("[...document.querySelectorAll('.tabbar, .ph-tools')].map(e => getComputedStyle(e).display)"), ["none", "none", "none"])
        self.assertEqual(page.evaluate("getComputedStyle(document.querySelector('.ph-sheet')).transform"), "none")
        # (each sheet on a page of its own, from the top: none creeping down the next)
        self.assertEqual(page.evaluate("[...document.querySelectorAll('.ph-wrap')].map(e => getComputedStyle(e).breakAfter)"), ["page", "auto"])
        page.emulate_media(media="screen")
        # Print: once the pictures are in (here, every one a stand-in)
        page.evaluate("() => { window.print = () => { window.printed = (window.printed || 0) + 1; }; }")
        page.locator(".ph-tools .btn-ink", has_text="Print").click()
        page.wait_for_function("window.printed === 1")

    def test_print_waits_for_the_pictures(self):
        page = self.open(hash_="#/sets")
        held = []
        page.context.unroute("https://tcgplayer-cdn.tcgplayer.com/**")
        page.context.route("https://tcgplayer-cdn.tcgplayer.com/**", lambda r: held.append(r))    # (the pictures on their way)
        page.evaluate("() => { window.print = () => { window.printed = (window.printed || 0) + 1; }; location.hash = '#/print/cori'; }")
        page.wait_for_selector(".ph-loading >> text=Pictures: 0 of 11")
        page.locator(".ph-tools .btn-ink", has_text="Print").click()
        page.wait_for_selector(".ph-tools .btn-ink >> text=Getting the pictures ready… 0 of 11")
        page.wait_for_timeout(600)
        self.assertIsNone(page.evaluate("window.printed"))
        # (in: none of them to be had, as it happens, so stand-ins; then the print window)
        def answer():
            while held:
                held.pop().fulfill(status=404, body="")
        for _ in range(40):
            answer()
            if page.evaluate("window.printed === 1"):
                break
            page.wait_for_timeout(100)
        self.assertEqual(page.evaluate("window.printed"), 1)
        self.assertEqual(page.locator(".ph-stand-in").count(), 11)

    def test_a_checklist_of_your_own(self):
        # (a checklist like every chibi card: cards from anywhere, by name; each one's whole number on its label)
        page = self.open(hash_="#/sets")
        page.evaluate("() => window.cvn.store.put('lists', {id: 'chibi', kind: 'custom', name: 'Chibi Cards', pids: [104, 100, 110], added: '2026-12-01'})")
        page.evaluate("location.hash = '#/print/chibi'")
        page.wait_for_function("document.querySelectorAll('.ph-cell').length === 3")
        self.assertEqual(self.cells(page), ["Common | CORI-EN001", "Quarter Century Secret Rare | CORI-EN011", "Ultra Rare | CORI-EN005"])
        self.assertEqual(self.sides(page), ["Chibi Cards", "Binder page 1"])
        self.assertIn("For the pockets of your Chibi Cards binder", page.inner_text(".ph-intro"))

    def test_from_the_binder_sheet(self):
        page = self.open(hash_="#/set/cori")
        page.wait_for_selector(".pocket")
        page.click("[aria-label='Binder layout']")
        page.locator(".sheet a.btn", has_text="Print placeholders").click()
        page.wait_for_selector(".ph-sheet")
        self.assertEqual(page.inner_text(".top h1"), "Placeholders")
        self.assertEqual(page.locator(".sheet").count(), 0)
        self.assertEqual(page.locator(".tab[aria-current=page]").inner_text(), "Sets")
        page.click(".top .back")
        page.wait_for_selector(".pocket")
        self.assertTrue(page.url.endswith("#/set/cori"))
        page.evaluate("location.hash = '#/print/nope'")
        page.wait_for_selector("text=This checklist was removed.")


if __name__ == "__main__":
    unittest.main()
