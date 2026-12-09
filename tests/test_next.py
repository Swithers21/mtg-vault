"""The new Card Vault (next/), in a real browser, with made-up card data: the data builder, adding cards by name and
by code, the collection's value, a master set's binder, the deal check, the shop's sales, the look, and a big
collection staying quick.  Run: python -m unittest discover -s next/tests
"""
import functools
import http.server
import json
import os
import shutil
import sys
import tempfile
import threading
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
NEXT = os.path.dirname(HERE)
sys.path.insert(0, os.path.join(NEXT, "tools"))
import build_data  # noqa: E402
import build_decks  # noqa: E402
import build_ocg  # noqa: E402
import build_scans  # noqa: E402

try:
    from playwright.sync_api import sync_playwright
except ImportError:  # (the nightly job's tests don't need a browser)
    sync_playwright = None

# Made-up TCGplayer data, in the nightly file's layout: two sets, a few printings, prices for 1st Edition and Unlimited
GROUPS = [[1, "Chaos Origins", "CORI", "2025-01-01"], [2, "Some Other Set", "SOME", "2024-01-01"]]
RARITIES = ["Common", "Ultra Rare", "Secret Rare", "Quarter Century Secret Rare", ""]
SUBTYPES = ["1st Edition", "Unlimited"]


def choose_place(page, place):
    """Picks a place for the copy in the sheet: from the drop-down if it's there, else written in as a new one."""
    pick = page.locator(".sheet select[data-place]")
    if place in pick.locator("option").all_inner_texts():
        pick.select_option(label=place)
    else:
        pick.select_option(label="+ Add a new place…")
        page.fill(".sheet .place-new input", place)
        page.locator(".sheet .place-new button", has_text="Done").click()
        page.wait_for_selector(".sheet select[data-place]")


def price(m, low=None, d7=None, ed=0):
    return [ed, m, low if low is not None else m, m, d7 if d7 is not None else m, m]


PRODUCTS = [
    [11, 0, "Magician of Dark Chaos (Secret Rare)", "CORI-EN027", 2, price(60, 55, 50)],
    [12, 0, "Magician of Dark Chaos", "CORI-EN027", 1, price(10, 9, 12) + price(4, 3, 4, 1)],
    [13, 0, "Chaos Dragon", "CORI-EN001", 0, price(0.5)],
    [14, 0, "Chaos Dragon (Quarter Century Secret Rare)", "CORI-EN001", 3, price(30, 28)],
    [15, 0, "Dark Spell", "CORI-EN002", 0, price(0.4)],
    [16, 0, "Chaos Origins Booster Box", "", 4, price(90), 1],
    [17, 0, "Token: Chaos Sheep", "", 4, price(1), 1],
    [21, 1, "Other Card", "SOME-EN001", 0, price(2)],
]


def tcg_data(products=PRODUCTS, groups=GROUPS):
    return {"format": 4, "generated": "2026-12-01T22:00:00Z", "history": {"d1": "2026-11-30", "d7": "2026-11-24", "d30": "2026-11-01"},
            "groups": groups, "rarities": RARITIES, "subtypes": SUBTYPES, "products": products}


def site(products=PRODUCTS, groups=GROUPS, extra=None, decks=None, ocg=None, scans=None):
    """A copy of next/ with the made-up data (and deck lists, decks.json's layout, if given; and Japanese and Korean
    cards, ocg_market.py's ocg-cards.js and ocg-market.js layouts: (cards, market), if given; and Yugipedia's scans of
    English tokens and field center cards, card_scans.py's en.json "scans": {product id: [file, similar]}, if given),
    served on a free port. Returns (url, stop)."""
    root = tempfile.mkdtemp(prefix="cvn-")
    shutil.copytree(NEXT, os.path.join(root, "next"), ignore=shutil.ignore_patterns("data", "tests", "tools"))
    shutil.copy(os.path.join(NEXT, "..", "oauth.html"), root)   # (the website's Google sign-in page, shared)
    for name, text in (extra or {}).items():   # (other files of the website, like grading-fees.json)
        with open(os.path.join(root, name), "w", encoding="utf-8") as f:
            f.write(text)
    catalog, prices = build_data.build(tcg_data(products, groups))
    build_data.write(os.path.join(root, "next", "data"), catalog, prices)
    if decks is not None:
        build_decks.write(os.path.join(root, "next", "data"), decks)
    if ocg is not None:
        build_ocg.write(os.path.join(root, "next", "data"), build_ocg.build(*ocg))
    if scans is not None:
        build_scans.write(os.path.join(root, "next", "data"), build_scans.build({"v": 1, "scans": scans}))
    handler = functools.partial(QuietHandler, directory=root)
    httpd = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()

    def stop():
        httpd.shutdown()
        shutil.rmtree(root, ignore_errors=True)
    return "http://127.0.0.1:%d/next/" % httpd.server_address[1], stop


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


