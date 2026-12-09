"""Signing back in to Google by itself: Google's sign-in lasts an hour, and when it has run out (or nearly) Card Vault
goes to Google and straight back (prompt=none), then syncs, back on the screen you were on. Not while something's open
or half done; not offline; not when turned off; and after Google says no, it leaves it to "Sign in again" for a while.
With a pretend Google (yes, no, or no answer) and a pretend Drive.  Run: python -m unittest discover -s next/tests
"""
import base64
import json
import time
import unittest
from urllib.parse import urlparse, parse_qs

from test_next import site, sync_playwright
from test_sync import FakeDrive

ACCOUNT = "109876543210987654321"   # (Google's own number for an account: no name or email)
OTHER = {"id": "other", "pid": 13, "ed": "1st Edition", "cond": "NM", "qty": 2, "place": "Binder", "stock": False, "added": "2026-12-02", "mod": 1764700000000}


class FakeGoogle:
    """Google's sign-in page: straight back to Card Vault's sign-in page with a new sign-in ("yes"), with "no", or never."""
    def __init__(self, answer="yes"):
        self.answer, self.calls, self.hanging, self.nonce = answer, [], [], None

    def handle(self, route, request):
        q = {k: v[0] for k, v in parse_qs(urlparse(request.url).query).items()}
        self.calls.append(q)
        if self.answer == "never":
            self.hanging.append(route)   # (left hanging: Google doesn't answer)
            return
        frag = ("access_token=new&token_type=Bearer&expires_in=3599&scope=x" if self.answer == "yes" else "error=login_required") + "&state=" + q["state"]
        if self.answer == "yes" and "nonce" in q:   # (asked which account it is: a signed answer saying so)
            part = lambda d: base64.urlsafe_b64encode(json.dumps(d).encode()).decode().rstrip("=")
            frag += "&id_token=" + ".".join([part({"alg": "RS256"}), part({"sub": ACCOUNT, "nonce": self.nonce or q["nonce"], "aud": q["client_id"]}), "sig"])
        route.fulfill(content_type="text/html", body="<script>location.replace(%s)</script>" % json.dumps(q["redirect_uri"] + "#" + frag))


class Drive(FakeDrive):
    """The pretend Drive, with the other device's sync file already there; it notes which sign-in each call used."""
    def __init__(self):
        super().__init__()
        self.n, self.tokens = 1, []
        self.files["f1"] = {"name": "Card Vault sync.json", "content": json.dumps(
            {"format": 1, "app": "Card Vault (new)", "saved": "2026-12-02T00:00:00Z", "stores": {"items": [OTHER]}, "settings": {}})}

    def handle(self, route, request):
        self.tokens.append(request.headers.get("authorization", ""))
        return super().handle(route, request)


def seed(left_ms, auto=True, account=None):
    """localStorage as Card Vault left it (once: not again on the way back): synced before, a sign-in with left_ms to go."""
    return """if (!localStorage.getItem('seeded')) {
      localStorage.setItem('seeded', '1');
      localStorage.setItem('cardvault.v2.gdriveToken', JSON.stringify({token: 'old', expiresAt: Date.now() + %d}));
      localStorage.setItem('mtgv.sync', JSON.stringify({on: true, fileId: 'f1', last: '2026-12-02T00:00:00.000Z'}));
      %s
      %s
    }""" % (left_ms, "" if auto else "localStorage.setItem('mtgv.autoSignIn', 'false');",
           "localStorage.setItem('cardvault.v2.gdriveAccount', '%s');" % account if account else "")


