"""Close buttons kept clear of what the phone puts at the screen's edges: on the Duo, its clock and battery sit up the
right-hand side, and the phone tells the page how much room to leave (its "safe area"). The card up close and the
sheets that slide up keep their X out of that room, upright and sideways; a phone with nothing there keeps the X in
the corner.
Run: python -m unittest discover -s next/tests
"""
import unittest

from test_next import site, sync_playwright
from test_binder import PRODUCTS, GROUPS, LIST

# (the room the Duo leaves, roughly: upright 673 x 957, sideways 957 x 673)
UPRIGHT = {"width": 673, "height": 957}, {"top": 30, "right": 130, "bottom": 20, "left": 0}
SIDEWAYS = {"width": 957, "height": 673}, {"top": 20, "right": 85, "bottom": 20, "left": 0}
NOTHING = {"width": 673, "height": 957}, {"top": 0, "right": 0, "bottom": 0, "left": 0}


@unittest.skipIf(sync_playwright is None, "Playwright isn't installed")
class StatusArea(unittest.TestCase):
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

    def open(self, screen):
        viewport, insets = screen
        ctx = self.browser.new_context(viewport=viewport, reduced_motion="reduce")
        self.addCleanup(ctx.close)
        page = ctx.new_page()
        ctx.new_cdp_session(page).send("Emulation.setSafeAreaInsetsOverride", {"insets": insets})
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        self.addCleanup(lambda: self.assertEqual(errors, []))
        page.goto(self.url)
        page.wait_for_function("window.cvn && window.cvn.data.info.ready && window.cvn.store.db.loaded", timeout=15000)
        page.evaluate("() => { window.cvn.store.put('lists', Object.assign(%s, {view: 'flip'})); }" % LIST)
        page.evaluate("location.hash = '#/set/cori'")
        page.wait_for_selector(".spread button.pocket")
        return page, viewport["width"] - insets["right"]

    def assert_clear(self, box, edge, msg):
        self.assertLessEqual(box["x"] + box["width"], edge, msg)

    def test_the_card_up_close(self):
        for screen in (UPRIGHT, SIDEWAYS):
            page, edge = self.open(screen)
            page.locator(".spread button.pocket").first.click()
            page.wait_for_selector(".zoom")
            close = page.locator(".zoom-close")
            self.assert_clear(close.bounding_box(), edge, screen)
            # (and above the card, not on it)
            self.assertLessEqual(close.bounding_box()["y"] + close.bounding_box()["height"], page.locator(".zoom-stage").bounding_box()["y"])
            close.click()
            page.wait_for_selector(".zoom", state="detached")

    def test_a_tall_sheet(self):
        page, edge = self.open(UPRIGHT)
        page.click("[aria-label='Binder layout']")
        close = page.locator(".sheet .sheet-head .icon-btn")
        # (a sheet with lots in it reaches up where the clock is)
        page.evaluate("document.querySelector('.sheet').insertAdjacentHTML('beforeend', '<div style=\"height:2000px\"></div>')")
        page.wait_for_function("document.querySelector('.sheet').getBoundingClientRect().top < 60")
        self.assert_clear(close.bounding_box(), edge, "the sheet's X")
        close.click()
        page.wait_for_selector(".sheet", state="detached")
        # (sideways, a sheet sits in the middle, away from the edges)
        page, edge = self.open(SIDEWAYS)
        page.click("[aria-label='Binder layout']")
        self.assert_clear(page.locator(".sheet .sheet-head .icon-btn").bounding_box(), edge, "the sideways sheet's X")

    def test_nothing_there_keeps_the_corner(self):
        page, edge = self.open(NOTHING)
        page.locator(".spread button.pocket").first.click()
        page.wait_for_selector(".zoom")
        box = page.locator(".zoom-close").bounding_box()
        self.assertEqual(box["x"] + box["width"], edge - 10)
        page.keyboard.press("Escape")
        page.wait_for_selector(".zoom", state="detached")
        page.click("[aria-label='Binder layout']")
        box = page.locator(".sheet .sheet-head .icon-btn").bounding_box()
        self.assertGreater(box["x"] + box["width"], edge - 30)


if __name__ == "__main__":
    unittest.main()
