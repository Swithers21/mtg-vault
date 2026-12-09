"""Graded prices and grading, with a pretend PriceCharting: the key in Settings (this device only), matching a card to
PriceCharting's listing, graded prices on a card's page, picking the match yourself; Insights' biggest movers and worth
grading; the grading plan compared across companies (with today's fees from the nightly read on top of the built-in
lists), marking cards sent, and their grades when they're back.  Run: python -m unittest discover -s next/tests
"""
import json
import time
import unittest
from urllib.parse import urlparse, parse_qs

from test_next import site, sync_playwright, price

GROUPS = [[1, "Chaos Origins", "CORI", "2026-07-03"]]
PRODUCTS = [
    [11, 0, "Magician of Dark Chaos (Secret Rare)", "CORI-EN027", 2, price(60, 55, d7=40)],            # (up $20 this week)
    [12, 0, "Magician of Dark Chaos", "CORI-EN027", 1, price(10, 9, d7=14)],                           # (down $4)
    [13, 0, "Chaos Dragon", "CORI-EN001", 0, price(0.5)],
    [14, 0, "Chaos Dragon (Quarter Century Secret Rare)", "CORI-EN001", 3, price(30, 28, d7=30)],
]
GROUPS_R = GROUPS
RARITIES_NOTE = "Common, Ultra Rare, Secret Rare, Quarter Century Secret Rare"

# PriceCharting's answers: its products for a search, each with prices in cents
PC_ITEMS = [
    {"id": "9001", "product-name": "Magician of Dark Chaos [Secret Rare] [1st Edition] CORI-EN027", "console-name": "YuGiOh Chaos Origins", "tcg-id": 11,
     "loose-price": 6000, "graded-price": 15000, "box-only-price": 22000, "manual-only-price": 40000, "bgs-10-price": 52000, "condition-17-price": 30000, "sales-volume": "120"},
    {"id": "9002", "product-name": "Magician of Dark Chaos [1st Edition] CORI-EN027", "console-name": "YuGiOh Chaos Origins",
     "loose-price": 1000, "manual-only-price": 9000, "sales-volume": "40"},
    {"id": "9003", "product-name": "Magician of Dark Chaos CORI-EN027", "console-name": "YuGiOh Chaos Origins", "manual-only-price": 7000},
    {"id": "9100", "product-name": "Chaos Dragon [Quarter Century Secret Rare] [1st Edition] CORI-EN001", "console-name": "YuGiOh Chaos Origins", "manual-only-price": 26000},
    {"id": "9200", "product-name": "Magician of Dark Chaos CORI-EN027", "console-name": "Pokemon Something", "manual-only-price": 1},
]


class FakePriceCharting:
    def __init__(self, key="good-key"):
        self.key, self.calls = key, []

    def handle(self, route, request):
        u = urlparse(request.url)
        q = parse_qs(u.query)
        self.calls.append((time.time(), u.path, q))
        if q.get("t") != [self.key]:
            return route.fulfill(json={"status": "error", "error-message": "Invalid token"})
        if u.path.endswith("/api/products"):
            words = q.get("q", [""])[0].lower()
            hits = [it for it in PC_ITEMS if any(w in it["product-name"].lower() for w in words.split())]
            return route.fulfill(json={"status": "success", "products": hits})
        if u.path.endswith("/api/product"):
            it = next((x for x in PC_ITEMS if x["id"] == q.get("id", [""])[0]), None)
            return route.fulfill(json=dict(it, status="success") if it else {"status": "error", "error-message": "No product"})
        return route.fulfill(status=404, body="{}")


ITEM = "{id: '%s', pid: %d, ed: '1st Edition', cond: 'NM', qty: %d, place: '', stock: false, added: '2026-11-01'}"


