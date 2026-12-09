"""Your own photos of cards: taken or chosen on a card's page, lined up with a card-shaped frame, shown for that printing
everywhere (before TCGplayer's), kept on the device, and sent to your other devices through Google Drive (a small
picture each, in a "Card Vault photos" folder); changed or removed on one device, changed or removed on the other.
Run: python -m unittest discover -s next/tests
"""
import io
import json
import re
import unittest
from urllib.parse import urlparse, parse_qs

from test_next import site, sync_playwright
from test_photos import PRODUCTS, GROUPS, Image
from test_sync import FakeDrive, SIGNED_IN

SYNC_FILE = "Card Vault sync.json"


class PhotoDrive(FakeDrive):
    """The pretend Drive, with folders, pictures and the bin as well."""
    def handle(self, route, request):
        if self.signed_out:
            return route.fulfill(status=401, body="{}")
        u = urlparse(request.url)
        q = parse_qs(u.query)
        m = re.match(r"^/(upload/)?drive/v3/files/?([^/?]*)$", u.path)
        upload, fid = bool(m.group(1)), m.group(2)
        if request.method == "GET" and not fid:
            query = q.get("q", [""])[0]
            name, mime = re.search(r"name = '([^']+)'", query).group(1), re.search(r"mimeType = '([^']+)'", query)
            hits = [i for i, f in self.files.items() if f["name"] == name and not f.get("trashed") and (not mime or f.get("mime") == mime.group(1))]
            return route.fulfill(json={"files": [{"id": i} for i in hits]})
        if request.method == "GET" and fid in self.files:
            f = self.files[fid]
            if q.get("alt") == ["media"]:
                return route.fulfill(body=f["content"], content_type=f.get("mime") or "application/json")
            return route.fulfill(json={"id": fid, "trashed": bool(f.get("trashed"))})
        if request.method == "POST" and not upload:   # (a folder)
            meta = json.loads(request.post_data)
            return route.fulfill(json={"id": self.add(meta, b"")})
        if request.method == "POST" and upload:
            body = request.post_data_buffer
            boundary = re.match(rb"--(cvn[a-z0-9]+)", body).group(1)
            parts = [p for p in body.split(b"--" + boundary) if p.strip() and p.strip() != b"--"]
            meta = json.loads(parts[0].split(b"\r\n\r\n", 1)[1])
            content = parts[1].split(b"\r\n\r\n", 1)[1]
            content = content[:-2] if content.endswith(b"\r\n") else content
            if meta.get("mimeType") == "application/json":
                content = content.decode("utf-8")
            return route.fulfill(json={"id": self.add(meta, content)})
        if request.method == "PATCH" and not upload:   # (into the bin)
            if fid not in self.files:
                return route.fulfill(status=404, body="{}")
            self.files[fid]["trashed"] = json.loads(request.post_data).get("trashed")
            return route.fulfill(json={"id": fid})
        return super().handle(route, request)

    def add(self, meta, content):
        self.n += 1
        fid = "f%d" % self.n
        self.files[fid] = {"name": meta["name"], "mime": meta.get("mimeType"), "parents": meta.get("parents"), "content": content}
        return fid

    def data(self):
        return json.loads(next(f["content"] for f in self.files.values() if f["name"] == SYNC_FILE))

    def kinds(self, mime):
        return {i: f for i, f in self.files.items() if f.get("mime") == mime}


