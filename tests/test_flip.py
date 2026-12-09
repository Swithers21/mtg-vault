"""Flipping through a master set like a real binder: the black inside cover with page 1 on the right, then two pages
at a time (2 and 3, 4 and 5 ...), ending on the back cover when the pages run out on a left page. Turned with the
arrows, a swipe, or the arrow keys; a page turns over the spine. Arranging shows the pages down the screen. The binder,
its pages and the sleeves the cards are in can be coloured; a tap on a card shows it up close, to zoom in on.
Run: python -m unittest discover -s next/tests
"""
import unittest

from test_next import site, sync_playwright
from test_binder import PRODUCTS, GROUPS, LIST


@unittest.skipIf(sync_playwright is None, "Playwright isn't installed")
class Flip(unittest.TestCase):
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

    def open(self, motion="reduce", per=9):
        ctx = self.browser.new_context(viewport={"width": 673, "height": 957}, reduced_motion=motion)
        self.addCleanup(ctx.close)
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(self.url)
        page.wait_for_function("window.cvn && window.cvn.data.info.ready && window.cvn.store.db.loaded", timeout=15000)
        self.addCleanup(lambda: self.assertEqual(errors, []))
        page.evaluate("() => { window.cvn.store.put('lists', Object.assign(%s, {per: %d})); }" % (LIST, per))
        page.evaluate("location.hash = '#/set/cori'")
        page.wait_for_selector(".pocket")
        return page

    def at(self, page):
        return page.inner_text(".flip-at")

    def sides(self, page):
        # what each side of the open binder shows: "cover", or how many cards and empty pockets
        return page.evaluate("""[...document.querySelectorAll('.spread > .fside')].map(s => s.classList.contains('cover-in') ? 'cover'
            : s.querySelectorAll('.pocket:not(.filler)').length + '+' + s.querySelectorAll('.filler').length)""")

    def test_flipping_through_like_a_binder(self):
        page = self.open()
        page.click("[aria-label='Binder layout']")
        page.locator(".sheet .chip", has_text="Flip like a binder").click()
        page.locator(".sheet [aria-label='Close']").click()
        page.wait_for_selector(".spread")
        self.assertEqual(page.evaluate("window.cvn.store.db.lists[0].view"), "flip")
        # the inside cover, and page 1 on the right
        self.assertEqual(self.at(page), "Inside cover and page 1")
        self.assertEqual(self.sides(page), ["cover", "9+0"])
        self.assertTrue(page.locator("[aria-label='Turn back a page']").is_disabled())
        self.assertIn("0 of 11", page.inner_text(".flip-progress"))
        # 11 cards, 9 to a page: page 2 on the left (2 cards, 7 empty pockets), the back cover on the right
        page.click("[aria-label='Turn the page']")
        page.wait_for_function("document.querySelector('.flip-at').textContent === 'Page 2 and the back cover'")
        self.assertEqual(self.sides(page), ["2+7", "cover"])
        self.assertTrue(page.locator("[aria-label='Turn the page']").is_disabled())
        # back, with the arrow key
        page.keyboard.press("ArrowLeft")
        page.wait_for_function("document.querySelector('.flip-at').textContent === 'Inside cover and page 1'")
        page.keyboard.press("ArrowRight")
        page.wait_for_function("document.querySelector('.flip-at').textContent === 'Page 2 and the back cover'")
        # a pocket shows its card up close
        self.assertIn("Card 10", page.locator(".spread button.pocket").first.get_attribute("title"))

    def test_two_pages_at_a_time(self):
        page = self.open(per=4)
        page.evaluate("() => { const l = window.cvn.store.db.lists[0]; window.cvn.store.put('lists', Object.assign({}, l, {view: 'flip'})); }")
        page.wait_for_selector(".spread")
        self.assertEqual(self.sides(page), ["cover", "4+0"])
        # a swipe to the left turns the page, even one that starts and ends on the same card (without opening it)
        box = page.locator(".spread .fpage button.pocket").first.bounding_box()
        y = box["y"] + box["height"] / 2
        page.mouse.move(box["x"] + box["width"] * 0.85, y)
        page.mouse.down()
        page.mouse.move(box["x"] + box["width"] * 0.15, y + 5, steps=6)
        page.mouse.up()
        page.wait_for_function("document.querySelector('.flip-at').textContent === 'Pages 2 and 3'")
        self.assertEqual(self.sides(page), ["4+0", "3+1"])                              # (11 cards: 4, 4 and 3)
        self.assertEqual(page.locator(".zoom").count(), 0)                              # (a swipe isn't a tap on a card)
        self.assertEqual(page.evaluate("getComputedStyle(document.querySelector('.fpage .pockets')).gridTemplateColumns.split(' ').length"), 2)

    def test_a_page_turns_over_the_spine(self):
        page = self.open(motion="no-preference")
        page.evaluate("() => { const l = window.cvn.store.db.lists[0]; window.cvn.store.put('lists', Object.assign({}, l, {view: 'flip'})); }")
        page.wait_for_selector(".spread")
        page.click("[aria-label='Turn the page']")
        page.wait_for_selector(".leaf.fwd.go")
        # (turning: page 1 on the front of the leaf, page 2 on its back; underneath, the back cover)
        self.assertEqual(page.evaluate("[...document.querySelectorAll('.leaf .face')].map(f => f.querySelector('.fpage-n') ? f.querySelector('.fpage-n').textContent : 'cover')"), ["1", "2"])
        page.wait_for_selector(".leaf", state="detached")
        self.assertEqual(self.at(page), "Page 2 and the back cover")
        page.click("[aria-label='Turn back a page']")
        page.wait_for_selector(".leaf.back.go")
        page.wait_for_selector(".leaf", state="detached")
        self.assertEqual(self.at(page), "Inside cover and page 1")

    def test_arranging_shows_the_pages_down_the_screen(self):
        page = self.open()
        page.evaluate("() => { const l = window.cvn.store.db.lists[0]; window.cvn.store.put('lists', Object.assign({}, l, {view: 'flip'})); }")
        page.wait_for_selector(".spread")
        page.click("[aria-label='Binder layout']")
        page.locator(".sheet .btn-ink", has_text="Arrange the pockets").click()
        page.wait_for_selector(".binder.arranging")
        self.assertEqual(page.locator(".spread").count(), 0)
        page.locator(".arrange-bar .arrange-done").click()
        page.wait_for_selector(".spread")

    def test_the_spreads(self):
        page = self.open()
        got = page.evaluate("""async () => {
            const m = await import(new URL('js/screens/binder.js', location.href));
            return [0, 1, 2, 3, 16].map(n => m.spreadsOf(n).map(m.spreadName));
        }""")
        self.assertEqual(got[0], ["An empty binder"])
        self.assertEqual(got[1], ["Inside cover and page 1"])
        self.assertEqual(got[2], ["Inside cover and page 1", "Page 2 and the back cover"])
        self.assertEqual(got[3], ["Inside cover and page 1", "Pages 2 and 3"])
        self.assertEqual(len(got[4]), 9)
        self.assertEqual(got[4][-1], "Page 16 and the back cover")

    def flip_view(self, page):
        page.evaluate("() => { const l = window.cvn.store.db.lists[0]; window.cvn.store.put('lists', Object.assign({}, l, {view: 'flip'})); }")
        page.wait_for_selector(".spread")

    def test_colours_and_sleeves(self):
        page = self.open()
        self.flip_view(page)
        page.evaluate("() => { window.cvn.store.put('items', {id: 'h', pid: 101, ed: '1st Edition', cond: 'NM', qty: 1, place: '', stock: false, added: '2026-12-01'}); }")
        style = lambda sel, prop, pseudo="null": page.evaluate("([s, p, ps]) => getComputedStyle(document.querySelector(s), ps === 'null' ? null : ps)[p]", [sel, prop, pseudo])
        # as it comes: a black binder, the app's own page colour, no sleeves
        self.assertIn("rgb(23, 25, 30)", style(".cover-in", "backgroundImage") + style(".cover-in", "backgroundColor"))
        self.assertEqual(style(".fpage .pocket:not(.missing) .sleeve", "content", "::before"), "none")
        page.click("[aria-label='Binder layout']")
        page.locator(".swatches[aria-label='Binder'] .swatch[aria-label='Blue']").click()
        page.locator(".swatches[aria-label='Pages'] .swatch[aria-label='Black']").click()
        page.locator(".swatches[aria-label='Sleeves'] .swatch[aria-label='Red']").click()
        self.assertIn("Sleeves: Red", page.inner_text(".sheet"))
        page.locator(".sheet [aria-label='Close']").click()
        self.assertEqual(page.evaluate("window.cvn.store.db.lists[0].look"), {"binder": "blue", "page": "black", "sleeve": "red"})
        self.assertEqual(style(".spread", "outlineColor"), "rgb(31, 78, 140)")
        self.assertEqual(style(".fpage", "backgroundColor"), "rgb(20, 21, 24)")
        # the card you have, in a red sleeve: the sleeve's colour round the card, a little smaller inside it, never over the
        # card's own edge; the ones still to get are empty pockets, with no sleeve
        self.assertEqual(style(".fpage .pocket:not(.missing) .sleeve", "backgroundColor"), "rgb(179, 32, 42)")
        self.assertNotIn("rgb(179, 32, 42)", style(".fpage .pocket:not(.missing) .sleeve", "boxShadow", "::before"))
        inside = page.evaluate("""(() => { const s = document.querySelector('.fpage .pocket:not(.missing) .sleeve'), c = s.querySelector('img, .stand-in');
            const a = s.getBoundingClientRect(), b = c.getBoundingClientRect();
            return [b.left - a.left, a.right - b.right, b.top - a.top, a.bottom - b.bottom, b.width / b.height]; })()""")
        left, right, top, bottom, shape = inside
        self.assertGreater(left, 1)
        self.assertAlmostEqual(left, right, delta=0.5)
        self.assertGreater(top, bottom + 1)                   # (more room at the sleeve's open top)
        self.assertGreater(bottom, 1)
        self.assertAlmostEqual(shape, 59 / 86, delta=0.01)   # (the card's own shape: none of it cut off)
        self.assertNotEqual(style(".fpage .pocket.missing .sleeve", "backgroundColor"), "rgb(179, 32, 42)")
        self.assertEqual(style(".fpage .pocket.missing .sleeve", "content", "::before"), "none")
        # back to no sleeves
        page.click("[aria-label='Binder layout']")
        page.locator(".swatches[aria-label='Sleeves'] .swatch[aria-label='No sleeves']").click()
        page.locator(".sheet [aria-label='Close']").click()
        self.assertEqual(style(".fpage .pocket:not(.missing) .sleeve", "content", "::before"), "none")
        # (colours are for flipping: not offered for pages down the screen)
        page.click("[aria-label='Binder layout']")
        page.locator(".sheet .chip", has_text="Down the screen").click()
        self.assertEqual(page.locator(".sheet .swatches").count(), 0)

    def test_a_card_up_close(self):
        page = self.open()
        self.flip_view(page)
        page.locator(".spread button.pocket").nth(1).click()
        page.wait_for_selector(".zoom")
        self.assertIn("Card 2", page.inner_text(".zoom-text"))
        self.assertIn("CORI-EN002 Common, still to get", page.inner_text(".zoom-text"))
        self.assertEqual(page.locator(".zoom-details").get_attribute("href"), "#/card/101")
        # the next pocket and back: arrows, keys, a swipe (the binder's page stays put)
        page.click("[aria-label='Next pocket']")
        page.wait_for_function("document.querySelector('.zoom-text').textContent.includes('Card 3')")
        page.keyboard.press("ArrowRight")
        page.wait_for_function("document.querySelector('.zoom-text').textContent.includes('Card 4')")
        self.assertEqual(self.at(page), "Inside cover and page 1")
        page.keyboard.press("ArrowLeft")
        page.wait_for_function("document.querySelector('.zoom-text').textContent.includes('Card 3')")
        box = page.locator(".zoom-stage").bounding_box()
        y = box["y"] + box["height"] / 2
        page.mouse.move(box["x"] + box["width"] * 0.8, y)
        page.mouse.down()
        page.mouse.move(box["x"] + box["width"] * 0.2, y, steps=6)
        page.mouse.up()
        page.wait_for_function("document.querySelector('.zoom-text').textContent.includes('Card 4')")
        # a tap on the picture zooms in on that spot; dragging looks around; another tap zooms out
        page.mouse.click(box["x"] + box["width"] * 0.25, box["y"] + box["height"] * 0.25)
        page.wait_for_selector(".zoom-pic.zoomed")
        origin = lambda: page.evaluate("document.querySelector('.zoom-pic').style.transformOrigin")
        self.assertEqual(origin(), "25% 25%")
        page.mouse.move(box["x"] + box["width"] * 0.5, y)
        page.mouse.down()
        page.mouse.move(box["x"] + box["width"] * 0.38, y, steps=5)
        page.mouse.up()
        self.assertTrue(float(origin().split("%")[0]) > 25, origin())                # (dragged left: looking further right)
        self.assertEqual(page.locator(".zoom-pic.zoomed").count(), 1)                   # (a drag isn't a tap: still zoomed in)
        self.assertIn("Card 4", page.inner_text(".zoom-text"))                         # (dragging zoomed in isn't a swipe)
        page.mouse.click(box["x"] + box["width"] * 0.5, y)
        page.wait_for_selector(".zoom-pic.zoomed", state="detached")
        # zoomed in on one card, the next starts whole
        page.mouse.click(box["x"] + box["width"] * 0.5, y)
        page.wait_for_selector(".zoom-pic.zoomed")
        page.keyboard.press("ArrowRight")
        page.wait_for_function("document.querySelector('.zoom-text').textContent.includes('Card 5')")
        self.assertEqual(page.locator(".zoom-pic.zoomed").count(), 0)
        # the last card on the page, then on to the next page's cards
        page.keyboard.press("Escape")
        page.wait_for_selector(".zoom", state="detached")
        page.click("[aria-label='Turn the page']")
        page.wait_for_function("document.querySelector('.flip-at').textContent.startsWith('Page 2')")
        page.locator(".spread button.pocket").first.click()
        self.assertIn("Card 10", page.inner_text(".zoom-text"))
        page.click("[aria-label='Previous pocket']")
        page.wait_for_function("document.querySelector('.zoom-text').textContent.includes('Card 9')")


if __name__ == "__main__":
    unittest.main()