@unittest.skipIf(sync_playwright is None, "Playwright isn't installed")
class Grading(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        # (the nightly read: PSA's Standard went up to $64.99)
        fees = {"format": 1, "checked": "2026-12-01T22:00:00Z", "companies": {"PSA": {"ok": True, "lastOk": "2026-12-01T22:00:00+00:00",
                "levels": [{"name": "Standard", "fee": 64.99, "max": 1000, "days": "90–100", "paused": False}]}}}
        cls.url, cls.stop = site(PRODUCTS, GROUPS, extra={"grading-fees.json": json.dumps(fees)})
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch()

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()
        cls.stop()

    def open(self, hash_="", key="good-key", pc=None, items=None):
        ctx = self.browser.new_context(viewport={"width": 390, "height": 844})
        self.addCleanup(ctx.close)
        self.pc = pc or FakePriceCharting()
        ctx.route("https://www.pricecharting.com/**", self.pc.handle)
        if key:
            ctx.add_init_script("localStorage.setItem('mtgv.pcKey', %s)" % json.dumps(key))
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        self.addCleanup(lambda: self.assertEqual(errors, []))
        page.goto(self.url + hash_)
        page.wait_for_function("window.cvn && window.cvn.store.db.loaded && window.cvn.data.info.ready", timeout=15000)
        if items:
            page.evaluate("() => { window.cvn.store.put('items', [%s]); }" % ",".join(items))
        return page

    def test_matching_a_card_to_pricecharting(self):
        page = self.open()
        m = lambda pid, ed: page.evaluate("""async ([pid, ed, items]) => { const pc = await import('./js/pricecharting.js'); const [p] = await window.cvn.data.products([pid]);
            const it = pc.matchItem(items, p, ed); return it ? it.id : null; }""", [pid, ed, PC_ITEMS])
        self.assertEqual(m(11, "1st Edition"), "9001")          # (its rarity in brackets, and the edition)
        self.assertEqual(m(12, "1st Edition"), "9002")          # (the plain item, 1st Edition; not the Starlight)
        self.assertEqual(m(12, "Unlimited"), "9003")            # (no edition tag means Unlimited)
        self.assertEqual(m(14, "1st Edition"), "9100")
        self.assertIsNone(m(13, "1st Edition"))                 # (only the Quarter Century one is on it)

    def test_graded_prices_on_a_card_and_picking_the_match(self):
        page = self.open("#/card/11", items=[ITEM % ("a", 11, 1)])
        page.wait_for_selector("text=PSA 10")
        text = page.inner_text("#main")
        for words in ("$400.00", "$220.00", "$150.00", "$520.00", "$300.00", "About 120 sales a year"):
            self.assertIn(words, text)
        # a graded copy is worth its grade's price
        page.evaluate("() => { const it = window.cvn.store.db.items[0]; window.cvn.store.put('items', Object.assign({}, it, {grade: {co: 'BGS', g: '10'}})); }")
        page.evaluate("location.hash = '#/cards'")
        page.wait_for_function("document.querySelector('.worth-value') && document.querySelector('.worth-value').textContent === '$520.00'")
        # Chaos Dragon (Common) isn't on it: pick it yourself, or say it isn't
        page.evaluate("() => { window.cvn.store.put('items', %s); }" % (ITEM % ("b", 13, 1)))
        page.evaluate("location.hash = '#/card/13'")
        page.wait_for_selector("text=Pick the match yourself")
        page.click("text=Pick the match yourself")
        page.wait_for_selector(".sheet .row")
        page.locator(".sheet .row", has_text="Chaos Dragon [Quarter Century").locator("button").click()
        page.wait_for_selector(".sheet", state="detached")
        self.assertEqual(page.evaluate("window.cvn.store.db.items.find(x => x.id === 'b').pcId"), "9100")
        page.wait_for_selector("text=$260.00")

    def test_the_key_stays_on_this_device_and_is_checked(self):
        page = self.open("#/settings", key=None)
        page.fill("input[aria-label='PriceCharting API key']", "wrong-key")
        page.click("text=Save and check")
        page.wait_for_selector("text=PriceCharting didn't accept that key")
        page.fill("input[aria-label='PriceCharting API key']", "good-key")
        page.click("text=Save and check")
        page.wait_for_selector("text=PriceCharting accepted the key")
        self.assertEqual(page.evaluate("localStorage.getItem('mtgv.pcKey')"), "good-key")
        self.assertNotIn("good-key", json.dumps(page.evaluate("window.cvn.store.db.settings")))
        self.assertNotIn("good-key", json.dumps(page.evaluate("window.cvn.store.sharedSettings()")))
        # (a call a second, at most)
        times = [c[0] for c in self.pc.calls]
        self.assertTrue(all(b - a >= 1.0 for a, b in zip(times, times[1:])), times)

    def test_biggest_movers(self):
        page = self.open("#/insights/movers", key=None, items=[ITEM % ("a", 11, 2), ITEM % ("b", 12, 1), ITEM % ("c", 14, 1)])
        page.wait_for_selector("text=Up")
        self.assertIn("Your cards moved +$36.00 this week.", page.inner_text("#main"))     # (2 x +$20, 1 x -$4)
        up = page.inner_text(".rows >> nth=0")
        self.assertIn("+$40.00", up)
        self.assertIn("+50%", up)
        self.assertIn("−$4.00", page.inner_text(".rows >> nth=1"))
        page.locator(".chip", has_text="Today").click()
        page.wait_for_selector("text=No price changes since yesterday")

    def test_worth_grading_estimate_then_pricecharting(self):
        lp = ITEM.replace("cond: 'NM'", "cond: 'LP'") % ("lp", 14, 1)        # (a played copy: not one to grade)
        page = self.open("#/insights/worth", key=None, items=[ITEM % ("a", 11, 1), ITEM % ("b", 12, 1), lp])
        page.wait_for_selector(".grade-row")
        self.assertIn("These use an estimate", page.inner_text("#main"))
        self.assertEqual(page.locator(".grade-row").count(), 1)
        # (the Secret Rare: a 10 at 4 x $60 + $25 = $265; PSA's Standard today $64.99 plus $20 shipping: $265 - $60 - $84.99)
        self.assertIn("+$120.01", page.inner_text(".grade-row >> nth=0"))
        page = self.open("#/insights/worth", items=[ITEM % ("a", 11, 1), ITEM % ("b", 12, 1)])
        page.wait_for_function("document.getElementById('main').innerText.includes('2 cards priced from PriceCharting')", timeout=20000)
        rows = page.locator(".grade-row")
        self.assertIn("+$255.01", rows.nth(0).inner_text())                      # ($400 - $60 - $84.99)
        self.assertEqual(rows.count(), 1)                                          # (the Ultra: $90 - $10 - $84.99, under nothing gained)
        rows.nth(0).locator("input[type=checkbox]").check()
        self.assertEqual(page.evaluate("window.cvn.store.db.settings.gradingPlan"), ["a"])

    def test_comparing_companies_sending_and_back(self):
        page = self.open("#/insights/grading", key=None, items=[ITEM % ("a", 11, 3), ITEM % ("b", 14, 1)])
        page.evaluate("() => { window.cvn.store.setSetting('gradingPlan', ['a', 'b']); }")
        page.wait_for_selector(".grader")
        names = page.eval_on_selector_all(".grader .grader-head b", "e => e.map(x => x.textContent)")
        costs = dict(zip(names, page.eval_on_selector_all(".grader .grader-cost", "e => e.map(x => x.textContent)")))
        # two cards declared at their 10s ($265 and $145); each company's cheapest open level that takes them, + $20
        self.assertEqual(costs["PCG (Premier Card Grading)"], "$59.90")           # (Standard $19.95; Bulk needs 50 cards)
        self.assertEqual(costs["CGC Cards"], "$60.00")                             # (Economy $20; Bulk Economy needs 25)
        self.assertEqual(costs["SGC"], "$120.00")
        self.assertEqual(costs["PSA"], "$149.98")                                  # (Standard, $64.99 since the nightly read)
        self.assertEqual(costs["Beckett (BGS)"], "$179.90")
        self.assertEqual(names[0], "PCG (Premier Card Grading)")                  # (the same 10s everywhere: cheapest first)
        self.assertIn("Best value", page.inner_text(".grader >> nth=0"))
        psa = page.locator(".grader", has_text="PSA").first
        self.assertIn("90–100 business days", psa.inner_text())
        self.assertIn("$410.00", psa.inner_text())                                 # (if both are 10s: $265 + $145)
        self.assertIn("+$170.02", psa.inner_text())                                # ($410 - $90 raw: $60 and $30 - $149.98)
        # sent to PSA: one copy of the three leaves the stack
        psa.locator("text=Mark as sent").click()
        page.fill(".sheet input[type=date]", "2026-12-01")
        page.locator(".sheet .btn-ink").click()
        items = page.evaluate("window.cvn.store.db.items.map(x => [x.pid, x.qty, x.grading ? x.grading.co + ' ' + x.grading.level : '']).sort()")
        self.assertEqual(items, [[11, 1, "PSA Standard"], [11, 2, ""], [14, 1, "PSA Standard"]])
        self.assertEqual(page.evaluate("window.cvn.store.db.settings.gradingPlan"), [])
        text = page.inner_text("#main")
        self.assertIn("At the graders", text)
        self.assertIn("back by about Apr 20, 2026".replace("2026", "2027"), text)  # (100 business days: 140 days after Dec 1)
        # back: a 10
        page.locator(".row", has_text="Magician of Dark Chaos").locator("text=It's back").click()
        page.fill(".sheet input[inputmode=numeric]", "12345678")
        page.locator(".sheet .btn-ink").click()
        got = page.evaluate("window.cvn.store.db.items.find(x => x.grade)")
        self.assertEqual((got["grade"], got["gradeResult"]["co"], got["gradeResult"]["cost"], got["gradeResult"]["raw"]),
                         ({"co": "PSA", "g": "10", "cert": "12345678"}, "PSA", 74.99, 60))
        self.assertNotIn("grading", got)
        self.assertIn("Back from grading", page.inner_text("#main"))

    def test_a_slab_you_bought(self):
        page = self.open("#/card/14", key=None, items=[ITEM % ("a", 14, 1)])
        page.wait_for_selector(".rows .row")
        page.click(".rows .row")
        page.select_option(".sheet select[aria-label='Grading company']", "CGC")
        page.fill(".sheet input[aria-label=Grade]", "9.5")
        page.locator(".sheet .btn-ink").click()
        self.assertEqual(page.evaluate("window.cvn.store.db.items[0].grade"), {"co": "CGC", "g": "9.5"})
        self.assertIn("CGC 9.5", page.inner_text(".rows"))
        self.assertIn("9.5", page.inner_text(".slab-grade"))


if __name__ == "__main__":
    unittest.main()