def picture(w, h, halves=True):
    """A PNG: the left half red and the right half blue (or all green)."""
    img = Image.new("RGB", (w, h), (0, 170, 0))
    if halves:
        img.paste((220, 20, 20), (0, 0, w // 2, h))
        img.paste((20, 40, 220), (w // 2, 0, w, h))
    b = io.BytesIO()
    img.save(b, "PNG")
    return b.getvalue()


# (the colour at a spot of a printing's photo, and the photo's size: [w, h, [r, g, b]])
PIXEL = """async ([pid, x, y]) => {
  const url = window.cvn.photos.ownPhoto(pid);
  if (!url) return null;
  const bmp = await createImageBitmap(await (await fetch(url)).blob());
  const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
  const g = c.getContext('2d'); g.drawImage(bmp, 0, 0);
  x = Math.round(x * bmp.width / 590); y = Math.round(y * bmp.height / 860);   // (spots given on a 590 x 860 card)
  return [bmp.width, bmp.height, Array.from(g.getImageData(x, y, 1, 1).data.slice(0, 3))];
}"""
# (a photo saved straight away, of one colour)
SAVE = """async ([pid, number, color]) => {
  const c = document.createElement('canvas'); c.width = 59; c.height = 86;
  const g = c.getContext('2d'); g.fillStyle = color; g.fillRect(0, 0, 59, 86);
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.95));
  window.cvn.photos.savePhoto({id: pid, number}, blob);
}"""


def near(rgb, want, tol=40):
    return all(abs(a - b) <= tol for a, b in zip(rgb, want))


@unittest.skipIf(sync_playwright is None or Image is None, "Playwright or Pillow isn't installed")
class OwnPhotos(unittest.TestCase):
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

    def device(self, drive=None, ctx=None):
        if ctx is None:
            ctx = self.browser.new_context(viewport={"width": 673, "height": 957})
            self.addCleanup(ctx.close)
            if drive:
                ctx.add_init_script(SIGNED_IN)
                ctx.route("https://www.googleapis.com/**", drive.handle)
            ctx.route("https://tcgplayer-cdn.tcgplayer.com/**", lambda r: r.fulfill(status=404, body=""))
            ctx.route("**/card-images/*.jpg", lambda r: r.fulfill(status=404, body=""))
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        self.addCleanup(lambda: self.assertEqual(errors, []))
        page.goto(self.url)
        page.wait_for_function("window.cvn && window.cvn.store.db.loaded && window.cvn.data.info.ready", timeout=15000)
        return page

    def card(self, page, pid):
        page.evaluate("id => { location.hash = '#/card/' + id; }", pid)
        page.wait_for_selector(".slab-label")

    def slab_src(self, page):
        """The picture the card's page settles on (None: a drawn stand-in)."""
        page.wait_for_function("() => { const s = document.querySelector('.slab .sleeve'), i = s && s.querySelector('img'); return s && (i && i.complete && i.naturalWidth > 0 || s.querySelector('.stand-in')); }")
        return page.evaluate("() => { const i = document.querySelector('.slab .sleeve img'); return i ? i.getAttribute('src') : null; }")

    def line_up(self, page, png):
        page.get_by_role("button", name=re.compile("photo", re.I)).first.click()
        page.locator("input[data-photo-file]").set_input_files(files=[{"name": "card.png", "mimeType": "image/png", "buffer": png}])
        page.wait_for_selector(".crop-canvas")
        page.wait_for_function("document.querySelector('.crop-canvas').width > 0")
        return page.locator(".crop-canvas").bounding_box()

    def save(self, page):
        page.get_by_role("button", name="Save photo").click()
        page.wait_for_selector(".sheet", state="detached")
        page.wait_for_function("document.querySelector('.slab .sleeve img') && document.querySelector('.slab .sleeve img').src.startsWith('blob:')")

    def test_add_a_photo_and_it_shows_everywhere(self):
        page = self.device()
        self.card(page, 102)
        self.assertIsNone(page.evaluate("window.cvn.photos.ownPhoto(102)"))
        self.assertIn("Add your photo", page.locator(".slab").inner_text())
        self.line_up(page, picture(590, 860))
        self.save(page)
        self.assertIn("Saved your photo", page.locator(".toast").inner_text())
        self.assertEqual(page.locator(".slab .similar-tag").inner_text(), "Your photo")
        recs = page.evaluate("window.cvn.store.db.photos.map(r => [r.id, r.pid, r.file, r.number])")
        self.assertEqual(recs, [["ph102", 102, None, "CORI-EN027"]])
        # the picture kept is card-shaped, 1180 x 1720 (sharp right across the Duo), and lined up as it was: red on the
        # left, blue on the right
        w, h, left = page.evaluate(PIXEL, [102, 100, 430])
        self.assertEqual([w, h], [1180, 1720])
        self.assertTrue(near(left, (220, 20, 20)), left)
        self.assertTrue(near(page.evaluate(PIXEL, [102, 490, 430])[2], (20, 40, 220)))
        # in a master set's binder too, and after opening the app again
        page.reload()
        page.wait_for_function("window.cvn && window.cvn.store.db.loaded && window.cvn.photos.ownPhoto(102)", timeout=15000)
        self.card(page, 102)
        page.wait_for_function("document.querySelector('.slab .sleeve img') && document.querySelector('.slab .sleeve img').src.startsWith('blob:')")
        self.assertIn("Your photo", page.locator(".slab").inner_text())
        # (a printing with no photo of your own still shows the others)
        self.card(page, 101)
        self.assertFalse((self.slab_src(page) or "").startswith("blob:"))

    def test_lining_up(self):
        page = self.device()
        self.card(page, 100)
        # moved right by a quarter of the frame: the left quarter is empty (dark), red starts there and blue comes later
        box = self.line_up(page, picture(590, 860))
        x, y = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
        page.mouse.move(x, y)
        page.mouse.down()
        page.mouse.move(x + box["width"] / 4, y, steps=6)
        page.mouse.up()
        self.save(page)
        self.assertTrue(near(page.evaluate(PIXEL, [100, 60, 430])[2], (22, 24, 28), 20))
        self.assertTrue(near(page.evaluate(PIXEL, [100, 200, 430])[2], (220, 20, 20)))
        self.assertTrue(near(page.evaluate(PIXEL, [100, 400, 430])[2], (220, 20, 20)))
        self.assertTrue(near(page.evaluate(PIXEL, [100, 560, 430])[2], (20, 40, 220)))
        # a sideways photo turned a quarter: the red half on top now; zoomed out, the edges show
        self.line_up(page, picture(860, 590))
        page.get_by_role("button", name="Turn").click()
        self.save(page)
        self.assertTrue(near(page.evaluate(PIXEL, [100, 295, 200])[2], (220, 20, 20)))
        self.assertTrue(near(page.evaluate(PIXEL, [100, 295, 660])[2], (20, 40, 220)))
        self.line_up(page, picture(590, 860, halves=False))
        page.locator(".sheet input[type=range]").fill("0.5")
        self.save(page)
        self.assertTrue(near(page.evaluate(PIXEL, [100, 20, 20])[2], (22, 24, 28), 20))
        self.assertTrue(near(page.evaluate(PIXEL, [100, 295, 430])[2], (0, 170, 0)))
        # one record for the printing, however many times it was changed
        self.assertEqual(page.evaluate("window.cvn.store.db.photos.length"), 1)

    def test_remove_and_undo(self):
        page = self.device()
        self.card(page, 102)
        self.line_up(page, picture(590, 860))
        self.save(page)
        page.get_by_role("button", name="Your photo").click()
        page.get_by_role("button", name="Remove your photo").click()
        page.wait_for_function("!window.cvn.photos.ownPhoto(102)")
        self.assertEqual(page.evaluate("window.cvn.store.db.photos.length"), 0)
        self.assertFalse((self.slab_src(page) or "").startswith("blob:"))
        page.locator(".toast button", has_text="Undo").click()
        page.wait_for_function("window.cvn.photos.ownPhoto(102)")
        self.assertTrue(near(page.evaluate(PIXEL, [102, 100, 430])[2], (220, 20, 20)))

    def test_a_picture_that_isnt_one(self):
        page = self.device()
        self.card(page, 102)
        page.get_by_role("button", name="Add your photo").click()
        page.locator("input[data-photo-file]").set_input_files(files=[{"name": "notes.png", "mimeType": "image/png", "buffer": b"not a picture"}])
        page.wait_for_selector("[role=alert]")
        self.assertIn("can't open that file", page.locator("[role=alert]").inner_text())
        self.assertEqual(page.evaluate("window.cvn.store.db.photos.length"), 0)
        # and where to find a scan of the exact printing
        link = page.get_by_role("link", name=re.compile("Yugipedia"))
        self.assertEqual(link.get_attribute("href"), "https://yugipedia.com/index.php?search=CORI-EN027")

    def test_photos_go_to_your_other_devices(self):
        drive = PhotoDrive()
        duo, pc = self.device(drive), self.device(drive)
        duo.evaluate(SAVE, [102, "CORI-EN027", "#d01818"])
        duo.evaluate("() => window.cvn.sync.syncNow()")
        folders = drive.kinds("application/vnd.google-apps.folder")
        self.assertEqual([f["name"] for f in folders.values()], ["Card Vault photos"])
        pics = drive.kinds("image/jpeg")
        self.assertEqual([(f["name"], f["parents"]) for f in pics.values()], [("Card Vault photo CORI-EN027.jpg", list(folders))])
        first = next(iter(pics))
        self.assertEqual([(r["pid"], r["file"]) for r in drive.data()["stores"]["photos"]], [(102, first)])
        # the PC: the record, then its picture
        pc.evaluate("() => window.cvn.sync.syncNow()")
        self.assertTrue(near(pc.evaluate(PIXEL, [102, 30, 40])[2], (208, 24, 24)))
        self.card(pc, 102)
        pc.wait_for_function("document.querySelector('.slab .sleeve img') && document.querySelector('.slab .sleeve img').src.startsWith('blob:')")
        # a photo the PC takes goes into the same folder
        pc.evaluate(SAVE, [100, "CORI-EN027", "#18d018"])
        pc.evaluate("() => window.cvn.sync.syncNow()")
        self.assertEqual(len(drive.kinds("application/vnd.google-apps.folder")), 1)
        self.assertEqual({f["parents"][0] for f in drive.kinds("image/jpeg").values()}, set(folders))
        # changed on the Duo: the old copy goes in the bin, and the PC shows the new one
        duo.evaluate(SAVE, [102, "CORI-EN027", "#1828d0"])
        duo.evaluate("() => window.cvn.sync.syncNow()")
        self.assertTrue(drive.files[first]["trashed"])
        pc.evaluate("() => window.cvn.sync.syncNow()")
        self.assertTrue(near(pc.evaluate(PIXEL, [102, 30, 40])[2], (24, 40, 208)))
        duo.evaluate("() => window.cvn.sync.syncNow()")
        self.assertTrue(near(duo.evaluate(PIXEL, [100, 30, 40])[2], (24, 208, 24)))
        # removed on the PC: gone from the Duo, its copy in the bin
        newest = drive.data()["stores"]["photos"]
        pc.evaluate("() => window.cvn.photos.removePhoto({id: 102})")
        pc.evaluate("() => window.cvn.sync.syncNow()")
        duo.evaluate("() => window.cvn.sync.syncNow()")
        self.assertIsNone(duo.evaluate("window.cvn.photos.ownPhoto(102)"))
        self.assertEqual(duo.evaluate("window.cvn.store.db.photos.map(r => r.pid)"), [100])
        gone = next(r["file"] for r in newest if r["pid"] == 102)
        self.assertTrue(drive.files[gone]["trashed"])
        # (and the Duo let its copy of the picture go)
        duo.reload()
        duo.wait_for_function("window.cvn && window.cvn.store.db.loaded && window.cvn.photos.ownPhoto(100)", timeout=15000)
        self.assertIsNone(duo.evaluate("window.cvn.photos.ownPhoto(102)"))

    def test_photos_wait_until_sync_is_on(self):
        drive = PhotoDrive()
        page = self.device()
        page.evaluate(SAVE, [102, "CORI-EN027", "#d01818"])
        page.evaluate("() => window.cvn.sync.syncNow()")
        self.assertEqual(drive.files, {})
        self.assertEqual(page.evaluate("window.cvn.store.db.photos.map(r => r.file)"), [None])


if __name__ == "__main__":
    unittest.main()
