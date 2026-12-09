"""Your cards in order: value, set, name, newest added, quantity, location or rarity (the rarest first); by set,
quantity and rarity under headings that fold away (and stay folded), the rest in one list; turned round by tapping the
order again, and remembered. Where a copy is kept: a drop-down of the places you've
written, with a new one written in when it's needed.
Run: python -m unittest discover -s next/tests
"""
import unittest

from test_next import site, sync_playwright, PRODUCTS, GROUPS, price

# (Chaos Origins came out 2025-01-01, Some Other Set 2024-01-01)
ITEMS = [
    {"id": "a", "pid": 11, "ed": "1st Edition", "cond": "NM", "qty": 1, "place": "Binder B", "stock": False, "added": "2026-11-01"},   # $60
    {"id": "b", "pid": 13, "ed": "1st Edition", "cond": "NM", "qty": 4, "place": "binder a", "stock": False, "added": "2026-11-05"},   # $0.50
    {"id": "c", "pid": 21, "ed": "1st Edition", "cond": "NM", "qty": 2, "place": "", "stock": False, "added": "2026-11-03"},           # $2
    {"id": "d", "pid": 14, "ed": "1st Edition", "cond": "NM", "qty": 1, "place": "Binder B", "stock": False, "added": "2026-11-02"},   # $30
    {"id": "e", "pid": 15, "ed": "1st Edition", "cond": "NM", "qty": 3, "place": "Binder B ", "stock": False, "added": "2026-11-04"},  # $0.40
    {"id": "s", "pid": 12, "ed": "Unlimited", "cond": "NM", "qty": 9, "place": "Shop box", "stock": True, "added": "2026-11-06"},     # (the shop's)
]


