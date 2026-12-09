"""Photos from scans: a pile of scans, several cards on a scanner's glass or one card each; every card found, cut out
straight (one lying crooked or on its side too, nine laid edge to edge), matched to a card by its number or name (yours first; a file named
for its number matched already; the set's code kept for the next), saved as your photo of it. A card it didn't find
is cut out by hand; one picture on a card's page is lined up on the card in it.
Run: python -m unittest discover -s next/tests
"""
import io
import re
import unittest

from test_next import site, sync_playwright
from test_photos import PRODUCTS, GROUPS, Image

FRAME, BEIGE, LID = (196, 110, 52), (238, 228, 205), (248, 248, 248)
RED, GREEN, BLUE, PURPLE = (220, 30, 30), (30, 180, 60), (30, 60, 220), (150, 40, 170)


def card(art):
    """A pretend card, 590 x 860: its frame, its art, its light text box at the bottom."""
    img = Image.new("RGB", (590, 860), FRAME)
    img.paste(art, (70, 150, 520, 600))
    img.paste(BEIGE, (50, 640, 540, 820))
    return img


def png(img):
    b = io.BytesIO()
    img.save(b, "PNG")
    return b.getvalue()


def lay(bed, img, at, turn=0):
    """A card laid on the glass at a spot, turned (degrees, anticlockwise as PIL turns)."""
    piece = img.convert("RGBA").resize((680, 991)).rotate(turn, expand=True, resample=Image.BICUBIC)
    bed.paste(piece, at, piece)


def scan_of_four():
    bed = Image.new("RGB", (2550, 3300), LID)
    lay(bed, card(RED), (100, 150))
    lay(bed, card(GREEN), (850, 120), turn=-7)      # (crooked: 7 degrees clockwise)
    lay(bed, card(PURPLE), (150, 1500))
    lay(bed, card(BLUE), (1100, 1500), turn=90)     # (on its side, its top to the left)
    bed.paste((20, 20, 20), (2400, 3100, 2406, 3106))   # (a speck of dust)
    return png(bed)


# (the colour at a spot of a printing's photo of your own)
PIXEL = """async ([pid, x, y]) => {
  const url = window.cvn.photos.ownPhoto(pid);
  if (!url) return null;
  const bmp = await createImageBitmap(await (await fetch(url)).blob());
  const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
  const g = c.getContext('2d'); g.drawImage(bmp, 0, 0);
  x = Math.round(x * bmp.width / 590); y = Math.round(y * bmp.height / 860);   // (spots given on a 590 x 860 card)
  return Array.from(g.getImageData(x, y, 1, 1).data.slice(0, 3));
}"""


def near(rgb, want, tol=45):
    return rgb is not None and all(abs(a - b) <= tol for a, b in zip(rgb, want))


