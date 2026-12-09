"""Spare copies: the copies in your collection beyond what you keep (one of each, or two, or three; one more for each
master set or checklist a card is in, and each extra copy in a binder layout; or however many you say for a card),
the best kept (graded always, then near mint, 1st Edition, one with a place, the oldest), moved into the shop's stock
one card at a time or all at once (put with a stock copy just like it), undone; how many you keep is synced.
Run: python -m unittest discover -s next/tests
"""
import unittest

from test_next import site, sync_playwright
from test_openings import GROUPS, PRODUCTS

ITEMS = [
    "{id: 'a', pid: 300, ed: '1st Edition', cond: 'NM', qty: 1, paid: null, place: 'BLMM binder', stock: false, added: '2026-11-01T00:00:00Z'}",
    "{id: 'b', pid: 300, ed: '1st Edition', cond: 'NM', qty: 2, paid: null, place: '', stock: false, added: '2026-12-04T00:00:00Z'}",
    "{id: 'c', pid: 301, ed: '1st Edition', cond: 'LP', qty: 1, paid: 4, place: 'Box', stock: false, added: '2026-11-01T00:00:00Z'}",
    "{id: 'd', pid: 301, ed: '1st Edition', cond: 'NM', qty: 1, paid: null, place: '', stock: false, added: '2026-12-04T00:00:00Z'}",
    "{id: 'e', pid: 320, ed: '1st Edition', cond: 'NM', qty: 1, paid: null, place: '', stock: false, added: '2026-12-05T00:00:00Z', grade: {co: 'PSA', g: '10', cert: '1'}}",
    "{id: 'f', pid: 320, ed: '1st Edition', cond: 'NM', qty: 1, paid: null, place: '', stock: false, added: '2026-12-04T00:00:00Z'}",
    "{id: 'g', pid: 304, ed: '1st Edition', cond: 'NM', qty: 1, paid: null, place: '', stock: false, added: '2026-12-04T00:00:00Z'}",
    "{id: 'h', pid: 400, ed: '1st Edition', cond: 'NM', qty: 1, paid: null, place: '', stock: true, added: '2026-12-04T00:00:00Z'}",
]
LISTS = [
    "{id: 'blmm', kind: 'set', setId: 1, code: 'BLMM', name: 'BLMM master set', tokens: false, extra: [], skip: [], added: '2026-12-01'}",
    "{id: 'maids', kind: 'custom', name: 'Dragonmaids', pids: [300], added: '2026-12-02'}",
]


def load(browser, url, items=ITEMS, lists=LISTS, init=None):
    ctx = browser.new_context(viewport={"width": 390, "height": 844})
    if init:
        init(ctx)
    ctx.route("https://tcgplayer-cdn.tcgplayer.com/**", lambda r: r.fulfill(status=404, body=""))
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(url)
    page.wait_for_function("window.cvn && window.cvn.data.info.ready && window.cvn.store.db.loaded", timeout=15000)
    for it in items:
        page.evaluate("() => window.cvn.store.put('items', %s)" % it)
    for l in lists:
        page.evaluate("() => window.cvn.store.put('lists', %s)" % l)
    return ctx, page, errors