@unittest.skipIf(sync_playwright is None, "Playwright isn't installed")
class CardsSort(unittest.TestCase):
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

    def open(self, items=ITEMS):
        ctx = self.browser.new_context(viewport={"width": 673, "height": 957})
        self.addCleanup(ctx.close)
        ctx.route("https://tcgplayer-cdn.tcgplayer.com/**", lambda r: r.fulfill(status=404, body=""))
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        self.addCleanup(lambda: self.assertEqual(errors, []))
        page.goto(self.url)
        page.wait_for_function("window.cvn && window.cvn.data.info.ready && window.cvn.store.db.loaded", timeout=15000)
        page.evaluate("items => window.cvn.store.put('items', items)", items)
        page.evaluate("location.hash = '#/'")
        page.wait_for_function("document.querySelectorAll('.cards .tile .tile-name').length && ![...document.querySelectorAll('.tile-name')].some(t => t.innerText === '…')")
        return page

    def settled(self, page):
        page.wait_for_function("document.querySelectorAll('.cards .tile').length && [...document.querySelectorAll('.cards .tile')].every(t => t.href)")

    def order(self, page):
        """The copies shown, in order (their ids)."""
        self.settled(page)
        return page.evaluate("[...document.querySelectorAll('.cards .tile')].map(t => new URL(t.href).hash.split('copy=')[1])")

    def headings(self, page):
        self.settled(page)
        return page.evaluate("[...document.querySelectorAll('.card-group')].map(g => [g.querySelector('h2') ? g.querySelector('h2').innerText : '', g.querySelector('.group-h .hint') ? g.querySelector('.group-h .hint').innerText : '', [...g.querySelectorAll('.tile')].map(t => new URL(t.href).hash.split('copy=')[1])])")

    def sort(self, page, label):
        page.locator(".sort-chip", has_text=label).click()
        page.wait_for_timeout(50)

    def test_each_order_and_turned_round(self):
        page = self.open()
        # value first (and not the shop's stock)
        self.assertEqual(self.order(page), ["a", "d", "c", "b", "e"])
        self.assertEqual(page.inner_text("p.hint[aria-live]"), "Highest value first")
        self.sort(page, "Value")
        self.assertEqual(self.order(page), ["e", "b", "c", "d", "a"])
        self.assertEqual(page.inner_text("p.hint[aria-live]"), "Lowest value first")
        # name (the same name: the dearer first); newest added; quantity (the same: the dearer first)
        self.sort(page, "Name")
        self.assertEqual(self.order(page), ["d", "b", "e", "a", "c"])
        self.sort(page, "Name")
        self.assertEqual(self.order(page), ["c", "a", "e", "b", "d"])
        self.sort(page, "Newest added")
        self.assertEqual(self.order(page), ["b", "e", "c", "d", "a"])
        self.sort(page, "Quantity")
        self.assertEqual(self.order(page), ["b", "e", "c", "a", "d"])
        self.assertEqual(page.inner_text("p.hint[aria-live]"), "Most copies first")
        self.assertEqual(page.locator(".sort-chip[aria-pressed=true] svg").count(), 1)

    def test_by_set_under_headings_and_by_place_in_one_list(self):
        page = self.open()
        self.sort(page, "Set")
        got = self.headings(page)
        self.assertEqual([(g[0], g[1]) for g in got], [("Chaos Origins", "9 cards · $93.20"), ("Some Other Set", "2 cards · $4.00")])
        self.assertEqual(set(got[0][2]), {"a", "b", "d", "e"})
        self.assertEqual(got[0][2][-2:], ["e", "a"])   # (CORI-EN002, then CORI-EN027)
        self.sort(page, "Set")
        self.assertEqual([g[0] for g in self.headings(page)], ["Some Other Set", "Chaos Origins"])
        # places A to Z whatever the capitals ("Binder B " is Binder B), no place last; in a place, the set's order; no headings
        self.sort(page, "Location")
        self.assertEqual(self.order(page), ["b", "d", "e", "a", "c"])
        self.assertEqual(page.locator(".group-toggle").count(), 0)
        self.sort(page, "Location")
        self.assertEqual(self.order(page), ["d", "e", "a", "b", "c"])
        self.assertEqual(page.inner_text("p.hint[aria-live]"), "Places Z to A")
        # remembered
        page.reload()
        page.wait_for_selector(".card-group .tile")
        self.assertEqual(self.order(page), ["d", "e", "a", "b", "c"])
        # found by a word
        page.click("[aria-label='Find in your cards']")
        page.fill("input[aria-label='Find in your cards']", "chaos")
        page.wait_for_function("document.querySelectorAll('.cards .tile').length === 3")
        self.assertEqual(self.order(page), ["d", "a", "b"])

    def test_rarity_and_quantity_under_headings(self):
        page = self.open()
        # value: one list, no headings
        self.settled(page)
        self.assertEqual(page.locator(".group-toggle").count(), 0)
        self.assertEqual(page.locator(".order-line button").count(), 0)                     # (nothing to fold)
        # rarity: the rarest first (a Quarter Century Secret Rare before a Secret Rare), the dearest first in each
        self.sort(page, "Rarity")
        self.assertEqual(page.inner_text("p.hint[aria-live]"), "Rarest first")
        got = self.headings(page)
        self.assertEqual([(g[0], g[1], g[2]) for g in got], [("Quarter Century Secret Rare", "1 card · $30.00", ["d"]), ("Secret Rare", "1 card · $60.00", ["a"]),
                                                               ("Common", "9 cards · $7.20", ["c", "b", "e"])])
        self.sort(page, "Rarity")
        self.assertEqual([g[0] for g in self.headings(page)], ["Common", "Secret Rare", "Quarter Century Secret Rare"])
        self.assertEqual(page.inner_text("p.hint[aria-live]"), "Most common first")
        # name and newest added: one list each; quantity by how many, turned round too
        for label in ("Name", "Newest added"):
            self.sort(page, label)
            self.settled(page)
            self.assertEqual(page.locator(".group-toggle").count(), 0)
        self.sort(page, "Quantity")
        self.assertEqual([(g[0], g[2]) for g in self.headings(page)], [("4 or more copies", ["b"]), ("3 copies", ["e"]), ("2 copies", ["c"]), ("1 copy", ["a", "d"])])
        self.assertEqual(page.locator(".group-toggle").count(), 4)
        self.sort(page, "Quantity")
        self.assertEqual([(g[0], g[2]) for g in self.headings(page)], [("1 copy", ["d", "a"]), ("2 copies", ["c"]), ("3 copies", ["e"]), ("4 or more copies", ["b"])])

    def test_headings_fold_away(self):
        page = self.open()
        self.sort(page, "Rarity")
        self.settled(page)
        page.locator(".group-toggle", has_text="Common").click()
        page.wait_for_function("document.querySelector('.group-toggle[aria-expanded=false]')")
        got = page.evaluate("[...document.querySelectorAll('.card-group')].map(g => [g.querySelector('h2').innerText, g.querySelectorAll('.tile').length])")
        self.assertEqual(got, [["Quarter Century Secret Rare", 1], ["Secret Rare", 1], ["Common", 0]])   # (its heading stays, with its count)
        self.assertIn("9 cards", page.inner_text(".group-toggle[aria-expanded=false]"))
        # stays folded (this order's heading only), after another order and back, and opened again
        page.reload()
        page.wait_for_selector(".group-toggle[aria-expanded=false]")
        self.sort(page, "Value")
        self.settled(page)
        self.assertEqual(page.locator(".group-toggle[aria-expanded=false]").count(), 0)
        self.sort(page, "Rarity")
        page.wait_for_selector(".group-toggle[aria-expanded=false]")
        page.locator(".group-toggle", has_text="Common").click()
        page.wait_for_function("!document.querySelector('.group-toggle[aria-expanded=false]')")
        # all at once, and back
        page.locator(".order-line button", has_text="Fold all").click()
        page.wait_for_function("document.querySelectorAll('.group-toggle[aria-expanded=false]').length === 3 && !document.querySelector('.card-group .tile')")
        page.locator(".order-line button", has_text="Open all").click()
        page.wait_for_function("document.querySelectorAll('.card-group .tile').length === 5")

    def test_the_orders_rules(self):
        page = self.open()
        got = page.evaluate("""async () => {
          const {arrange} = await import('./js/screens/cards.js');
          const o = (id, place, qty, value, set, num) => ({item: {id, place, qty, added: ''}, value, total: value * qty,
            p: {name: 'Card ' + id, setName: set, setDate: set === 'Old' ? '2020-01-01' : '2025-01-01', number: num}});
          const list = [o('x', '', 1, 5, 'New', 'NEW-EN001'), o('y', 'Zed tin', 1, 1, 'New', 'NEW-EN002'), o('z', 'Binder', 1, 9, 'Old', 'OLD-EN001'),
                        o('w', 'Zed tin', 1, 7, 'Old', 'OLD-EN002'), {item: {id: 'v', place: 'Binder', qty: 1}, value: null, total: 0}];
          const ids = r => r.items ? r.items.map(x => x.item.id) : r.groups.map(g => [g.name, g.items.map(x => x.item.id)]);
          const {rarityRank} = await import('./js/data.js');
          const ranks = ['Common', 'Rare', 'Super Rare', 'Ultra Rare', 'Secret Rare', 'Quarter Century Secret Rare', 'Starlight Rare', '10000 Secret Rare', 'Ultimate Rare',
            'Some New Secret Rare', 'Some New Shiny Rare', ''].sort((a, b) => rarityRank(a) - rarityRank(b));
          return {qty: ids(arrange(list.slice(0, 4), 'qty', false)), place: ids(arrange(list, 'place', false)), placeRev: ids(arrange(list, 'place', true)),
                  set: ids(arrange(list, 'set', false)), ranks, keys: arrange(list.slice(0, 4), 'qty', false).groups.map(g => g.key)};
        }""")
        self.assertEqual(got["qty"], [["1 copy", ["z", "w", "x", "y"]]])                        # (the same count: the dearer first)
        self.assertEqual(got["keys"], ["qty|1 copy"])                                               # (a heading folded in one order, not in another)
        # by place, one list: no place last, either way round; in a place, the newest set first; a copy whose printing
        # hasn't arrived yet waits at the end
        self.assertEqual(got["place"], [["", ["z", "y", "w", "x", "v"]]])
        self.assertEqual(got["placeRev"], [["", ["y", "w", "z", "x", "v"]]])
        self.assertEqual(got["set"], [["New", ["x", "y"]], ["Old", ["z", "w"]], ["", ["v"]]])
        # the rarest first; one it doesn't know with the ones it's like (a Secret by the Secrets), else just above Rare; none last
        self.assertEqual(got["ranks"], ["10000 Secret Rare", "Starlight Rare", "Quarter Century Secret Rare", "Ultimate Rare", "Secret Rare", "Some New Secret Rare",
                                        "Ultra Rare", "Super Rare", "Some New Shiny Rare", "Rare", "Common", ""])

    def add_sheet(self, page, text="CORI-EN002"):
        page.evaluate("location.hash = '#/add'")
        page.fill("input[type=search]", text)
        page.locator(".cards .tile").first.click()
        page.wait_for_selector(".sheet select[data-place]")
        return page.locator(".sheet select[data-place]")

    def test_the_place_drop_down(self):
        page = self.open()
        pick = self.add_sheet(page)
        # every place written (the shop's too), A to Z, once each
        self.assertEqual(pick.locator("option").all_inner_texts(), ["No place", "binder a", "Binder B", "Shop box", "+ Add a new place…"])
        pick.select_option(label="Binder B")
        page.locator(".sheet .btn-ink").click()
        page.wait_for_selector(".sheet", state="detached")
        self.assertEqual(page.evaluate("window.cvn.store.db.items.filter(x => x.pid === 15).map(x => x.place).sort()"), ["Binder B", "Binder B "])
        # a new place: written in, then picked; there next time, and picked to start with
        pick = self.add_sheet(page)
        self.assertEqual(pick.input_value(), "Binder B")
        pick.select_option(label="+ Add a new place…")
        box = page.locator(".sheet .place-new input")
        box.fill("Tin 1")
        page.keyboard.press("Escape")                      # (Escape: no new place, and the sheet stays)
        page.wait_for_selector(".sheet select[data-place]")
        self.assertEqual(page.locator(".sheet").count(), 1)
        self.assertEqual(pick.input_value(), "Binder B")
        pick.select_option(label="+ Add a new place…")
        page.fill(".sheet .place-new input", "  Tin   1 ")
        page.locator(".sheet .place-new button", has_text="Done").click()
        page.wait_for_selector(".sheet select[data-place]")
        self.assertEqual(pick.input_value(), "Tin 1")
        page.locator(".sheet .btn-ink").click()
        page.wait_for_selector(".sheet", state="detached")
        pick = self.add_sheet(page, "CORI-EN001")
        self.assertIn("Tin 1", pick.locator("option").all_inner_texts())
        self.assertEqual(pick.input_value(), "Tin 1")
        # written in and the card added straight away: the new place kept
        pick.select_option(label="+ Add a new place…")
        page.fill(".sheet .place-new input", "Deck box")
        page.locator(".sheet .btn-ink", has_text="Add to collection").click()
        page.wait_for_selector(".sheet", state="detached")
        self.assertEqual(page.evaluate("window.cvn.store.db.items.filter(x => x.place === 'Deck box').length"), 1)
        pick = self.add_sheet(page, "CORI-EN001")
        self.assertEqual(pick.input_value(), "Deck box")
        # written the same as one you have, in other capitals: that one
        pick.select_option(label="+ Add a new place…")
        page.fill(".sheet .place-new input", "binder B")
        page.keyboard.press("Enter")
        page.wait_for_selector(".sheet select[data-place]")
        self.assertEqual(pick.input_value(), "Binder B")
        self.assertEqual(pick.locator("option").all_inner_texts().count("Binder B"), 1)

    def test_moving_a_copy_to_another_place(self):
        page = self.open()
        page.evaluate("location.hash = '#/card/13?copy=b'")
        page.locator(".copy, .row", has_text="binder a").first.click()
        pick = page.locator(".sheet select[data-place]")
        self.assertEqual(pick.input_value(), "binder a")
        pick.select_option(label="Binder B")
        page.locator(".sheet .btn-ink", has_text="Save").click()
        page.wait_for_selector(".sheet", state="detached")
        self.assertEqual(page.evaluate("window.cvn.store.db.items.find(x => x.id === 'b').place"), "Binder B")


