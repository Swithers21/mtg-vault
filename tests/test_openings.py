"""Opening sealed product: a box (or loose packs) you have, opened for its cards. Packs in it (24 for a box, to start);
what you pulled put in all together (and how many packs you opened) or pack by pack; each card into your collection as
it's put in (a copy you have just like it counted up); the packs not opened back in as sealed packs with their share
of what you paid; what it all came to against what you paid (or the box's price then); put back unopened, undone,
removed; listed in Insights and on the box's page; synced; and kept through the database's upgrade.
Run: python -m unittest discover -s next/tests
"""
import os
import re
import unittest

from test_next import site, sync_playwright, price, choose_place, NEXT

GROUPS = [[1, "Battles of Legend: Monster Mayhem", "BLMM", "2025-06-13"], [2, "Chaos Origins", "CORI", "2026-07-03"]]
CARDS = [("Dragonmaid Sheou", 1, 2.5), ("Orcustrated Babel", 2, 8.0), ("P.U.N.K. JAM Session", 1, 0.6), ("Primite Lordly Lode", 2, 14.0),
         ("King of the Feral Imps", 1, 0.4), ("Nekroz of Brionac", 1, 1.2), ("Gem-Knight Master Diamond", 2, 3.1), ("Jurrac Meteor", 1, 0.3),
         ("Fabled Lurrie", 1, 0.25), ("D/D/D Wave King Caesar", 2, 5.5), ("Magistus Vritra", 1, 0.9), ("Dragonmaid Tidying", 1, 0.8)]
PRODUCTS = [[300 + i, 0, n, "BLMM-EN%03d" % (i + 1), r, price(m)] for i, (n, r, m) in enumerate(CARDS)]
PRODUCTS += [
    [320, 0, "Primite Lordly Lode (Quarter Century Secret Rare)", "BLMM-EN004", 3, price(55.0)],
    [350, 0, "Battles of Legend: Monster Mayhem Booster Box [1st Edition]", "", 4, price(64.95), 1],
    [351, 0, "Battles of Legend: Monster Mayhem Booster Pack [1st Edition]", "", 4, price(3.2), 1],
    [400, 1, "Chaos Dragon", "CORI-EN001", 0, price(0.5)],
]
BOX = "{id: 'box', pid: 350, ed: '1st Edition', cond: 'NM', qty: 1, paid: %s, place: 'Sealed shelf', stock: false, note: '', added: '2026-12-03T20:00:00Z'}"


def start(page, pid=350, copy="box", mode=None, packs=None, place=None):
    """Opens a copy you have, from its page: packs in it, how to put the pulls in, where they go."""
    page.evaluate("location.hash = '#/card/%d?copy=%s'" % (pid, copy))
    page.locator("button", has_text="Open it").click()
    page.wait_for_selector(".sheet .btn-ink:not([disabled])")
    if packs is not None:
        page.fill(".sheet input[aria-label='Packs in it']", str(packs))
    if mode:
        page.locator(".sheet .chip", has_text=mode).click()
    if place:
        choose_place(page, place)
    page.locator(".sheet .btn-ink").click()
    page.wait_for_selector(".open-worth")


def find(page, text, first=None, n=None):
    """Searches for a pulled card; waits for the results to be this search's (its first one, or how many)."""
    page.fill("input[aria-label='Find a card you pulled']", text)
    page.wait_for_selector(".pull-found .row")
    if first:
        page.wait_for_function("t => document.querySelector('.pull-found .row-title').textContent.includes(t)", arg=first)
    if n is not None:
        page.wait_for_function("n => document.querySelectorAll('.pull-found .row').length === n", arg=n)


def pull(page, text, which=None):
    find(page, text)
    rows = page.locator(".pull-found .row")
    (rows.filter(has_text=which).first if which else rows.first).click()
    page.wait_for_function("!document.querySelector('.pull-found')")   # (the search clears, ready for the next card)