@unittest.skipIf(sync_playwright is None, "Playwright isn't installed")
class Spares(unittest.TestCase):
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

    def open(self, **kw):
        ctx, page, errors = load(self.browser, self.url, **kw)
        self.addCleanup(ctx.close)
        self.addCleanup(lambda: self.assertEqual(errors, []))
        return page

    def items(self, page, pid):
        return page.evaluate("pid => window.cvn.store.db.items.filter(x => x.pid === pid).map(x => [x.id.length > 2 ? 'new' : x.id, x.qty, !!x.stock]).sort()", pid)

    def spares_page(self, page):
        page.evaluate("location.hash = '#/spares'")
        page.wait_for_selector(".spare-row")

    def row(self, page, name):
        return page.locator(".spare-row").filter(has_text=name)

    def test_what_you_keep_and_what_is_spare(self):
        page = self.open()
        page.evaluate("location.hash = '#/shop'")
        link = page.locator(".spares-link")
        link.wait_for()
        # 1 Sheou (in 2 lists: keep 2 of 3), the LP Babel (the near mint one kept), the raw Lode (the graded one kept)
        self.assertIn("3", link.locator(".code").inner_text())
        self.assertIn("$64.30", link.inner_text())                                       # ($2.50 + $8 × 0.85 + $55)
        link.locator("a").click()
        page.wait_for_selector(".spare-row")
        self.assertEqual([t.split("\n")[0] for t in page.locator(".spare-row .row-title").all_inner_texts()],
                         ["Primite Lordly Lode", "Orcustrated Babel", "Dragonmaid Sheou"])   # (dearest first)
        self.assertIn("You have 3, keeping 2 for BLMM master set, Dragonmaids", self.row(page, "Sheou").inner_text())
        self.assertNotIn("King of the Feral Imps", page.inner_text("#main"))             # (one, kept: nothing spare)
        # one card: its spare goes into the shop's stock, undone
        self.row(page, "Babel").locator("button", has_text="Move 1").click()
        page.wait_for_function("window.cvn.store.db.items.find(x => x.id === 'c').stock")
        self.assertEqual(self.items(page, 301), [["c", 1, True], ["d", 1, False]])      # (the LP one went; the near mint one stays)
        self.assertIn("No spares", self.row(page, "Babel").inner_text())                  # (still shown here, done)
        page.locator(".toast button", has_text="Undo").click()
        page.wait_for_function("!window.cvn.store.db.items.find(x => x.id === 'c').stock")
        # all at once: the newest copies without a place go; the graded one never
        page.locator("button", has_text="Move all 3 to shop stock").click()
        page.wait_for_function("window.cvn.store.db.items.filter(x => x.stock).length === 4")
        self.assertEqual(self.items(page, 300), [["a", 1, False], ["b", 1, False], ["new", 1, True]])
        self.assertEqual(self.items(page, 320), [["e", 1, False], ["f", 1, True]])
        self.assertIn("No spare copies right now", page.inner_text(".worth"))
        # in the shop's stock now
        page.evaluate("location.hash = '#/shop'")
        page.wait_for_selector("text=Stock, 4 cards")
        self.assertEqual(page.locator(".spares-link").count(), 0)

    def test_keeping_more_or_fewer(self):
        page = self.open()
        self.spares_page(page)
        # two of every card: Babel and the Lode keep both; Sheou (2 lists) keeps 2 either way
        page.locator(".chip", has_text="2").click()
        page.wait_for_function("document.querySelectorAll('.spare-row .btn').length === 1")
        self.assertIn("Move 1", self.row(page, "Sheou").inner_text())
        page.locator(".chip", has_text="1").first.click()
        page.wait_for_function("document.querySelectorAll('.spare-row .btn').length === 3")
        # one card: however many you say
        self.row(page, "Sheou").locator("button[aria-label^='Keep one more']").click()
        page.wait_for_function("document.querySelectorAll('.spare-row .btn').length === 2")
        self.assertIn("keeping 3 (your choice)", self.row(page, "Sheou").inner_text())
        self.assertEqual(page.evaluate("window.cvn.store.db.settings.keep.cards"), {"300": 3})
        self.row(page, "Sheou").locator("button[aria-label^='Keep one fewer']").click()   # (back to what it'd be anyway: not your choice any more)
        page.wait_for_function("document.querySelectorAll('.spare-row .btn').length === 3")
        self.assertEqual(page.evaluate("window.cvn.store.db.settings.keep.cards"), {})
        # (shared between devices: sent with the fees, with when it changed)
        shared = page.evaluate("window.cvn.store.sharedSettings()")
        self.assertEqual(shared["keep"]["base"], 1)
        self.assertGreater(shared["keepMod"], 0)
        self.assertIn("feesMod", shared)

    def test_put_with_a_stock_copy_and_binder_copies_kept(self):
        stock = "{id: 's', pid: 300, ed: '1st Edition', cond: 'NM', qty: 1, paid: null, place: '', stock: true, added: '2026-10-01T00:00:00Z'}"
        page = self.open(items=ITEMS + [stock])
        self.spares_page(page)
        self.row(page, "Sheou").locator("button", has_text="Move 1").click()
        page.wait_for_function("window.cvn.store.db.items.find(x => x.id === 's').qty === 2")
        self.assertEqual(self.items(page, 300), [["a", 1, False], ["b", 1, False], ["s", 2, True]])
        # an extra copy of it in a binder layout: one more kept
        page.evaluate("() => window.cvn.store.put('lists', Object.assign({}, window.cvn.store.db.lists.find(l => l.id === 'blmm'), {layout: ['copy:301:x', 300, 301]}))")
        page.wait_for_function("[...document.querySelectorAll('.spare-row')].some(r => r.textContent.includes('Babel') && r.textContent.includes('You have 2, keeping 2'))")
        self.assertIn("No spares", self.row(page, "Babel").inner_text())

    def test_how_many_you_keep_goes_across(self):
        from test_sync import FakeDrive, SIGNED_IN
        drive, pages = FakeDrive(), []
        for _ in range(2):
            ctx, page, errors = load(self.browser, self.url, items=[], lists=[], init=lambda c: (c.add_init_script(SIGNED_IN), c.route("https://www.googleapis.com/**", drive.handle)))
            self.addCleanup(ctx.close)
            pages.append(page)
        duo, pc = pages
        duo.evaluate("() => window.cvn.store.setSetting('keep', {base: 3, cards: {'300': 1}})")
        duo.evaluate("() => window.cvn.sync.syncNow()")
        self.assertEqual(drive.data()["settings"]["keep"], {"base": 3, "cards": {"300": 1}})
        pc.evaluate("() => window.cvn.sync.syncNow()")
        self.assertEqual(pc.evaluate("window.cvn.store.db.settings.keep"), {"base": 3, "cards": {"300": 1}})


if __name__ == "__main__":
    unittest.main()