class DataBuilder(unittest.TestCase):
    def test_columns_tokens_and_prices(self):
        catalog, prices = build_data.build(tcg_data())
        c = catalog["cards"]
        self.assertEqual([s[2] for s in catalog["sets"]], ["CORI", "SOME"])          # (newest first)
        self.assertEqual(c["id"], [11, 12, 13, 14, 15, 16, 17, 21])
        self.assertEqual(c["kind"], [0, 0, 0, 0, 0, 1, 2, 0])                         # (a box is sealed; the token is a token)
        self.assertEqual(catalog["sets"][0][4:], [6, 1])                             # (6 cards and tokens, 1 sealed)
        self.assertEqual(prices["prices"]["p"][1], price(10, 9, 12) + price(4, 3, 4, 1))
        self.assertEqual(prices["editions"], SUBTYPES)


@unittest.skipIf(sync_playwright is None, "Playwright isn't installed")
class App(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.url, cls.stop = site()
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch()

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()
        cls.stop()

    def open(self, width=390, height=844, hash_="", look=None):
        ctx = self.browser.new_context(viewport={"width": width, "height": height})
        if look:
            ctx.add_init_script("localStorage.setItem('mtgv.look', %s)" % json.dumps(json.dumps(look)))
        self.addCleanup(ctx.close)
        page = ctx.new_page()
        self.errors = []
        page.on("pageerror", lambda e: self.errors.append(str(e)))
        page.goto(self.url + hash_)
        page.wait_for_function("window.cvn && window.cvn.data.info.ready && window.cvn.store.db.loaded", timeout=15000)
        self.addCleanup(lambda: self.assertEqual(self.errors, []))
        return page

    def add_by_search(self, page, text, name_part, ed=None, cond=None, qty=1, paid=None, place=None):
        page.evaluate("location.hash = '#/add'")
        page.fill("input[type=search]", text)
        page.locator(".cards .tile", has_text=name_part).first.click()
        page.wait_for_selector(".sheet")
        if ed:
            page.locator(".sheet .chip", has_text=ed).click()
        if cond:
            page.locator(".sheet .chip", has_text=cond).click()
        for _ in range(qty - 1):
            page.click(".sheet [aria-label='One more']")
        if paid is not None:
            page.fill(".sheet input[type=number]", str(paid))
        if place is not None:
            choose_place(page, place)
        page.locator(".sheet .btn-ink").click()
        page.wait_for_selector(".sheet", state="detached")

    def test_empty_then_add_by_name_and_by_code(self):
        page = self.open()
        self.assertIn("Start your collection", page.inner_text("#main"))
        self.add_by_search(page, "magician dark", "Ultra", ed="Unlimited", cond="LP", qty=2, paid=3, place="CORI binder")
        self.assertIn("Added Magician of Dark Chaos ×2", page.inner_text(".toast"))
        # by code, three ways of writing it
        for code in ("CORI-EN001", "cori001", "cori 1"):
            page.evaluate("location.hash = '#/add'")
            page.fill("input[type=search]", "")
            page.wait_for_function("!document.querySelector('.cards .tile')")
            page.fill("input[type=search]", code)
            page.wait_for_function("document.querySelectorAll('.cards .tile').length === 2 && document.querySelector('.cards').innerText.includes('Chaos Dragon')")
            self.assertIn("Chaos Dragon", page.inner_text(".cards"))
        self.add_by_search(page, "CORI-EN001", "Chaos Dragon")
        items = page.evaluate("window.cvn.store.db.items.map(x => [x.pid, x.ed, x.cond, x.qty, x.paid, x.place])")
        self.assertIn([12, "Unlimited", "LP", 2, 3, "CORI binder"], items)
        self.assertEqual(len(items), 2)
        # the same again: one more on that copy, not a second entry; the place remembered
        self.add_by_search(page, "CORI-EN001", "Chaos Dragon")
        self.assertEqual(page.evaluate("window.cvn.store.db.items.filter(x => x.pid === 13).map(x => [x.qty, x.place])"), [[2, "CORI binder"]])

    def test_value_best_card_and_this_week(self):
        page = self.open()
        page.evaluate("""() => { window.cvn.store.put('items', [
            {id: 'a', pid: 11, ed: '1st Edition', cond: 'NM', qty: 1, place: '', stock: false, added: '2026-11-01'},
            {id: 'b', pid: 12, ed: 'Unlimited', cond: 'LP', qty: 2, place: '', stock: false, added: '2026-11-02'},
            {id: 's', pid: 21, ed: '1st Edition', cond: 'NM', qty: 5, place: '', stock: true, added: '2026-11-03'}]); }""")
        page.evaluate("location.hash = '#/cards'")
        page.wait_for_selector(".worth-value")
        # 60 + 2 x 4 x 85% (lightly played); shop stock isn't in your collection's value
        self.assertEqual(page.inner_text(".worth-value"), "$66.80")
        self.assertIn("3 cards", page.inner_text(".worth-sub"))
        self.assertIn("+$10.00", page.inner_text(".worth-sub"))                    # (the secret rare was $50 a week ago)
        self.assertIn("Magician of Dark Chaos", page.inner_text(".trophy"))
        self.assertIn("$60.00", page.inner_text(".trophy"))
        self.assertEqual(page.locator(".cards .tile").count(), 2)

    def test_card_page_edit_and_undo(self):
        page = self.open()
        page.evaluate("() => { window.cvn.store.put('items', {id: 'a', pid: 14, ed: '1st Edition', cond: 'NM', qty: 1, paid: 20, place: 'Box', stock: false, added: '2026-11-01'}); }")
        page.evaluate("location.hash = '#/card/14?copy=a'")
        page.wait_for_selector(".slab-label")
        self.assertIn("Chaos Dragon", page.inner_text(".slab-name"))
        self.assertNotIn("Quarter Century", page.inner_text(".slab-name"))
        self.assertIn("$30.00", page.inner_text(".price-big"))
        self.assertIn("CORI-EN001", page.inner_text(".slab-code"))
        page.wait_for_selector(".cards .tile")                                         # (its other printing)
        self.assertIn("Common", page.inner_text(".cards"))
        page.click(".rows .row")
        page.locator(".sheet .chip", has_text="HP").click()
        page.locator(".sheet .chip", has_text="For sale in the shop").click()
        page.locator(".sheet .btn-ink").click()
        self.assertEqual(page.evaluate("(({cond, stock}) => [cond, stock])(window.cvn.store.db.items[0])"), ["HP", True])
        page.click(".rows .row")
        page.locator(".sheet .btn-quiet", has_text="Remove").click()
        self.assertEqual(page.evaluate("window.cvn.store.db.items.length"), 0)
        page.click(".toast button")
        self.assertEqual(page.evaluate("window.cvn.store.db.items.length"), 1)

    def test_master_set_binder(self):
        page = self.open(hash_="#/new-set/set")
        page.fill("input[type=search]", "cori")
        page.locator(".rows .row", has_text="Chaos Origins").click()
        page.wait_for_selector(".pocket")
        # every card and rarity, and the token; not the booster box
        self.assertEqual(page.locator(".pocket").count(), 6)
        self.assertIn("0 of 6", page.inner_text(".worth"))
        page.evaluate("() => { window.cvn.store.put('items', {id: 'a', pid: 13, ed: '1st Edition', cond: 'NM', qty: 1, place: '', stock: false, added: '2026-11-01'}); }")
        page.wait_for_function("document.querySelector('.worth').innerText.includes('1 of 6')")
        self.assertIn("about $93.40", page.inner_text(".worth"))       # (the cheapest listings of the other five: 55 + 9 + 28 + 0.4 + 1)
        self.assertEqual(page.locator(".pocket.missing").count(), 5)
        page.locator(".chip", has_text="Tokens").click()
        page.wait_for_function("document.querySelectorAll('.pocket').length === 5")
        page.locator(".chip", has_text="Still need").click()
        page.wait_for_function("document.querySelectorAll('.pocket').length === 4")
        # shown on the Sets tab, and its gaps on the hunt
        page.evaluate("location.hash = '#/sets'")
        page.wait_for_function("document.querySelector('.rows') && document.querySelector('.rows').innerText.includes('1 of 5')")
        page.evaluate("location.hash = '#/hunt'")
        page.wait_for_function("[...document.querySelectorAll('.hunt-group summary')].some(s => s.innerText.includes('Chaos Origins') && s.innerText.includes('4 cards'))")

    def test_deal_check_and_bought_it(self):
        page = self.open(hash_="#/hunt")
        v = lambda *a: page.evaluate("async ([a, m, l]) => (await import('./js/screens/hunt.js')).verdict(a, m, l)", list(a))
        self.assertEqual(v(85, 100, None)["k"], "good")
        self.assertEqual(v(86, 100, None)["k"], "fair")
        self.assertEqual(v(105, 100, None)["k"], "fair")
        self.assertEqual(v(106, 100, None)["k"], "high")
        self.assertIn("less than any TCGplayer listing", v(80, 100, 90)["t"])
        page.fill("input[type=search]", "CORI-EN027")
        page.locator(".rows .row", has_text="Secret").first.click()
        page.fill(".sheet input[type=number]", "45")
        self.assertIn("Good deal: 25% under the market price of $60.00", page.inner_text(".verdict"))
        page.locator(".sheet .chip", has_text="LP").click()                          # (played: 85% of near mint)
        # (and $45 is under every played copy's listing too: the lowest is $55 near mint, $46.75 played)
        self.assertEqual(page.inner_text(".verdict"), "Fair: 12% under the market price of $51.00. That's less than any TCGplayer listing.")
        page.locator(".sheet .btn-ink").click()
        self.assertEqual(page.evaluate("window.cvn.store.db.items.map(x => [x.pid, x.cond, x.paid])"), [[11, "LP", 45]])

    def test_shop_sale(self):
        page = self.open(hash_="#/shop")
        self.assertIn("Add stock", page.inner_text("#main"))
        page.evaluate("() => { window.cvn.store.put('items', {id: 's', pid: 21, ed: '1st Edition', cond: 'NM', qty: 3, paid: 0.5, place: '', stock: true, added: '2026-11-01'}); }")
        page.wait_for_selector(".cards .tile")
        page.click(".cards .tile")
        page.click(".sheet [aria-label='One more']")
        page.fill(".sheet input[type=number] >> nth=0", "5")
        # TCGplayer fees from Settings (13.25% + $0.30): on $10, $1.63
        self.assertEqual(page.input_value(".sheet input[type=number] >> nth=1"), "1.63")
        self.assertIn("You keep $8.37, +$7.37 profit", page.inner_text(".sheet"))
        page.locator(".sheet .btn-ink").click()
        self.assertEqual(page.evaluate("window.cvn.store.db.items[0].qty"), 1)
        sale = page.evaluate("window.cvn.store.db.sales[0]")
        self.assertEqual((sale["qty"], sale["price"], sale["fees"], sale["cost"], sale["channel"]), (2, 5, 1.63, 0.5, "TCGplayer"))
        self.assertIn("Other Card (SOME-EN001)", page.inner_text("#main"))
        self.assertIn("+$7.37", page.inner_text("#main"))

    def test_look_before_drawing(self):
        page = self.open(look={"theme": "dark", "text": "larger"})
        self.assertEqual(page.evaluate("[document.documentElement.dataset.theme, getComputedStyle(document.documentElement).fontSize]"), ["dark", "18px"])
        self.assertEqual(page.evaluate("getComputedStyle(document.body).backgroundColor"), "rgb(27, 30, 36)")
        page.evaluate("location.hash = '#/settings'")
        page.locator(".chip", has_text="Light").click()
        self.assertEqual(page.evaluate("JSON.parse(localStorage.getItem('mtgv.look')).theme"), "light")
        self.assertEqual(page.evaluate("getComputedStyle(document.body).backgroundColor"), "rgb(228, 231, 236)")

    def test_wide_screen_tabs_at_the_side(self):
        page = self.open(width=957, height=673)
        box = page.locator(".tabbar").bounding_box()
        self.assertEqual((box["x"], box["width"]), (0, 88))
        self.assertLessEqual(page.evaluate("document.documentElement.scrollWidth"), 957)


@unittest.skipIf(sync_playwright is None, "Playwright isn't installed")
class BigCollection(unittest.TestCase):
    def test_only_the_rows_on_screen_are_drawn(self):
        many = [[1000 + i, 0, "Card %d" % i, "CORI-EN%03d" % i, 0, price(1 + i / 100)] for i in range(600)]
        url, stop = site(PRODUCTS + many)
        self.addCleanup(stop)
        with sync_playwright() as pw:
            b = pw.chromium.launch()
            page = b.new_page(viewport={"width": 390, "height": 844})
            page.goto(url)
            page.wait_for_function("window.cvn && window.cvn.data.info.ready && window.cvn.store.db.loaded", timeout=15000)
            page.evaluate("() => { window.cvn.store.put('items', Array.from({length: 600}, (_, i) => ({id: 'i' + i, pid: 1000 + i, ed: '1st Edition', cond: 'NM', qty: 1, place: '', stock: false, added: '2026-11-01'}))); }")
            page.wait_for_selector(".cards .tile")
            page.wait_for_timeout(300)
            drawn = page.locator(".cards .tile").count()
            self.assertLess(drawn, 80)
            page.evaluate("window.scrollTo(0, document.body.scrollHeight)")
            page.wait_for_timeout(400)
            self.assertIn("Card 0", page.locator(".cards").last.inner_text())    # (the cheapest, last by value: in the last price band)
            self.assertLess(page.locator(".cards .tile").count(), 80)
            b.close()


if __name__ == "__main__":
    unittest.main()