@unittest.skipIf(sync_playwright is None, "Playwright isn't installed")
class Openings(unittest.TestCase):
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

    def open_app(self, items=(), width=390, height=844):
        ctx = self.browser.new_context(viewport={"width": width, "height": height})
        self.addCleanup(ctx.close)
        ctx.route("https://tcgplayer-cdn.tcgplayer.com/**", lambda r: r.fulfill(status=404, body=""))
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        self.addCleanup(lambda: self.assertEqual(errors, []))
        page.goto(self.url)
        page.wait_for_function("window.cvn && window.cvn.data.info.ready && window.cvn.store.db.loaded", timeout=15000)
        for it in items:
            page.evaluate("() => window.cvn.store.put('items', %s)" % it)
        return page

    def items(self, page):
        return page.evaluate("window.cvn.store.db.items.map(x => ({id: x.id, pid: x.pid, qty: x.qty, ed: x.ed, place: x.place, paid: x.paid, stock: !!x.stock}))")

    def of(self, page, pid):
        return [x for x in self.items(page) if x["pid"] == pid]

    def brk(self, page):
        return page.evaluate("window.cvn.store.db.breaks[0] || null")

    def start(self, page, **kw):
        start(page, **kw)

    def find(self, page, text, **kw):
        find(page, text, **kw)

    def pull(self, page, text, which=None):
        pull(page, text, which)

    def test_a_box_all_together(self):
        page = self.open_app([BOX % "59.95"])
        page.evaluate("location.hash = '#/card/350?copy=box'")
        page.locator("button", has_text="Open it").click()
        # a box: 24 packs to start, what you paid for it, the cards' edition from its name
        page.wait_for_selector(".sheet input[aria-label='Packs in it']")
        self.assertEqual(page.input_value(".sheet input[aria-label='Packs in it']"), "24")
        self.assertEqual(page.input_value(".sheet input[inputmode=decimal]"), "59.95")
        self.assertEqual(page.locator(".sheet .chip[aria-pressed=true]").all_inner_texts(), ["1st Edition", "All together"])
        choose_place(page, "BLMM binder")
        page.locator(".sheet .btn-ink").click()
        page.wait_for_selector(".open-worth")
        self.assertRegex(page.url, r"#/open/[\w-]+$")
        self.assertEqual(self.of(page, 350), [])                                        # (the box is opened: out of the collection)
        # finding what you pulled in the box's set: by name, by number, by rarity
        self.find(page, "dragonmaid", n=2)
        self.assertEqual([t.split("\n")[0] for t in page.locator(".pull-found .row-title").all_inner_texts()], ["Dragonmaid Sheou", "Dragonmaid Tidying"])
        self.find(page, "4", first="Primite", n=2)                                       # (BLMM-EN004 in two rarities)
        self.find(page, "4 quarter", n=1)
        self.pull(page, "4", which="QCSR")
        self.pull(page, "sheou")
        self.pull(page, "sheou")                                                          # (two of the same: one row, two of it)
        self.assertEqual(page.locator(".pull-row").count(), 2)
        self.assertEqual(page.locator(".pull-row").filter(has_text="Sheou").locator("output").inner_text(), "2")
        # into the collection as they go in: where the pulls go, the box's edition
        self.assertEqual([(x["qty"], x["ed"], x["place"], x["paid"]) for x in self.of(page, 300)], [(2, "1st Edition", "BLMM binder", None)])
        self.assertEqual([x["qty"] for x in self.of(page, 320)], [1])
        # opened 20 of the 24: what they came to against those packs' share of what was paid
        for _ in range(4):
            page.locator("[aria-label='One fewer pack']").click()
        page.wait_for_function("window.cvn.store.db.breaks[0].opened === 20")
        worth = page.inner_text(".open-worth")
        self.assertIn("$60.00", worth)                                                    # (2 × $2.50 + $55)
        self.assertIn("$49.96 paid for those packs", worth)                               # ($59.95 × 20/24)
        self.assertIn("+$10.04", worth)
        self.assertIn("the other 4 packs go back", page.inner_text("#main"))
        page.locator("button", has_text="Done opening").click()
        page.wait_for_function("!!window.cvn.store.db.breaks[0].done")
        # the 4 packs not opened: back in, with their share of what you paid, where the box was
        self.assertEqual([(x["qty"], x["paid"], x["place"]) for x in self.of(page, 351)], [(4, 2.5, "Sealed shelf")])
        self.assertEqual(self.brk(page)["left"]["qty"], 4)
        self.assertEqual(page.locator(".best-pulls .tile").count(), 2)
        self.assertIn("Put in a card you missed", page.inner_text("#main"))
        # still put right afterwards: one fewer, here and in the collection
        page.locator(".pull-row").filter(has_text="Sheou").locator("button[aria-label^='One fewer']").click()
        page.wait_for_function("window.cvn.store.db.items.find(x => x.pid === 300).qty === 1")
        # in Insights, and on the box's page
        page.evaluate("location.hash = '#/insights/openings'")
        row = page.locator(".rows .row").first
        row.wait_for()
        self.assertIn("20/24", row.inner_text().replace("\n", ""))
        self.assertIn("$57.50", row.inner_text())
        page.evaluate("location.hash = '#/card/350'")
        page.wait_for_selector("text=Your openings")
        self.assertEqual(page.locator("button", has_text="Open it").count(), 0)          # (no box left to open)

    def test_pack_by_pack(self):
        page = self.open_app([BOX % "null"])
        self.start(page, mode="Pack by pack", packs=3)
        self.assertIn("Pack 1", page.inner_text(".pack-now"))
        self.pull(page, "babel")
        page.locator("button", has_text="Next pack").click()
        self.pull(page, "caesar")
        self.pull(page, "imps")
        self.assertIn("2 cards · $5.90", page.inner_text("#main"))
        page.locator("button", has_text="Next pack").click()
        # (moved on by mistake: an empty newest pack can be taken back)
        page.locator("button", has_text="Didn't open it").click()
        page.wait_for_function("window.cvn.store.db.breaks[0].opened === 2")
        page.locator("button", has_text="Next pack").click()
        self.pull(page, "lurrie")
        self.assertTrue(page.locator("button", has_text="Next pack").is_disabled())     # (all 3 packs)
        # each pack's cards, and what each was worth
        self.assertEqual([c.replace("\n", " ") for c in page.locator(".pack-chip").all_inner_texts()], ["1 $8.00", "2 $5.90", "3 $0.25"])
        page.locator(".pack-chip[aria-label='Pack 1']").click()
        self.assertEqual(page.locator(".pull-row").count(), 1)
        self.assertIn("Babel", page.inner_text(".pull-row"))
        self.assertEqual(sorted((x["pid"], x["pack"]) for x in self.brk(page)["pulls"]), [(301, 1), (304, 2), (308, 3), (309, 2)])
        # nothing paid written down: against the box's price when it was opened
        worth = page.inner_text(".open-worth")
        self.assertIn("$14.15", worth)
        self.assertIn("$64.95 is what it sold for then", worth)
        self.assertIn("−$50.80", worth)
        self.assertIn("Best pack 1: $8.00", worth)
        page.locator("button", has_text="Done opening").click()
        page.wait_for_function("!!window.cvn.store.db.breaks[0].done")
        self.assertEqual(self.of(page, 351), [])                                        # (every pack opened)
        self.assertIn("of 3 opened", page.inner_text(".pack-now"))
        # (pack by pack is remembered for next time)
        self.assertEqual(page.evaluate("window.cvn.store.db.settings.openMode"), "packs")

    def test_loose_packs(self):
        packs = "{id: 'pk', pid: 351, ed: '1st Edition', cond: 'NM', qty: 5, paid: 3, place: 'Sealed shelf', stock: false, note: '', added: '2026-12-01'}"
        page = self.open_app([packs])
        page.evaluate("location.hash = '#/card/351?copy=pk'")
        page.locator("button", has_text="Open it").click()
        page.wait_for_selector(".sheet .stepper")
        self.assertIn("You have 5", page.inner_text(".sheet"))
        self.assertIn("What you paid a pack", page.inner_text(".sheet"))
        page.locator(".sheet [aria-label='One more']").click()
        page.locator(".sheet [aria-label='One more']").click()
        page.locator(".sheet .btn-ink", has_text="Open packs").click()
        page.wait_for_selector(".open-worth")
        self.assertEqual([x["qty"] for x in self.of(page, 351)], [2])                     # (3 of the 5 being opened)
        b = self.brk(page)
        self.assertEqual((b["packsIn"], b["opened"], b["paid"]), (3, 3, 9))
        self.pull(page, "babel")
        page.locator("[aria-label='One fewer pack']").click()
        page.locator("button", has_text="Done opening").click()
        page.wait_for_function("!!window.cvn.store.db.breaks[0].done")
        # the one not opened: back with the rest (same place, same price paid)
        self.assertEqual([(x["qty"], x["paid"]) for x in self.of(page, 351)], [(3, 3)])

    def test_put_back_undo_and_remove(self):
        page = self.open_app([BOX % "59.95"])
        self.start(page)
        # opened by mistake: back as it was
        page.locator("button", has_text="Put it back unopened").click()
        page.wait_for_function("window.cvn.store.db.breaks.length === 0")
        self.assertEqual([(x["id"], x["qty"], x["paid"], x["place"]) for x in self.of(page, 350)], [("box", 1, 59.95, "Sealed shelf")])
        self.assertIn("#/card/350", page.url)
        # a pull undone: out of the opening and the collection
        self.start(page)
        self.pull(page, "babel")
        page.locator(".toast button", has_text="Undo").click()
        page.wait_for_function("window.cvn.store.db.breaks[0].pulls.length === 0")
        self.assertEqual(self.of(page, 301), [])
        self.assertEqual(page.locator("button", has_text="Put it back unopened").count(), 1)
        # done undone: not done, the packs not opened not added
        self.pull(page, "babel")
        page.locator("[aria-label='One fewer pack']").click()
        page.locator("button", has_text="Done opening").click()
        page.wait_for_function("!!window.cvn.store.db.breaks[0].done")
        self.assertEqual([x["qty"] for x in self.of(page, 351)], [1])
        page.locator(".toast button", has_text="Undo").click()
        page.wait_for_function("!window.cvn.store.db.breaks[0].done")
        self.assertEqual(self.of(page, 351), [])
        # removed afterwards: the opening goes, the cards stay
        page.locator("button", has_text="Done opening").click()
        page.wait_for_function("!!window.cvn.store.db.breaks[0].done")
        page.locator("button", has_text="Remove this opening").click()
        page.wait_for_function("window.cvn.store.db.breaks.length === 0")
        self.assertEqual([x["qty"] for x in self.of(page, 301)], [1])
        self.assertIn("#/insights/openings", page.url)
        page.wait_for_selector("text=No openings yet")

    def test_a_card_you_have_is_counted_up(self):
        mine = "{id: 'sheou', pid: 300, ed: '1st Edition', cond: 'NM', qty: 1, paid: null, place: '', stock: false, note: '', added: '2026-11-01'}"
        page = self.open_app([BOX % "59.95", mine])
        self.start(page)
        self.pull(page, "sheou")
        self.assertEqual([(x["id"], x["qty"]) for x in self.of(page, 300)], [("sheou", 2)])
        page.locator(".pull-row button[aria-label^='One fewer']").click()
        page.wait_for_function("window.cvn.store.db.items.find(x => x.id === 'sheou').qty === 1")
        self.assertEqual(self.brk(page)["pulls"], [])
        # (and one from another set, searching every set)
        page.locator("button", has_text="Search every set").click()
        self.pull(page, "chaos dragon")
        self.assertEqual([x["qty"] for x in self.of(page, 400)], [1])

    def test_sizes(self):
        """The opening on a phone and on the Duo opened out: nothing wider than the screen."""
        for w, h in ((390, 844), (673, 957)):
            page = self.open_app([BOX % "59.95"], width=w, height=h)
            self.start(page, mode="Pack by pack")
            self.pull(page, "babel")
            for _ in range(6):
                page.locator("button", has_text="Next pack").click()
            self.assertLessEqual(page.evaluate("document.documentElement.scrollWidth"), w)
            self.assertLessEqual(page.evaluate("document.querySelector('.pack-chips').getBoundingClientRect().right"), w)

    def test_kept_through_the_upgrade(self):
        """A device with the database as it was before openings: everything still there, and openings kept."""
        ctx = self.browser.new_context()
        self.addCleanup(ctx.close)
        page = ctx.new_page()
        page.goto(self.url + "data/version.json")   # (the same website, before the app has opened its database)
        page.evaluate("""() => new Promise((res, rej) => {
          const r = indexedDB.open('mtgvault', 1);
          r.onupgradeneeded = () => { for (const s of ['items', 'lists', 'wants', 'sales']) r.result.createObjectStore(s, {keyPath: 'id'}); r.result.createObjectStore('meta', {keyPath: 'k'}); };
          r.onsuccess = () => { const tx = r.result.transaction('items', 'readwrite'); tx.objectStore('items').put({id: 'old', pid: 300, ed: '1st Edition', cond: 'NM', qty: 3, place: '', stock: false, added: '2026-01-01', mod: 1});
            tx.oncomplete = () => { r.result.close(); res(); }; tx.onerror = () => rej(tx.error); };
          r.onerror = () => rej(r.error);
        })""")
        page.goto(self.url)
        page.wait_for_function("window.cvn && window.cvn.store.db.loaded", timeout=15000)
        self.assertEqual(page.evaluate("window.cvn.store.db.items.map(x => [x.id, x.qty])"), [["old", 3]])
        page.evaluate("() => window.cvn.store.put('breaks', {id: 'b1', pid: 350, name: 'A box', packsIn: 24, opened: 24, pulls: [], started: '2026-12-04'})")
        page.wait_for_timeout(300)
        page.reload()
        page.wait_for_function("window.cvn && window.cvn.store.db.loaded", timeout=15000)
        self.assertEqual(page.evaluate("window.cvn.store.db.breaks.map(x => x.id)"), ["b1"])
        self.assertIn("breaks", page.evaluate("window.cvn.store.STORE_NAMES"))          # (synced like the rest)