@unittest.skipIf(sync_playwright is None, "Playwright isn't installed")
class QuietSignIn(unittest.TestCase):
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

    def device(self, left_ms, answer="yes", hash="", auto=True, online=True, clock=False, account=None):
        self.drive, self.google = Drive(), FakeGoogle(answer)
        ctx = self.browser.new_context(viewport={"width": 390, "height": 844})
        self.addCleanup(ctx.close)
        ctx.add_init_script(seed(left_ms, auto, account))
        ctx.route("https://www.googleapis.com/**", self.drive.handle)
        ctx.route("https://accounts.google.com/**", self.google.handle)
        ctx.route("https://www.google.com/generate_204", lambda r: r.fulfill(status=204, body="") if online else r.abort())
        page = ctx.new_page()
        if clock:
            page.clock.install()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        self.addCleanup(lambda: self.assertEqual(errors, []))
        page.goto(self.url + hash)
        return page

    def settle(self, page, timeout=20000):
        """Card Vault open (wherever it ended up) and its data loaded."""
        end = time.time() + timeout / 1000
        while True:
            try:
                page.wait_for_function("window.cvn && window.cvn.store.db.loaded && window.cvn.data.info.ready", timeout=timeout)
                return
            except Exception:
                if time.time() > end:
                    raise
                page.wait_for_timeout(200)   # (on its way to Google and back)

    def wait_calls(self, page, n, timeout=15):
        end = time.time() + timeout
        while len(self.google.calls) < n:
            self.assertLess(time.time(), end, "Card Vault didn't go to Google")
            page.wait_for_timeout(100)

    def token(self, page):
        return page.evaluate("(JSON.parse(localStorage.getItem('cardvault.v2.gdriveToken') || '{}')).token")

    def synced(self, page):
        page.wait_for_function("window.cvn.store.db.items.some(x => x.id === 'other') && window.cvn.sync.useSync && document.querySelector('#main')", timeout=15000)

    def settings_text(self, page):
        page.evaluate("location.hash = '#/settings'")
        page.wait_for_selector("text=Sync between your devices")
        return page.inner_text("#main")

    def test_opening_after_the_hour_signs_back_in_and_syncs(self):
        page = self.device(-60000, hash="#/sets")
        self.wait_calls(page, 1)
        page.wait_for_url(self.url + "#/sets", timeout=15000)                 # (back on the screen you were on)
        self.settle(page)
        self.synced(page)
        self.assertEqual(self.token(page), "new")
        q = self.google.calls[0]
        self.assertEqual(q["prompt"], "none")                                   # (nothing shown, nothing to tap)
        self.assertEqual(q["response_type"], "token")
        self.assertEqual(q["scope"], "https://www.googleapis.com/auth/drive.file")
        self.assertTrue(q["redirect_uri"].endswith("/oauth.html"), q["redirect_uri"])
        self.assertNotIn("login_hint", q)                                       # (nothing about you in the address)
        self.assertEqual(set(q), {"client_id", "redirect_uri", "response_type", "scope", "include_granted_scopes", "state", "prompt"})
        self.assertTrue(self.drive.tokens and all(t == "Bearer new" for t in self.drive.tokens), self.drive.tokens)
        self.assertEqual(len(self.google.calls), 1)
        # (the trip's notes cleared: the next sign-in in a window of its own closes as it should)
        self.assertIsNone(page.evaluate("localStorage.getItem('cardvault.v2.gdrivePending')"))
        self.assertIsNone(page.evaluate("localStorage.getItem('cardvault.v2.gdriveReturn')"))
        self.assertIn("renews it by itself", self.settings_text(page))

    def test_which_account_when_signed_in_to_more_than_one(self):
        # signing in asks which Google account it is (Google's number for it), kept for the quiet sign-in
        page = self.device(-60000, auto=False)
        self.settle(page)
        page.evaluate("location.hash = '#/settings'")
        with page.context.expect_page() as popup:
            page.locator("button", has_text="Sign in again").click()
        popup.value.wait_for_event("close", timeout=15000)
        page.wait_for_function("(JSON.parse(localStorage.getItem('cardvault.v2.gdriveToken') || '{}')).token === 'new'", timeout=15000)
        q = self.google.calls[0]
        self.assertEqual(q["response_type"], "token id_token")
        self.assertEqual(q["scope"].split(), ["https://www.googleapis.com/auth/drive.file", "openid"])   # (not email or profile)
        self.assertNotIn("prompt", q)
        self.assertTrue(q["nonce"])
        self.assertEqual(page.evaluate("localStorage.getItem('cardvault.v2.gdriveAccount')"), ACCOUNT)
        self.assertIsNone(page.evaluate("localStorage.getItem('cardvault.v2.gdriveNonce')"))
        self.synced(page)
        # the quiet sign-in then says which account to use
        page = self.device(-60000, account=ACCOUNT)
        self.wait_calls(page, 1)
        self.settle(page)
        q = self.google.calls[0]
        self.assertEqual(q["login_hint"], ACCOUNT)
        self.assertEqual(q["response_type"], "token")
        self.assertEqual(q["scope"], "https://www.googleapis.com/auth/drive.file")
        self.assertNotIn("nonce", q)
        # an answer to some other sign-in (not this one's nonce): its account isn't kept
        page = self.device(-60000, auto=False)
        self.google.nonce = "someone-elses"
        self.settle(page)
        page.evaluate("location.hash = '#/settings'")
        with page.context.expect_page() as popup:
            page.locator("button", has_text="Sign in again").click()
        popup.value.wait_for_event("close", timeout=15000)
        page.wait_for_function("(JSON.parse(localStorage.getItem('cardvault.v2.gdriveToken') || '{}')).token === 'new'", timeout=15000)
        self.assertIsNone(page.evaluate("localStorage.getItem('cardvault.v2.gdriveAccount')"))
        # turning sync off forgets it
        page.evaluate("localStorage.setItem('cardvault.v2.gdriveAccount', '%s')" % ACCOUNT)
        page.locator("button", has_text="Turn off sync").click()
        self.assertIsNone(page.evaluate("localStorage.getItem('cardvault.v2.gdriveAccount')"))

    def test_nearly_run_out_renews_early_but_not_with_time_to_spare(self):
        page = self.device(5 * 60000)
        self.wait_calls(page, 1)
        self.settle(page)
        page.wait_for_function("(JSON.parse(localStorage.getItem('cardvault.v2.gdriveToken') || '{}')).token === 'new'", timeout=15000)
        self.synced(page)
        page = self.device(30 * 60000)
        self.settle(page)
        self.synced(page)
        page.wait_for_timeout(1500)
        self.assertEqual(self.google.calls, [])
        self.assertEqual(self.token(page), "old")

    def test_google_says_no_then_sign_in_again(self):
        page = self.device(-60000, answer="no")
        self.wait_calls(page, 1)
        # (back from Google: the trip's note cleared by the page that came back, and the "no" written down)
        end = time.time() + 15
        while True:
            try:
                if page.evaluate("!localStorage.getItem('cardvault.v2.gdrivePending') && (JSON.parse(localStorage.getItem('cardvault.v2.gdriveSilent') || '{}').failedAt || 0) > 0"):
                    break
            except Exception:
                pass   # (between pages)
            self.assertLess(time.time(), end, "didn't come back from Google")
            page.wait_for_timeout(100)
        page.wait_for_url(self.url, timeout=15000)
        self.settle(page)
        page.wait_for_selector("text=Sync paused")
        page.wait_for_timeout(2000)
        self.assertEqual(len(self.google.calls), 1)                             # (no going round and round)
        self.assertGreater(page.evaluate("JSON.parse(localStorage.getItem('cardvault.v2.gdriveSilent')).failedAt"), 0)
        text = self.settings_text(page)
        self.assertIn("Google wants you to sign in again yourself", text)
        self.assertIn("Sign in again", text)
        # opened again (even some minutes later): still left to "Sign in again"
        page.evaluate("() => { const s = JSON.parse(localStorage.getItem('cardvault.v2.gdriveSilent')); s.at = Date.now() - 600000; localStorage.setItem('cardvault.v2.gdriveSilent', JSON.stringify(s)); }")
        page.reload()
        self.settle(page)
        page.wait_for_timeout(2000)
        self.assertEqual(len(self.google.calls), 1)

    def test_turned_off_offline_or_no_answer_stays_put(self):
        page = self.device(-60000, auto=False)
        self.settle(page)
        page.wait_for_selector("text=Sync paused")
        text = self.settings_text(page)
        self.assertIn("sign in again to carry on", text)
        self.assertFalse(page.locator("label.check input").is_checked())
        page.locator("label.check input").check()
        self.assertTrue(page.evaluate("window.cvn.sync.autoSignIn()"))
        self.assertEqual(self.google.calls, [])
        # offline (Google can't be reached): no going
        page = self.device(-60000, online=False)
        self.settle(page)
        page.wait_for_selector("text=Sync paused")
        page.wait_for_timeout(1500)
        self.assertEqual(self.google.calls, [])
        # Google doesn't answer: after a few seconds, carries on here
        page = self.device(-60000, answer="never", hash="#/sets")
        self.wait_calls(page, 1)
        started = time.time()
        self.assertFalse(page.evaluate("!!document.querySelector('.leaving')"))   # (the cover's gone again...)
        self.assertGreater(time.time() - started, 5)                               # (...after waiting a few seconds)
        for r in self.google.hanging:
            try:
                r.abort()
            except Exception:
                pass
        self.settle(page)
        self.assertTrue(page.url.endswith("/next/#/sets"), page.url)
        page.wait_for_selector("text=Master sets")

    def test_coming_back_waits_until_nothing_is_open(self):
        page = self.device(60 * 60000)
        self.settle(page)
        self.synced(page)
        page.evaluate("() => window.cvn.store.put('lists', {id: 'cori', kind: 'custom', name: 'Favourites', pids: [13], added: '2026-12-01'})")
        page.evaluate("location.hash = '#/set/cori'")
        page.wait_for_selector(".pocket")
        page.wait_for_timeout(3200)                                                # (the change saved and sent)
        page.evaluate("() => { const t = JSON.parse(localStorage.getItem('cardvault.v2.gdriveToken')); t.expiresAt = Date.now() - 1000; localStorage.setItem('cardvault.v2.gdriveToken', JSON.stringify(t)); }")
        page.click("[aria-label='Binder layout']")
        page.wait_for_selector(".sheet")
        come_back = "() => document.dispatchEvent(new Event('visibilitychange'))"
        page.evaluate(come_back)
        page.wait_for_timeout(2500)
        self.assertEqual(self.google.calls, [])                                    # (a sheet is open: it waits)
        page.locator(".sheet [aria-label='Close']").click()
        page.evaluate(come_back)
        self.wait_calls(page, 1)
        page.wait_for_url(self.url + "#/set/cori", timeout=15000)
        self.settle(page)
        page.wait_for_function("(JSON.parse(localStorage.getItem('cardvault.v2.gdriveToken') || '{}')).token === 'new'", timeout=15000)
        page.wait_for_selector(".pocket")

    def test_back_where_you_had_scrolled_to(self):
        page = self.device(60 * 60000)
        self.settle(page)
        page.evaluate("() => window.cvn.store.put('items', Array.from({length: 90}, (_, i) => ({id: 'x' + i, pid: 13, ed: '', cond: 'NM', qty: 1, place: '', stock: false, added: '2026-12-01'})))")
        page.wait_for_timeout(3500)
        page.evaluate("scrollTo(0, 1800)")
        page.wait_for_function("Math.abs(scrollY - 1800) < 2")
        page.evaluate("() => { const t = JSON.parse(localStorage.getItem('cardvault.v2.gdriveToken')); t.expiresAt = Date.now() - 1000; localStorage.setItem('cardvault.v2.gdriveToken', JSON.stringify(t)); }")
        page.evaluate("() => document.dispatchEvent(new Event('visibilitychange'))")
        self.wait_calls(page, 1)
        self.settle(page)
        page.wait_for_function("(JSON.parse(localStorage.getItem('cardvault.v2.gdriveToken') || '{}')).token === 'new'", timeout=15000)
        page.wait_for_timeout(2500)
        self.assertLess(abs(page.evaluate("scrollY") - 1800), 2)

    def test_a_change_waiting_goes_once_left_a_minute(self):
        page = self.device(60 * 60000, clock=True)
        self.settle(page)
        self.synced(page)
        page.evaluate("() => { const t = JSON.parse(localStorage.getItem('cardvault.v2.gdriveToken')); t.expiresAt = Date.now() - 1000; localStorage.setItem('cardvault.v2.gdriveToken', JSON.stringify(t)); }")
        page.evaluate("() => window.cvn.store.put('items', {id: 'mine', pid: 13, ed: '', cond: 'NM', qty: 1, place: '', stock: false, added: '2026-12-03'})")
        page.clock.fast_forward(4000)
        page.wait_for_selector("text=Sync paused")
        self.assertEqual(self.google.calls, [])
        page.clock.fast_forward("01:15")
        self.wait_calls(page, 1)
        self.settle(page)
        page.wait_for_function("(JSON.parse(localStorage.getItem('cardvault.v2.gdriveToken') || '{}')).token === 'new'", timeout=15000)
        # (back: the waiting change goes across)
        end = time.time() + 15
        while "mine" not in [r["id"] for r in self.drive.data()["stores"]["items"]]:
            self.assertLess(time.time(), end, "the change didn't go across")
            page.wait_for_timeout(200)


if __name__ == "__main__":
    unittest.main()