@unittest.skipIf(sync_playwright is None, "Playwright isn't installed")
class BigCollectionUnderHeadings(unittest.TestCase):
    """A big collection by set: several long lists, one under each heading, only the rows on screen drawn. The page
    keeps still wherever it's scrolled to, stays the same height, and shows cards wherever you look."""
    def test_steady_wherever_its_scrolled(self):
        groups = [[1, "Chaos Origins", "CORI", "2025-01-01"], [2, "Some Other Set", "SOME", "2024-01-01"], [3, "Newest Set", "NEWS", "2026-06-01"]]
        many, pid = [], 1000
        for set_i, code, n, unpriced in ((2, "NEWS", 130, 6), (0, "CORI", 40, 0), (1, "SOME", 220, 0)):
            for i in range(n):
                # (some with no price yet: a whole row of them, even)
                pr = [] if (unpriced and i % unpriced == 0) or (code == "NEWS" and 60 <= i < 72) else price(1 + i / 100)
                many.append([pid, set_i, "Card %s %d" % (code, i), "%s-EN%03d" % (code, i), 0, pr])
                pid += 1
        url, stop = site(PRODUCTS + many, groups)
        self.addCleanup(stop)
        items = [{"id": "i%d" % p[0], "pid": p[0], "ed": "1st Edition", "cond": "NM", "qty": 1, "place": "", "stock": False, "added": "2026-11-01"} for p in many]
        with sync_playwright() as pw:
            b = pw.chromium.launch()
            for w, h in ((673, 957), (390, 844)):
                page = b.new_page(viewport={"width": w, "height": h})
                page.route("https://tcgplayer-cdn.tcgplayer.com/**", lambda r: r.fulfill(status=404, body=""))
                page.goto(url)
                page.wait_for_function("window.cvn && window.cvn.data.info.ready && window.cvn.store.db.loaded", timeout=15000)
                page.evaluate("items => { window.cvn.store.put('items', items); window.cvn.store.setSetting('cardsSort', 'set'); }", items)
                page.wait_for_function("document.querySelectorAll('.card-group').length === 3 && [...document.querySelectorAll('.cards .tile')].every(t => t.href)")
                page.wait_for_timeout(400)
                tall = page.evaluate("document.documentElement.scrollHeight")
                for spot in range(1, 16):
                    page.evaluate("y => window.scrollTo(0, y)", int(tall * spot / 16))
                    page.wait_for_timeout(120)
                    seen = page.evaluate("""() => new Promise(done => { const out = []; const f = () => { out.push([Math.round(scrollY), document.documentElement.scrollHeight]);
                      if (out.length < 24) requestAnimationFrame(f); else done(out); }; requestAnimationFrame(f); })""")
                    self.assertEqual(len({x[0] for x in seen}), 1, "the page moved by itself at %d/16 (%dpx wide)" % (spot, w))
                    self.assertLessEqual(abs(seen[0][1] - tall), 2, "the page changed height at %d/16 (%dpx wide)" % (spot, w))
                    on_screen = page.evaluate("[...document.querySelectorAll('.cards .tile')].filter(t => { const r = t.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; }).length")
                    headed = page.evaluate("[...document.querySelectorAll('.group-h')].some(g => { const r = g.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; })")
                    self.assertTrue(on_screen or headed, "nothing on screen at %d/16 (%dpx wide)" % (spot, w))
                self.assertLess(page.locator(".cards .tile").count(), 120)   # (only what's near the screen drawn)
                page.close()
            b.close()


if __name__ == "__main__":
    unittest.main()