@unittest.skipIf(sync_playwright is None or Image is None, "Playwright or Pillow isn't installed")
class Scans(unittest.TestCase):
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

    def open(self, hash="#/scans"):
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
        page.evaluate("() => window.cvn.store.put('items', [{id: 'm', pid: 101, ed: '1st Edition', cond: 'NM', qty: 1, place: '', stock: false, added: '2026-11-01'}])")
        page.evaluate("h => { location.hash = h; }", hash)
        return page

    def choose(self, page, files):
        page.wait_for_selector("input[data-scans]", state="attached")
        page.locator("input[data-scans]").set_input_files(files=[{"name": n, "mimeType": "image/png", "buffer": b} for n, b in files])
        page.wait_for_selector(".crop-canvas", timeout=60000)   # (a big scan to read, under a busy test run)

    def status(self, page):
        return page.inner_text(".scans p[role=status]")

    def which(self, page, text, pick):
        box = page.locator("input[aria-label='Which card is it?']")
        box.fill(text)
        # (the list settles on what's typed: every card in it has the number or name)
        page.wait_for_function("([t, p]) => { const rows = [...document.querySelectorAll('.which .row')]; return rows.length && rows.every(r => r.innerText.toUpperCase().includes(t.toUpperCase()) || r.innerText.includes(p)) && rows.some(r => r.innerText.includes(p)); }", arg=[text, pick])
        page.wait_for_timeout(200)
        page.locator(".which .row", has_text=pick).first.click()
        page.wait_for_selector(".which .row[aria-selected=true]")

    def save(self, page):
        page.get_by_role("button", name="Save and next").click()

    def test_a_scan_of_four_cards(self):
        page = self.open()
        self.choose(page, [("scan 1.png", scan_of_four())])
        self.assertIn("card 1 of 4", self.status(page))
        # (nothing saved till the card's picked)
        self.assertTrue(page.get_by_role("button", name="Pick the card first").is_disabled())
        # yours first, and marked
        page.locator("input[aria-label='Which card is it?']").fill("CORI-EN027")
        page.wait_for_function("document.querySelectorAll('.which .row').length === 3")
        page.wait_for_timeout(200)
        first = page.locator(".which .row").first
        self.assertIn("Secret", first.inner_text())
        self.assertIn("Yours", first.inner_text())
        first.click()
        self.save(page)
        # the next starts with the set's code; the crooked one
        page.wait_for_function("document.querySelector('.scans p[role=status]').innerText.includes('card 2 of 4')")
        self.assertEqual(page.locator("input[aria-label='Which card is it?']").input_value(), "CORI-EN")
        self.which(page, "CORI-EN002", "Dark Spell")
        self.save(page)
        # (the next row: left to right)
        page.wait_for_function("document.querySelector('.scans p[role=status]').innerText.includes('card 3 of 4')")
        page.get_by_role("button", name="Skip this card").click()
        # the one on its side
        page.wait_for_function("document.querySelector('.scans p[role=status]').innerText.includes('card 4 of 4')")
        self.which(page, "TKN5-EN047", "Yugi")
        self.save(page)
        page.wait_for_selector(".scan-done")
        page.wait_for_function("window.cvn.store.db.photos.length === 3 && [101, 140, 150].every(p => window.cvn.photos.ownPhoto(p))")
        self.assertIn("Saved 3 photos", page.inner_text(".scan-done"))
        self.assertIn("1 card skipped", page.inner_text(".scan-done"))
        # each cut out straight and to its edges: the frame in every corner, the art in the middle, the text box below
        for pid, art in ((101, RED), (140, GREEN), (150, BLUE)):
            for x, y in ((12, 12), (578, 12), (12, 848), (578, 848)):
                self.assertTrue(near(page.evaluate(PIXEL, [pid, x, y]), FRAME), (pid, x, y, page.evaluate(PIXEL, [pid, x, y])))
            self.assertTrue(near(page.evaluate(PIXEL, [pid, 295, 375]), art), pid)
            self.assertTrue(near(page.evaluate(PIXEL, [pid, 295, 730]), BEIGE), pid)
        self.assertEqual(sorted(page.evaluate("window.cvn.store.db.photos.map(r => r.pid)")), [101, 140, 150])

    def test_a_pale_card_on_a_speckled_scan(self):
        # a card whose frame is nearly the lid's white (a token's, say), told apart only by its thin, faint grey rim (the
        # card's core at its cut edge: thinner than a pixel of the copy it's looked for on); the scanner's speckle all over
        import random
        rnd = random.Random(7)
        pale = card(GREEN)
        pale.paste((236, 236, 238), (0, 0, 590, 640))
        pale.paste(GREEN, (70, 150, 520, 600))
        for box in ((0, 0, 590, 2), (0, 858, 590, 860), (0, 0, 2, 860), (588, 0, 590, 860)):
            pale.paste((200, 200, 204), box)
        bed = Image.new("RGB", (2550, 3300), LID)
        lay(bed, pale, (200, 200), turn=3)
        lay(bed, card(RED), (1300, 300))
        noise = Image.effect_noise((2550, 3300), 6).convert("RGB")
        bed = Image.blend(bed, noise, 0.04)
        for _ in range(40):
            x, y = rnd.randrange(2500), rnd.randrange(3250)
            bed.paste((90, 90, 90), (x, y, x + 3, y + 3))
        page = self.open()
        self.choose(page, [("pale.png", png(bed))])
        self.assertIn("card 1 of 2", self.status(page))
        self.which(page, "TKN5-EN047", "Yugi")
        self.save(page)
        # cut out to its edges: the art's corner where it should be, the text box below
        page.wait_for_function("window.cvn.photos.ownPhoto(150)")
        self.assertTrue(near(page.evaluate(PIXEL, [150, 85, 165]), GREEN), page.evaluate(PIXEL, [150, 85, 165]))
        self.assertTrue(near(page.evaluate(PIXEL, [150, 505, 585]), GREEN))
        self.assertTrue(near(page.evaluate(PIXEL, [150, 295, 730]), BEIGE))

    def test_upside_down_another_by_hand_and_going_to_one(self):
        page = self.open()
        self.choose(page, [("scan 1.png", scan_of_four())])
        # tapping a card on the scan goes to it
        box = page.locator(".scan-overview").bounding_box()
        page.mouse.click(box["x"] + box["width"] * (150 + 340) / 2550, box["y"] + box["height"] * (1500 + 495) / 3300)
        page.wait_for_function("document.querySelector('.scans p[role=status]').innerText.includes('card 3 of 4')")
        # one more, cut out by hand: the whole scan, now (this one, not picked yet, after it)
        page.get_by_role("button", name="Cut out another card from this scan").click()
        page.wait_for_function("document.querySelector('.scans p[role=status]').innerText.includes('card 3 of 5')")
        self.assertIn("Move and zoom", page.inner_text(".scans"))
        # upside down: the text box at the top
        page.locator(".scan-overview").scroll_into_view_if_needed()
        box = page.locator(".scan-overview").bounding_box()
        page.mouse.click(box["x"] + box["width"] * (1100 + 495) / 2550, box["y"] + box["height"] * (1500 + 340) / 3300)
        page.wait_for_function("document.querySelector('.scans p[role=status]').innerText.includes('card 5 of 5')")
        page.get_by_role("button", name="Upside down").click()
        self.which(page, "TKN5-EN047", "Yugi")
        self.save(page)
        page.wait_for_function("window.cvn.photos.ownPhoto(150)")
        self.assertTrue(near(page.evaluate(PIXEL, [150, 295, 130]), BEIGE))
        self.assertTrue(near(page.evaluate(PIXEL, [150, 295, 485]), BLUE))

    def test_saved_before_cutting_out_another(self):
        page = self.open()
        self.choose(page, [("scan 1.png", scan_of_four())])
        self.assertIn("card 1 of 4", self.status(page))
        # (picked: cutting out another saves this one first)
        self.which(page, "CORI-EN027", "Secret")
        page.get_by_role("button", name="Save this one, then cut out another").click()
        page.wait_for_function("window.cvn.photos.ownPhoto(101)")
        self.assertTrue(near(page.evaluate(PIXEL, [101, 295, 375]), RED), page.evaluate(PIXEL, [101, 295, 375]))
        page.wait_for_function("document.querySelector('.scans p[role=status]').innerText.includes('card 2 of 5')")
        self.assertIn("Move and zoom", page.inner_text(".scans"))
        # the one cut out by hand saves too, and then on to the next it found
        self.assertEqual(page.locator("input[aria-label='Which card is it?']").input_value(), "CORI-EN")
        self.which(page, "CORI-EN002", "Dark Spell")
        self.save(page)
        page.wait_for_function("window.cvn.photos.ownPhoto(140)")
        page.wait_for_function("document.querySelector('.scans p[role=status]').innerText.includes('card 3 of 5')")
        self.assertNotIn("Move and zoom", page.inner_text(".scans"))
        # (not picked: another cut out now, and this one isn't lost: it comes after)
        self.assertEqual(page.get_by_role("button", name="Save this one, then cut out another").count(), 0)
        page.get_by_role("button", name="Cut out another card from this scan").click()
        page.wait_for_function("document.querySelector('.scans p[role=status]').innerText.includes('card 3 of 6')")
        self.assertIn("Move and zoom", page.inner_text(".scans"))
        page.get_by_role("button", name="Skip this card").click()
        page.wait_for_function("document.querySelector('.scans p[role=status]').innerText.includes('card 4 of 6')")
        self.assertNotIn("Move and zoom", page.inner_text(".scans"))
        self.which(page, "TKN5-EN047", "Yugi")
        self.save(page)
        page.wait_for_function("window.cvn.photos.ownPhoto(150)")
        # (the crooked green one, cut out straight)
        self.assertTrue(near(page.evaluate(PIXEL, [150, 295, 375]), GREEN), page.evaluate(PIXEL, [150, 295, 375]))

    def test_nine_laid_edge_to_edge(self):
        # (a page of nine, a hair of glass between them: found as nine, not one card the shape of all of them)
        bed = Image.new("RGB", (2550, 3300), LID)
        arts = [RED, GREEN, BLUE, GREEN, PURPLE, BLUE, RED, GREEN, BLUE]
        for i, art in enumerate(arts):
            lay(bed, card(art), (40 + (i % 3) * 688, 60 + (i // 3) * 999))
        # (and a speck of dust or two in the lines between them)
        for box in ((722, 500, 725, 503), (1410, 2200, 1413, 2203), (300, 1053, 303, 1056), (1900, 2052, 1903, 2055)):
            bed.paste((40, 40, 40), box)
        page = self.open()
        self.choose(page, [("page.png", png(bed))])
        self.assertIn("card 1 of 9", self.status(page))
        # (in reading order: the fifth, the middle one, is the only purple one)
        for n in range(2, 6):
            page.get_by_role("button", name="Skip this card").click()
            page.wait_for_function("n => document.querySelector('.scans p[role=status]').innerText.includes('card ' + n + ' of 9')", arg=n)
        self.which(page, "TKN5-EN047", "Yugi")
        self.save(page)
        page.wait_for_function("window.cvn.photos.ownPhoto(150)")
        self.assertTrue(near(page.evaluate(PIXEL, [150, 295, 375]), PURPLE), page.evaluate(PIXEL, [150, 295, 375]))
        # (cut to its own edges, none of the next card in it)
        self.assertTrue(near(page.evaluate(PIXEL, [150, 295, 730]), BEIGE))
        self.assertTrue(near(page.evaluate(PIXEL, [150, 12, 430]), FRAME), page.evaluate(PIXEL, [150, 12, 430]))
        self.assertTrue(near(page.evaluate(PIXEL, [150, 578, 430]), FRAME), page.evaluate(PIXEL, [150, 578, 430]))
        # (cut out by hand, the middle one framed roughly: lined up for you, though other cards are all round it)
        page.wait_for_function("document.querySelector('.scans p[role=status]').innerText.includes('card 6 of 9')")
        page.get_by_role("button", name="Cut out another card from this scan").click()
        page.wait_for_function("document.querySelector('.scans p[role=status]').innerText.includes('card 6 of 10')")
        page.locator("input[aria-label=Zoom]").fill("2.74")
        page.focus(".crop-canvas")
        for key in ["Shift+ArrowRight"] * 5 + ["Shift+ArrowDown"] * 2 + ["ArrowDown"] * 2:
            page.keyboard.press(key)
        page.get_by_role("button", name="Line it up").click()
        self.which(page, "CORI-EN002", "Dark Spell")
        self.save(page)
        page.wait_for_function("window.cvn.photos.ownPhoto(140)")
        self.assertTrue(near(page.evaluate(PIXEL, [140, 85, 165]), PURPLE), page.evaluate(PIXEL, [140, 85, 165]))
        self.assertTrue(near(page.evaluate(PIXEL, [140, 505, 585]), PURPLE), page.evaluate(PIXEL, [140, 505, 585]))
        self.assertTrue(near(page.evaluate(PIXEL, [140, 12, 430]), FRAME), page.evaluate(PIXEL, [140, 12, 430]))

    def test_lined_up_for_you(self):
        page = self.open()
        self.choose(page, [("scan 1.png", scan_of_four())])
        page.get_by_role("button", name="Cut out another card from this scan").click()
        page.wait_for_function("document.querySelector('.scans p[role=status]').innerText.includes('card 1 of 5')")
        # the crooked one, put in the frame roughly: zoomed to about its size, the frame moved up over it
        page.locator("input[aria-label=Zoom]").fill("2.44")
        page.focus(".crop-canvas")
        for _ in range(21):
            page.keyboard.press("Shift+ArrowDown")
        for _ in range(3):
            page.keyboard.press("ArrowRight")
        page.get_by_role("button", name="Line it up").click()
        self.which(page, "TKN5-EN047", "Yugi")
        self.save(page)
        page.wait_for_function("window.cvn.photos.ownPhoto(150)")
        # (straight, to its edges: the art's corners where they should be, the text box below, the frame at its side)
        self.assertTrue(near(page.evaluate(PIXEL, [150, 85, 165]), GREEN), page.evaluate(PIXEL, [150, 85, 165]))
        self.assertTrue(near(page.evaluate(PIXEL, [150, 505, 585]), GREEN), page.evaluate(PIXEL, [150, 505, 585]))
        self.assertTrue(near(page.evaluate(PIXEL, [150, 295, 730]), BEIGE))
        self.assertTrue(near(page.evaluate(PIXEL, [150, 30, 430]), FRAME), page.evaluate(PIXEL, [150, 30, 430]))
        # (nothing in the frame but the scanner's lid, bottom right: nothing to line up)
        page.wait_for_function("document.querySelector('.scans p[role=status]').innerText.includes('card 2 of 5')")
        page.get_by_role("button", name="Cut out another card from this scan").click()
        page.wait_for_function("document.querySelector('.scans p[role=status]').innerText.includes('card 2 of 6')")
        page.locator("input[aria-label=Zoom]").fill("4")
        page.focus(".crop-canvas")
        for _ in range(36):
            page.keyboard.press("Shift+ArrowLeft")
        for _ in range(47):
            page.keyboard.press("Shift+ArrowUp")
        page.get_by_role("button", name="Line it up").click()
        page.wait_for_selector("text=Couldn't find the card's edges there")

    def test_a_card_cropped_tight_named_for_its_number(self):
        page = self.open()
        self.choose(page, [("CORI-EN027.png", png(card(RED))), ("notes.png", b"not a picture")])
        # (nothing to find round it: the whole picture; the number in its name: the one you have)
        self.assertIn("No card found", page.inner_text(".scans"))
        page.wait_for_selector(".which .row[aria-selected=true]")
        self.assertIn("Secret", page.inner_text(".which .row[aria-selected=true]"))
        self.save(page)
        page.wait_for_selector(".scan-done")
        page.wait_for_function("window.cvn.photos.ownPhoto(101)")
        self.assertIn("Saved 1 photo", page.inner_text(".scan-done"))
        self.assertIn("can't open notes.png", page.inner_text(".toast"))
        self.assertTrue(near(page.evaluate(PIXEL, [101, 12, 12]), FRAME))
        self.assertTrue(near(page.evaluate(PIXEL, [101, 295, 375]), RED))

    def test_one_picture_on_a_cards_page(self):
        page = self.open("#/card/100")
        page.wait_for_selector(".slab-label")
        bed = Image.new("RGB", (1100, 1400), LID)
        lay(bed, card(GREEN), (180, 150), turn=4)
        page.get_by_role("button", name="Add your photo").click()
        page.locator("input[data-photo-file]").set_input_files(files=[{"name": "scan.png", "mimeType": "image/png", "buffer": png(bed)}])
        page.wait_for_selector(".crop-canvas")
        page.get_by_role("button", name="Save photo").click()
        page.wait_for_selector(".sheet", state="detached")
        page.wait_for_function("window.cvn.photos.ownPhoto(100)")
        for x, y in ((12, 12), (578, 848)):
            self.assertTrue(near(page.evaluate(PIXEL, [100, x, y]), FRAME), page.evaluate(PIXEL, [100, x, y]))
        self.assertTrue(near(page.evaluate(PIXEL, [100, 295, 375]), GREEN))
        # and the way to do lots at once
        page.get_by_role("button", name="Your photo").click()
        self.assertEqual(page.get_by_role("link", name=re.compile("all your scans")).get_attribute("href"), "#/scans")

    def test_the_way_in(self):
        page = self.open("#/")
        page.wait_for_selector(".cards .tile")
        page.click("[aria-label='Add photos from scans']")
        page.wait_for_selector("text=Choose scans")
        self.assertIn("300 dpi", page.inner_text("#main"))
        # (a narrow screen: from Add cards, the heading's buttons kept to what fits)
        page.set_viewport_size({"width": 390, "height": 844})
        page.evaluate("location.hash = '#/'")
        page.wait_for_selector(".cards .tile")
        self.assertFalse(page.locator("[aria-label='Add photos from scans']").is_visible())
        page.click("[aria-label='Add cards']")
        page.get_by_role("link", name="Add photos of your cards from scans").click()
        page.wait_for_selector("text=Choose scans")


if __name__ == "__main__":
    unittest.main()
