"""The camera's reader (cardread.js) on made-up Magic cards (mtg_card.py): the corner's collector number and set code
read and put together into the card's number ("0107 U" over "DSK • EN" is DSK-107), the old way of writing it
("107/281"), a Japanese card, a card held crooked in the outline; and none chosen for a card whose number isn't a
card's, or an older card with no set code printed, with a long list of real-looking numbers to be mistaken for.
Run: python -m unittest discover -s tests
"""
import base64
import io
import itertools
import unittest

from harness import site, open_app, sync_playwright
import mtg_card


def data_url(im):
    b = io.BytesIO()
    im.save(b, "PNG")
    return "data:image/png;base64," + base64.b64encode(b.getvalue()).decode()


# (every three-letter set code there could be, each with numbers 1 to 300: plenty to be mistaken for)
KNOWN = sorted({"%s-%d" % ("".join(c), n) for c in itertools.islice(itertools.product("ABCDEFGHIKLMNOPRSTUW", repeat=3), 0, 2000, 7) for n in range(1, 301)}
               | {"DSK-107", "DMU-107", "BLB-331", "WAR-12", "DSK-10", "DSK-17", "DSC-107", "BRO-107"})


@unittest.skipIf(sync_playwright is None, "Playwright isn't installed")
class Reader(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.url, cls.stop = site(japanese=False, decks=None)
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch()
        ctx, cls.page, cls.errs = open_app(cls.browser, cls.url)
        cls.ctx = ctx

    @classmethod
    def tearDownClass(cls):
        cls.ctx.close()
        cls.browser.close()
        cls.pw.stop()
        cls.stop()

    def read(self, im, guided=True):
        return self.page.evaluate("""async ([src, known, guided]) => {
          const cr = await import('./js/cardread.js');
          const img = new Image(); img.src = src; await img.decode();
          const card = guided ? cr.guided(img, {x: 0, y: 0, w: img.width, h: img.height}) : cr.onPhoto(img);
          const r = await cr.readCard(card, known);
          return r.code;
        }""", [data_url(im), KNOWN, guided])

    def test_numbers(self):
        for num, line, code in [("0107 U", "DSK • EN  JOHN AVON", "DSK-107"), ("107/281 R", "DMU • EN  CHRIS RAHN", "DMU-107"),
                                ("0331 M", "BLB • EN  RAOUL VITALE", "BLB-331"), ("0012 R", "WAR • JP  MAGALI", "WAR-12")]:
            c = mtg_card.card(num, line)
            self.assertEqual(self.read(mtg_card.held(c)), code, "held: " + num + " / " + line)
            self.assertEqual(self.read(c, guided=False), code, "a photo: " + num + " / " + line)

    def test_none_chosen_when_unsure(self):
        for num, line in [("0999 R", "QZX • EN  JOHN AVON"), ("214/249 C", "  ANTHONY WATERS")]:
            c = mtg_card.card(num, line)
            self.assertIsNone(self.read(mtg_card.held(c)), "held: " + num + " / " + line)
            self.assertIsNone(self.read(c, guided=False), "a photo: " + num + " / " + line)

    def test_what_a_line_says(self):
        r = self.page.evaluate("""async () => { const cr = await import('./js/cardread.js');
          return [cr.cornerOf('0107 R\\nDSK EN JOHN AVON'), cr.cornerOf('107/281 M\\nDMU  EN'), cr.cornerOf('214/249 C\\nANTHONY WATERS'), cr.cornerOf('JOHN AVON')]; }""")
        self.assertEqual(r[0], {"nums": ["107"], "codes": ["DSK"]})
        self.assertEqual(r[1], {"nums": ["107"], "codes": ["DMU"]})
        self.assertEqual(r[2], {"nums": ["214"], "codes": []})
        self.assertEqual(r[3], {"nums": [], "codes": []})


if __name__ == "__main__":
    unittest.main()
