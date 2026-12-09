"""Sync between devices through Google Drive, with a pretend Drive: two browsers (the Duo and the PC) share one sync
file. A card added on one shows on the other; edits and removals go across; the newer of two changes wins; a sign-in
that ran out pauses it, and says so.  Run: python -m unittest discover -s next/tests
"""
import json
import re
import unittest
from urllib.parse import urlparse, parse_qs

from test_next import site, sync_playwright


class FakeDrive:
    """Google Drive's files API, the few calls Card Vault makes."""
    def __init__(self):
        self.files, self.n, self.signed_out = {}, 0, False

    def handle(self, route, request):
        if self.signed_out:
            return route.fulfill(status=401, body="{}")
        u = urlparse(request.url)
        q = parse_qs(u.query)
        m = re.match(r"^/(upload/)?drive/v3/files/?([^/?]*)$", u.path)
        upload, fid = bool(m.group(1)), m.group(2)
        if request.method == "GET" and not fid:
            name = re.search(r"name = '([^']+)'", q.get("q", [""])[0]).group(1)
            return route.fulfill(json={"files": [{"id": i} for i, f in self.files.items() if f["name"] == name]})
        if request.method == "GET":
            if fid not in self.files:
                return route.fulfill(status=404, body="{}")
            if q.get("alt") == ["media"]:
                return route.fulfill(body=self.files[fid]["content"], content_type="application/json")
            return route.fulfill(json={"id": fid, "trashed": False})
        if request.method == "PATCH" and upload:
            self.files[fid]["content"] = request.post_data
            return route.fulfill(json={"id": fid})
        if request.method == "POST" and upload:
            body = request.post_data
            parts = [p for p in re.split(r"--cvn[a-z0-9]+(?:--)?", body) if p.strip()]
            meta = json.loads(parts[0].split("\r\n\r\n", 1)[1])
            content = parts[1].split("\r\n\r\n", 1)[1].rstrip("\r\n")
            self.n += 1
            fid = "f%d" % self.n
            self.files[fid] = {"name": meta["name"], "content": content}
            return route.fulfill(json={"id": fid})
        return route.fulfill(status=400, body="{}")

    def data(self):
        return json.loads(next(iter(self.files.values()))["content"])


SIGNED_IN = """localStorage.setItem('cardvault.v2.gdriveToken', JSON.stringify({token: 'tok', expiresAt: Date.now() + 36e5}));
localStorage.setItem('mtgv.sync', JSON.stringify({on: true}));"""
CARD = "{id: 'a', pid: 13, ed: '1st Edition', cond: 'NM', qty: 1, place: 'Box', stock: false, added: '2026-12-01'}"


