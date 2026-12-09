"""The camera's reader itself (cardread.js): what's read matched to the real code nearest it, allowing for what the
reader mixes up; readings that are each a little wrong adding up to the right code, and none chosen when two codes are
as near; a crooked card turned level; and the whole thing on a made-up card held crooked in the outline, and on a
photo of one on a busy playmat it can't be found on (looked over whole).
These use made-up cards (fake_card.py).
Run: python -m unittest discover -s next/tests
"""
import io
import random
import unittest

from test_next import site, sync_playwright, GROUPS
import fake_card
from fake_card import Image, ImageDraw

KNOWN = ["CORI-EN091", "CORI-EN001", "CORI-EN002", "CORE-EN091", "LON-073", "BLMM-EN073", "SDRR-EN043", "SDRR-EN045", "RA04-EN025"]


def png(im):
    b = io.BytesIO()
    im.save(b, "PNG")
    return b.getvalue()


def playmat(c, W=1500, H=2000, seed=3):
    """The card, a little turned, on a busy printed playmat, about two fifths of the photo across."""
    random.seed(seed)
    bg = Image.new("RGB", (W, H), (210, 170, 160))
    g = ImageDraw.Draw(bg)
    for _ in range(260):
        x, y, r = random.randint(0, W), random.randint(0, H), random.randint(20, 160)
        g.ellipse([x - r, y - r, x + r, y + r], fill=(random.randint(0, 255), random.randint(0, 255), random.randint(0, 255)))
    for _ in range(40):
        g.line([random.randint(0, W), random.randint(0, H), random.randint(0, W), random.randint(0, H)], fill=(20, 20, 30), width=random.randint(4, 14))
    s = W * .45 / c.width
    cc = c.resize((int(c.width * s), int(c.height * s)), Image.LANCZOS).convert("RGBA").rotate(-4, expand=True)
    bg.paste(cc, ((W - cc.width) // 2, int(H * .2)), cc)
    return bg


@unittest.skipIf(sync_playwright is None, "Playwright isn't installed")
class Reader(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.url, cls.stop = site([[21, 0, "Some Monster Name", "CORI-EN002", 1, [0, 3, 3, 3, 3, 3]]], GROUPS)
        card = fake_card.card("CORI-EN002")
        # (the card as the camera's outline frames it: a little room round it, and held 5° crooked)
        held = Image.new("RGB", (int(card.width * 1.06), int(card.height * 1.06)), (40, 40, 40))
        turned = card.convert("RGBA").rotate(5, resample=Image.BICUBIC, expand=False)
        held.paste(turned, ((held.width - card.width) // 2, (held.height - card.height) // 2), turned)
        cls.images = {"level.png": png(card), "held.png": png(held), "playmat.png": png(playmat(card))}
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch()

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()
        cls.stop()

    def setUp(self):
        ctx = self.browser.new_context()
        self.addCleanup(ctx.close)
        ctx.route("https://tcgplayer-cdn.tcgplayer.com/**", lambda r: r.fulfill(status=404, body=""))
        ctx.route("**/test-pictures/*", lambda r: r.fulfill(status=200, content_type="image/png", body=self.images[r.request.url.rsplit("/", 1)[1]]))
        self.page = ctx.new_page()
        errors = []
        self.page.on("pageerror", lambda e: errors.append(str(e)))
        self.addCleanup(lambda: self.assertEqual(errors, []))
        self.page.goto(self.url)
        self.page.evaluate("async known => { window.R = await import('./js/cardread.js'); window.KNOWN = new Set(known); "
                           "window.picture = async name => { const im = new Image(); im.src = '/test-pictures/' + name; await im.decode(); return im; }; }", KNOWN)

    def nearest(self, text):
        return self.page.evaluate("t => R.nearestCodes(t, KNOWN, 2.6)", text)

    def test_nearest_codes(self):
        self.assertEqual(self.nearest("CORI-EN091")[0], {"code": "CORI-EN091", "cost": 0})
        # (the reader's usual mix-ups: E read as F, 0 as O)
        best, nxt = self.nearest("CORI-FNO91")[:2]
        self.assertEqual(best["code"], "CORI-EN091")
        self.assertLess(best["cost"], .5)
        self.assertGreater(nxt["cost"], best["cost"] + .3)
        # (a stray mark touching the code costs a little; one past a space, nothing)
        self.assertEqual(self.nearest("LCORI-EN091")[0], {"code": "CORI-EN091", "cost": .5})
        self.assertEqual(self.nearest("L CORI-EN091")[0], {"code": "CORI-EN091", "cost": 0})
        # (a short old code doesn't win on a piece of a longer one: what's joined on before it counts against it)
        self.assertNotIn("LON-073", [h["code"] for h in self.nearest("BIVIM-INO73")][:1])
        # (nothing like a code: nothing)
        self.assertEqual(self.nearest("ATK/2500 DEF/2000"), [])
        self.assertEqual(self.nearest("Ef"), [])

    def read_with(self, name, reads):
        """readCard on a picture, the reader's readings made up: each line it reads gets the next of `reads` (round again
        when they run out)."""
        return self.page.evaluate("""async ([name, reads]) => {
          const card = R.guided(await picture(name), {x: 0, y: 0, w: 590, h: 860});
          let n = 0;
          const r = await R.readCard(card, KNOWN, async () => reads[n++ % reads.length]);
          return {code: r.code, maybe: r.maybe, n};
        }""", [name, reads])

    def test_readings_add_up(self):
        # (each reading a little wrong, in different places: still the right code)
        r = self.read_with("level.png", ["CORI-FN091", "C0RI-EN09I", "CORl-ENO9l"])
        self.assertEqual(r["code"], "CORI-EN091")
        # (one reading right and the rest nothing like a code: still that code, once it's well ahead)
        self.assertEqual(self.read_with("level.png", ["CORI-EN091", "~~", "ATK"])["code"], "CORI-EN091")

    def test_not_sure(self):
        # (readings as much for one code as another: none chosen; the two to choose from)
        r = self.read_with("level.png", ["SDRR-EN045", "SDRR-EN043"])
        self.assertIsNone(r["code"])
        self.assertEqual(sorted(r["maybe"]), ["SDRR-EN043", "SDRR-EN045"])
        # (nothing like a code anywhere: nothing, and nothing to choose from)
        r = self.read_with("level.png", ["If this card is Summoned", "ATK/2500"])
        self.assertIsNone(r["code"])
        self.assertEqual(r["maybe"], [])
        self.assertGreater(r["n"], 4)

    def test_crooked_card_turned_level(self):
        turned = self.page.evaluate("async () => { const im = await picture('held.png'); return R.upright(R.guided(im, {x: 0, y: 0, w: im.width, h: im.height})).turned || 0; }")
        self.assertAlmostEqual(abs(turned), 5, delta=1)
        level = self.page.evaluate("async () => R.upright(R.guided(await picture('level.png'), {x: 0, y: 0, w: 590, h: 860})).turned || 0")
        self.assertEqual(level, 0)

    def read(self, how):
        return self.page.evaluate("""async how => {
          const im = await picture(how === 'held' ? 'held.png' : 'playmat.png');
          const card = how === 'held' ? R.guided(im, {x: 0, y: 0, w: im.width, h: im.height}) : R.onPhoto(im);
          const r = await R.readCard(card, KNOWN);
          return {code: r.code, card: !!card.card};
        }""", how)

    def test_held_crooked_in_the_outline(self):
        self.assertEqual(self.read("held"), {"code": "CORI-EN002", "card": True})

    def test_photo_on_a_busy_playmat(self):
        # (the card can't be told from the playmat: the photo's looked over whole)
        self.assertEqual(self.read("playmat"), {"code": "CORI-EN002", "card": False})


if __name__ == "__main__":
    unittest.main()
