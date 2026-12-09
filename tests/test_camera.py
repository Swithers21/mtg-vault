"""Reading a card's code with the camera: line the card up with the outline, tap, and pick the printing with that code
(on Add, then its sheet; at a card show, into the stack, the camera staying open for the next card); or choose a
photo, the card found on it. The reader (Tesseract) is loaded from Card Vault's own files the first time.
These use a made-up card (fake_card.py); Chromium's pretend camera shows it.
Run: python -m unittest discover -s next/tests
"""
import os
import shutil
import subprocess
import tempfile
import unittest

from test_next import site, sync_playwright, GROUPS
import fake_card

PRODUCTS = [
    [21, 0, "Some Monster Name", "CORI-EN002", 1, [0, 3, 3, 3, 3, 3]],
    [22, 0, "Some Monster Name (Secret Rare)", "CORI-EN002", 2, [0, 90, 90, 90, 90, 90]],
    [23, 0, "Other Monster", "CORI-EN020", 0, [0, 1, 1, 1, 1, 1]],
]
FFMPEG = shutil.which("ffmpeg")


@unittest.skipIf(sync_playwright is None, "Playwright isn't installed")
class Camera(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.url, cls.stop = site(PRODUCTS, GROUPS)
        cls.dir = tempfile.mkdtemp(prefix="cvcam-")
        cls.card = fake_card.card("CORI-EN002")
        cls.photo = os.path.join(cls.dir, "photo.jpg")
        fake_card.on_table(cls.card).save(cls.photo, quality=88)
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch()

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()
        cls.stop()

    def page(self, browser, hash_):
        ctx = browser.new_context(viewport={"width": 390, "height": 844})
        self.addCleanup(ctx.close)
        ctx.route("https://tcgplayer-cdn.tcgplayer.com/**", lambda r: r.fulfill(status=404, body=""))
        self.asked = []
        ctx.on("request", lambda r: self.asked.append(r.url))
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        self.addCleanup(lambda: self.assertEqual(errors, []))
        page.goto(self.url)
        page.wait_for_function("window.cvn && window.cvn.data.info.ready && window.cvn.store.db.loaded", timeout=15000)
        page.evaluate("h => { location.hash = h; }", hash_)
        return page

    def test_a_photo(self):
        # (no camera here: a photo instead, the card found on it)
        page = self.page(self.browser, "#/add")
        page.click(".search-cam")
        page.wait_for_selector(".cam-nocam")
        page.set_input_files(".cam-photo input", self.photo)
        page.wait_for_selector(".cam-result b.num", timeout=60000)
        self.assertEqual(page.inner_text(".cam-result b.num"), "CORI-EN002")
        self.assertIn("Which one is it?", page.inner_text(".cam-result"))
        picks = [" ".join(t.split()) for t in page.locator(".cam-pick").all_inner_texts()]
        self.assertEqual(len(picks), 2)
        page.locator(".cam-pick", has_text="Secret").click()
        # (the camera closes; the card's sheet, to add it)
        page.wait_for_selector(".sheet #addTitle")
        self.assertEqual(page.locator(".cam").count(), 0)
        self.assertIn("CORI-EN002", page.inner_text(".sheet"))
        self.assertIn("$90.00", page.inner_text(".sheet"))
        # (and the reader's files came from Card Vault itself, nowhere else)
        reader = [u.rsplit("/", 1)[1] for u in self.asked if "/vendor/tesseract-5.1.1/" in u]
        self.assertIn("tesseract.min.js", reader)
        self.assertIn("eng.traineddata.gz", reader)
        self.assertTrue(any(f.startswith("tesseract-core-") and f.endswith(".wasm") for f in reader), reader)
        self.assertEqual([u for u in self.asked if not u.startswith(self.url.split("/next/")[0]) and "tcgplayer-cdn" not in u], [])

    def test_not_sure(self):
        # (a code that reads as near one real code as another, a digit short: both their printings, to choose from)
        page = self.page(self.browser, "#/add")
        page.click(".search-cam")
        page.wait_for_selector(".cam-nocam")
        unsure = os.path.join(self.dir, "unsure.jpg")
        fake_card.on_table(fake_card.card("CORI-EN02")).save(unsure, quality=88)
        page.set_input_files(".cam-photo input", unsure)
        page.wait_for_selector(".cam-result b.num", timeout=60000)
        self.assertIn("Couldn't be sure of the code. Is it one of these?", page.inner_text(".cam-result"))
        self.assertEqual(sorted(page.inner_text(".cam-result b.num").split(" or ")), ["CORI-EN002", "CORI-EN020"])
        picks = [" ".join(t.split()) for t in page.locator(".cam-pick").all_inner_texts()]
        self.assertEqual(len(picks), 3)
        self.assertTrue(any(p.startswith("Other Monster CORI-EN020") for p in picks), picks)
        page.locator(".cam-pick", has_text="Other Monster").click()
        page.wait_for_selector(".sheet #addTitle")
        self.assertIn("CORI-EN020", page.inner_text(".sheet"))

    def test_nothing_to_read(self):
        page = self.page(self.browser, "#/add")
        page.click(".search-cam")
        page.wait_for_selector(".cam-nocam")
        blank = os.path.join(self.dir, "blank.png")
        fake_card.Image.new("RGB", (800, 600), (200, 200, 200)).save(blank)
        page.set_input_files(".cam-photo input", blank)
        page.wait_for_selector("text=Couldn't read a code.", timeout=60000)
        page.locator(".cam-result .btn", has_text="Type it instead").click()
        self.assertEqual(page.locator(".cam").count(), 0)

    @unittest.skipIf(FFMPEG is None, "ffmpeg isn't installed")
    def test_the_camera_at_a_show(self):
        # Chromium's pretend camera, showing a video made to put the card in the outline: first where the outline is
        # (a blank video), then the card there
        blank = os.path.join(self.dir, "blank.y4m")
        self.video(fake_card.Image.new("RGB", (1280, 960), (90, 80, 70)), blank)
        b1 = self.pw.chromium.launch(args=["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--use-file-for-fake-video-capture=" + blank])
        self.addCleanup(b1.close)
        page = self.page(b1, "#/show")
        page.click(".search-cam")
        page.wait_for_function("document.querySelector('.cam-video').videoWidth > 0")
        geo = page.evaluate("""(() => { const v = document.querySelector('.cam-video'), r = document.querySelector('.cam-view').getBoundingClientRect(), g = document.querySelector('.cam-guide').getBoundingClientRect();
          const vw = v.videoWidth, vh = v.videoHeight, s = Math.max(r.width / vw, r.height / vh), ox = (r.width - vw * s) / 2, oy = (r.height - vh * s) / 2;
          return {vw, vh, x: (g.left - r.left - ox) / s, y: (g.top - r.top - oy) / s, w: g.width / s, h: g.height / s}; })()""")
        frame = fake_card.Image.new("RGB", (geo["vw"], geo["vh"]), (150, 120, 90))
        frame.paste(self.card.resize((round(geo["w"]), round(geo["h"])), fake_card.Image.LANCZOS), (round(geo["x"]), round(geo["y"])))
        real = os.path.join(self.dir, "card.y4m")
        self.video(frame, real)
        b2 = self.pw.chromium.launch(args=["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--use-file-for-fake-video-capture=" + real])
        self.addCleanup(b2.close)
        page = self.page(b2, "#/show")
        page.click(".search-cam")
        page.wait_for_selector(".cam-shutter:not([disabled])")
        page.click(".cam-shutter")
        page.wait_for_selector(".cam-result b.num", timeout=60000)
        self.assertEqual(page.inner_text(".cam-result b.num"), "CORI-EN002")
        page.locator(".cam-pick", has_text="Ultra").click()
        # (into the stack; the camera stays open for the next card)
        page.wait_for_selector(".cam-hint >> text=Added Some Monster Name. Next card?")
        self.assertEqual(page.evaluate("JSON.parse(localStorage.getItem('mtgv.showStack')).map(l => [l.pid, l.qty])"), [[21, 1]])
        page.click(".cam-shutter")
        page.wait_for_selector(".cam-result b.num", timeout=60000)
        page.locator(".cam-pick", has_text="Ultra").click()
        page.wait_for_selector(".cam-hint >> text=Next card?")
        self.assertEqual(page.evaluate("JSON.parse(localStorage.getItem('mtgv.showStack')).map(l => [l.pid, l.qty])"), [[21, 2]])
        page.click(".cam-top .icon-btn")
        page.wait_for_selector(".show-line")
        self.assertIn("Some Monster Name", page.inner_text(".show-line"))

    def video(self, im, path):
        png = path + ".png"
        im.save(png)
        subprocess.run([FFMPEG, "-y", "-loglevel", "error", "-loop", "1", "-i", png, "-t", "2", "-r", "10", "-pix_fmt", "yuv420p", path], check=True)


if __name__ == "__main__":
    unittest.main()