@unittest.skipIf(sync_playwright is None, "Playwright isn't installed")
class OpeningsSync(unittest.TestCase):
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

    def test_an_opening_goes_across(self):
        from test_sync import FakeDrive, SIGNED_IN
        drive, pages = FakeDrive(), []
        for _ in range(2):
            ctx = self.browser.new_context(viewport={"width": 390, "height": 844})
            self.addCleanup(ctx.close)
            ctx.add_init_script(SIGNED_IN)
            ctx.route("https://www.googleapis.com/**", drive.handle)
            ctx.route("https://tcgplayer-cdn.tcgplayer.com/**", lambda r: r.fulfill(status=404, body=""))
            page = ctx.new_page()
            page.goto(self.url)
            page.wait_for_function("window.cvn && window.cvn.data.info.ready && window.cvn.store.db.loaded", timeout=15000)
            pages.append(page)
        duo, pc = pages
        duo.evaluate("() => window.cvn.store.put('items', %s)" % (BOX % "59.95"))
        start(duo)
        pull(duo, "babel")
        duo.evaluate("() => window.cvn.sync.syncNow()")   # (waits for it to finish)
        pc.evaluate("() => window.cvn.sync.syncNow()")
        pc.wait_for_function("window.cvn.store.db.breaks.length === 1 && window.cvn.store.db.breaks[0].pulls.length === 1", timeout=15000)
        self.assertEqual([x["pid"] for x in drive.data()["stores"]["breaks"][0]["pulls"]], [301])
        pc.evaluate("location.hash = '#/insights/openings'")
        pc.wait_for_selector(".rows .row")
        self.assertIn("$8.00", pc.inner_text(".rows .row"))


class OfflineFiles(unittest.TestCase):
    def test_every_script_is_kept_for_offline(self):
        sw = open(os.path.join(NEXT, "sw.js"), encoding="utf-8").read()
        listed = set(re.findall(r'"(js/[^"]+\.js)"', sw))
        here = {os.path.relpath(os.path.join(d, f), NEXT).replace(os.sep, "/") for d, _, fs in os.walk(os.path.join(NEXT, "js")) for f in fs if f.endswith(".js")}
        self.assertEqual(sorted(here - listed), [])


if __name__ == "__main__":
    unittest.main()