@unittest.skipIf(sync_playwright is None, "Playwright isn't installed")
class Sync(unittest.TestCase):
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

    def device(self, drive, signed_in=True):
        ctx = self.browser.new_context(viewport={"width": 390, "height": 844})
        self.addCleanup(ctx.close)
        if signed_in:
            ctx.add_init_script(SIGNED_IN)
        ctx.route("https://www.googleapis.com/**", drive.handle)
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        self.addCleanup(lambda: self.assertEqual(errors, []))
        page.goto(self.url)
        page.wait_for_function("window.cvn && window.cvn.store.db.loaded && window.cvn.data.info.ready", timeout=15000)
        # (its sync on opening done before the next device opens: two devices' opening syncs at the same moment can
        # each write over the other's, which isn't what these tests are about)
        if signed_in:
            self.sync(page)
        return page

    def sync(self, page):
        page.evaluate("() => window.cvn.sync.syncNow()")

    def test_a_card_goes_across_and_comes_back_changed(self):
        drive = FakeDrive()
        duo, pc = self.device(drive), self.device(drive)
        duo.evaluate("() => { window.cvn.store.put('items', %s); }" % CARD)
        self.sync(duo)
        self.assertEqual([x["pid"] for x in drive.data()["stores"]["items"]], [13])
        self.sync(pc)
        self.assertEqual(pc.evaluate("window.cvn.store.db.items.map(x => [x.pid, x.qty, x.place])"), [[13, 1, "Box"]])
        # (the PC's screen shows it too)
        pc.wait_for_selector(".worth-value")
        # changed on the PC: two copies; the Duo learns it
        pc.evaluate("() => { const x = window.cvn.store.db.items[0]; window.cvn.store.put('items', Object.assign({}, x, {qty: 2})); }")
        self.sync(pc)
        self.sync(duo)
        self.assertEqual(duo.evaluate("window.cvn.store.db.items[0].qty"), 2)
        # removed on the Duo: gone from the PC
        duo.evaluate("() => { window.cvn.store.remove('items', 'a'); }")
        self.sync(duo)
        self.sync(pc)
        self.assertEqual(pc.evaluate("window.cvn.store.db.items.length"), 0)
        self.assertIn("On. Last synced", self.settings_text(pc))

    def test_both_change_the_newer_wins_and_nothing_is_lost(self):
        drive = FakeDrive()
        duo, pc = self.device(drive), self.device(drive)
        duo.evaluate("() => { window.cvn.store.put('items', %s); }" % CARD)
        self.sync(duo)
        self.sync(pc)
        # both change it before syncing; the PC's change is later
        duo.evaluate("() => { const x = window.cvn.store.db.items[0]; window.cvn.store.put('items', Object.assign({}, x, {cond: 'LP'})); }")
        pc.wait_for_timeout(20)
        pc.evaluate("() => { const x = window.cvn.store.db.items[0]; window.cvn.store.put('items', Object.assign({}, x, {cond: 'HP'})); }")
        # and each adds a card of its own
        duo.evaluate("() => { window.cvn.store.put('wants', {id: 'w1', pid: 11, target: null}); window.cvn.store.put('lists', {id: 'l1', kind: 'custom', name: 'Chibi cards', pids: [15], every: []}); }")
        pc.evaluate("() => { window.cvn.store.put('sales', {id: 's1', date: '2026-12-01', pid: 21, name: 'Other Card', qty: 1, price: 2, fees: 0.5, cost: null, channel: 'eBay'}); }")
        self.sync(duo)
        self.sync(pc)
        self.sync(duo)
        for page in (duo, pc):
            got = page.evaluate("[window.cvn.store.db.items[0].cond, window.cvn.store.db.wants.length, window.cvn.store.db.lists.length, window.cvn.store.db.sales.length]")
            self.assertEqual(got, ["HP", 1, 1, 1])

    def test_fees_go_across(self):
        drive = FakeDrive()
        duo, pc = self.device(drive), self.device(drive)
        duo.evaluate("() => { window.cvn.store.setSetting('fees', {pct: 10, flat: 0.5}); }")
        self.sync(duo)
        self.sync(pc)
        self.assertEqual(pc.evaluate("window.cvn.store.db.settings.fees"), {"pct": 10, "flat": 0.5})

    def test_wrong_photos_go_across(self):
        # (a TCGplayer photo marked as the wrong card's on the phone: not shown on the PC either; and undone the same way)
        drive = FakeDrive()
        duo, pc = self.device(drive), self.device(drive)
        duo.evaluate("() => { window.cvn.store.setSetting('wrongPhotos', [17, 12]); }")
        self.sync(duo)
        self.sync(pc)
        self.assertEqual(pc.evaluate("window.cvn.store.db.settings.wrongPhotos"), [17, 12])
        pc.evaluate("() => { window.cvn.store.setSetting('wrongPhotos', [17]); }")
        self.sync(pc)
        self.sync(duo)
        self.assertEqual(duo.evaluate("window.cvn.store.db.settings.wrongPhotos"), [17])

    def test_a_change_during_a_sync_goes_across_before_sync_now_is_done(self):
        # (a change made while a sync is uploading: Sync now, asked then, waits for the sync after it, which takes it)
        drive = FakeDrive()
        duo = self.device(drive)
        duo.evaluate("""async () => {
          const real = window.fetch;
          let then = null;
          window.fetch = (url, opts) => {
            if (!then && String(url).includes('/upload/')) { window.cvn.store.setSetting('fees', {pct: 12, flat: 0}); then = window.cvn.sync.syncNow(); }
            return real(url, opts);
          };
          window.cvn.store.put('items', %s);
          await window.cvn.sync.syncNow();
          await then;
        }""" % CARD)
        self.assertEqual(drive.data()["settings"]["fees"], {"pct": 12, "flat": 0})

    def test_signed_out_pauses_and_says_so(self):
        drive = FakeDrive()
        duo = self.device(drive)
        drive.signed_out = True
        duo.evaluate("() => { window.cvn.store.put('items', %s); }" % CARD)
        self.sync(duo)
        duo.wait_for_selector("text=Sync paused")
        self.assertIn("Paused", self.settings_text(duo))
        self.assertIn("Sign in again", duo.inner_text("#main"))
        # (the card is still here)
        self.assertEqual(duo.evaluate("window.cvn.store.db.items.length"), 1)

    def test_off_until_turned_on(self):
        drive = FakeDrive()
        page = self.device(drive, signed_in=False)
        page.evaluate("() => { window.cvn.store.put('items', %s); }" % CARD)
        self.sync(page)
        self.assertEqual(drive.files, {})
        self.assertIn("Turn on sync with Google Drive", self.settings_text(page))

    def test_merge(self):
        drive = FakeDrive()
        page = self.device(drive, signed_in=False)
        m = page.evaluate("""() => window.cvn.sync.merge(
            [{id: 'a', mod: 5, v: 'mine'}, {id: 'b', mod: 1, v: 'mine'}, {id: 'c', mod: 3}, {id: 'old', gone: true, mod: 1}],
            [{id: 'a', mod: 4, v: 'theirs'}, {id: 'b', mod: 2, v: 'theirs'}, {id: 'd', mod: 9}])""")
        self.assertEqual(sorted((r["id"], r.get("v")) for r in m["all"]), [("a", "mine"), ("b", "theirs"), ("c", None), ("d", None)])
        self.assertEqual(sorted(r["id"] for r in m["toHere"]), ["b", "d"])
        self.assertTrue(m["toThere"])

    def test_signing_in_in_this_window_comes_back_here(self):
        # (no separate sign-in window allowed: Google sends you to the shared sign-in page, which brings you back)
        ctx = self.browser.new_context()
        self.addCleanup(ctx.close)
        page = ctx.new_page()
        root = self.url.rsplit("next/", 1)[0]
        page.goto(self.url)
        page.evaluate("""() => { localStorage.setItem('cardvault.v2.gdriveState', 'abc'); localStorage.setItem('cardvault.v2.gdrivePending', 'resume');
            localStorage.setItem('cardvault.v2.gdriveReturn', 'next/'); }""")
        page.goto(root + "oauth.html#access_token=tok&expires_in=3600&state=abc")
        page.wait_for_url(self.url)
        self.assertEqual(page.evaluate("JSON.parse(localStorage.getItem('cardvault.v2.gdriveToken')).token"), "tok")
        self.assertIsNone(page.evaluate("localStorage.getItem('cardvault.v2.gdriveReturn')"))
        # (and the first Card Vault's own sign-ins still go back to it)
        page.evaluate("() => { localStorage.setItem('cardvault.v2.gdriveState', 'def'); localStorage.setItem('cardvault.v2.gdrivePending', 'resume'); }")
        page.goto(root + "oauth.html#access_token=tok2&expires_in=3600&state=def")
        page.wait_for_url(root)

    def settings_text(self, page):
        page.evaluate("location.hash = '#/settings'")
        page.wait_for_selector("text=Sync between your devices")
        return page.inner_text("#main")


if __name__ == "__main__":
    unittest.main()
