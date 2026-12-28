// Times the first taps after a member signs in, reloads the app, or comes
// back to it: from the finger lifting to the first painted frame that shows
// the next screen. Every tap is the first one of its own visit.
//
//   ENGINE=webkit PLAYWRIGHT_PKG=<path> BASE_URL=... ONLY=signin|reload|resume|idle node scripts/measure-resume.js
//
// Two numbers each: when the next screen is there and the app is free to draw
// it, and when it is painted. WebKit here has no graphics chip, so painting is
// done by the same quarter of a core and takes far longer than on a phone.
// ONLY=idle is the same taps with nothing going on, for comparison.
//
// 4x slowdown and the busy gym's data come from measure-taps.js. Replies take
// 100 to 500 ms, as on a phone, because it is their arriving one after another
// that makes the app busy. WAIT is how long after the screen shows to tap.
const fs = require('fs');
const { openAs, MEMBER } = require('./verify-composer-and-menus');
const { slowDown, busyBackend, fullInbox } = require('./measure-taps');

const BASE = process.env.BASE_URL || 'http://localhost:8090/docs-fitness-app';
const WAIT = Number(process.env.WAIT || 1000);
const ROUNDS = Number(process.env.ROUNDS || 1);
const id = (v) => `[data-testid="${v}"]`;
const TAPS = {
  hamburger: [id('open-sidebar'), id('close-sidebar')],
  'a tab': ['[role="tab"] >> nth=1', id('this-week-card')],
  'the bell': [id('open-notifications'), id('close-notifications')],
  search: [id('open-search'), id('search-back')],
  'LOG IT. POST IT.': [id('composer-bar'), id('compose-close')],
};

// In the page: slow replies, a clock that can be moved on, a stand in for
// leaving and coming back, and a count of how long the page was ever stuck.
const inPage = () => {
  const real = window.fetch.bind(window);
  let n = 0;
  window.fetch = async (...a) => {
    const wait = 100 + ((n++ * 137) % 400);
    const reply = await real(...a);
    await new Promise((r) => setTimeout(r, wait));
    return reply;
  };
  const now = Date.now.bind(Date);
  window.__ahead = 0;
  Date.now = () => now() + window.__ahead;
  let state = 'visible';
  Object.defineProperty(document, 'visibilityState', { get: () => state });
  Object.defineProperty(document, 'hidden', { get: () => state === 'hidden' });
  window.__show = (next) => {
    state = next;
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
  };
  window.__stuck = [];
  let last = performance.now();
  const beat = () => {
    const t = performance.now();
    if (t - last > 50) window.__stuck.push(Math.round(t - last));
    last = t;
    setTimeout(beat, 0);
  };
  beat();
  // Resolves with the real times `sel` was there, on top, and then painted.
  window.__shows = (sel) => new Promise((resolve) => {
    const there = () => {
      const el = document.querySelector(sel);
      const r = el && el.getBoundingClientRect();
      const hit = r && r.width && document.elementFromPoint(Math.min(Math.max(r.left + r.width / 2, 1), innerWidth - 2), Math.min(Math.max(r.top + Math.min(r.height / 2, 60), 1), innerHeight - 2));
      return hit && (el.contains(hit) || hit.contains(el));
    };
    // The moment the page changes, not a timer: a timer can come after painting.
    const look = () => {
      if (!there()) return;
      watch.disconnect();
      clearTimeout(giveUp);
      const ready = now();
      requestAnimationFrame(() => {
        const { port1, port2 } = new MessageChannel();
        port1.onmessage = () => resolve({ ready, painted: now() });
        port2.postMessage(0);
      });
    };
    const watch = new MutationObserver(look);
    let giveUp;
    addEventListener('touchend', () => {
      giveUp = setTimeout(() => { watch.disconnect(); resolve(null); }, 6000);
      watch.observe(document.body, { subtree: true, childList: true, attributes: true });
    }, { capture: true, once: true });
  });
};

async function visit(browser, scenario, name) {
  const [tap, shows] = TAPS[name];
  const db = busyBackend();
  // The same answer every time, as from a real server.
  db.profile = { tour_completed_at: '2026-11-01T12:00:00Z' };
  db.subscription = { current_period_end: '2027-01-20T12:00:00Z' };
  db.posts.slice(0, 4).forEach((p, i) => Object.assign(p, { media_url: `https://qooezwnskaqvmquydijg.supabase.co/storage/v1/object/public/community-media/${i}.jpg`, media_type: 'image', pinned: i < 2 }));
  const signIn = scenario === 'signin';
  const { page, context } = await openAs(browser, db, signIn ? null : MEMBER, BASE, { width: 390, height: 844 }, async (p, json) => {
    await fullInbox(db, MEMBER)(p, json);
    if (signIn) {
      const user = { id: MEMBER, email: 'member@example.com', aud: 'authenticated', role: 'authenticated' };
      await p.route('**/auth/v1/token*', (r) => json(r, { access_token: 't', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'r', user }));
    }
    await p.addInitScript(inPage);
  });
  const target = page.locator(tap).filter({ visible: true }).last();
  let slow;
  if (signIn) {
    await page.getByTestId('about-sign-in-upper').click();
    await page.getByTestId('sign-in-email').fill('member@example.com');
    await page.getByTestId('sign-in-password').fill('secret12');
    slow = await slowDown(page);
    await page.getByTestId('sign-in-submit').click();
  } else {
    if (scenario !== 'reload') await page.waitForTimeout(5000);
    slow = await slowDown(page);
    // Not page.reload(): a plain file server knows no address but the first.
    if (scenario === 'reload') await page.goto(`${BASE}/?again`, { waitUntil: 'commit' });
    else if (scenario === 'resume') {
      await page.evaluate(() => { window.__show('hidden'); window.__ahead += 300000; });
      await page.waitForTimeout(300);
      await page.evaluate(() => { window.__stuck.length = 0; window.__show('visible'); });
    }
  }
  await target.waitFor({ timeout: 20000 });
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0))));
  const box = await target.boundingBox();
  const shown = page.evaluate((s) => window.__shows(s), shows);
  await new Promise((r) => setTimeout(r, WAIT));
  const at = Date.now();
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  const seen = await shown;
  const stuck = await page.evaluate(() => window.__stuck.sort((a, b) => b - a).slice(0, 5));
  await context.close();
  return { ...(seen ? { ready: seen.ready - at, painted: seen.painted - at } : { ready: 'SWALLOWED' }), stuck, slow: Math.round(slow * 10) / 10 };
}

async function main() {
  const pw = require(process.env.PLAYWRIGHT_PKG || 'playwright');
  const out = {};
  for (const scenario of ['signin', 'reload', 'resume', 'idle']) {
    if (process.env.ONLY && process.env.ONLY !== scenario) continue;
    for (const name of Object.keys(TAPS)) {
      if (process.env.TAP && process.env.TAP !== name) continue;
      for (let i = 0; i < ROUNDS; i++) {
        // Its own browser each time: the slowdown holds one page process.
        const browser = process.env.ENGINE === 'webkit' ? await pw.webkit.launch() : await pw.chromium.launch();
        const r = await visit(browser, scenario, name);
        await browser.close();
        (out[`${scenario}: ${name}`] ||= []).push(r);
        console.log(scenario, name, JSON.stringify(r));
      }
    }
  }
  if (process.env.JSON_OUT) fs.writeFileSync(process.env.JSON_OUT, JSON.stringify(out));
}
main().catch((e) => { console.error(e); process.exit(1); });
