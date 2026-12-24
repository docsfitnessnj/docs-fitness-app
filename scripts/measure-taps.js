// Times every tap and BACK a member makes all day: from the finger lifting
// to the first painted frame that shows the next screen.
//
//   BASE_URL=http://localhost:8090/docs-fitness-app node scripts/measure-taps.js
//   ENGINE=webkit PLAYWRIGHT_PKG=<path> BASE_URL=... node scripts/measure-taps.js
//
// Both run at 4x CPU throttling. Chromium has a setting for it. WebKit has
// none, so its page process is held to a quarter of one core with a cgroup
// (Linux, root), and the slowdown really achieved is printed.
const fs = require('fs');
const path = require('path');
const { openAs, createBackend, docMessage, chatMessage, MEMBER, OTHER, DOC } = require('./verify-composer-and-menus');

const WEBKIT = process.env.ENGINE === 'webkit';
const RATE = Number(process.env.RATE || 4);
const ROUNDS = Number(process.env.ROUNDS || 5);
const BASE = process.env.BASE_URL || 'http://localhost:8090/docs-fitness-app';
const HEART = '\u2764\uFE0F';
const ago = (min) => new Date(Date.now() - min * 60000).toISOString();

// A gym that has been busy for a while.
function busyBackend() {
  const db = createBackend();
  const people = [MEMBER, OTHER, DOC];
  const names = { [MEMBER]: 'Test Member', [OTHER]: 'Other Member', [DOC]: 'Doc' };
  for (let i = 0; i < 60; i++) {
    const author = people[i % 3];
    db.posts.push({
      id: `post${i}`, title: `Morning session number ${i + 1}`, body: 'Five rounds with the 24, then carries down the hall. Best Tuesday in weeks, see you all tomorrow.',
      category: 'General', kind: i % 2 ? 'wod' : 'text', media_url: null, media_type: null,
      workout_title: 'The Gauntlet', workout_notes: 'Went up to the 24 for the last two rounds.', workout_results_line: 'RESULTS: 5 rounds',
      is_pb: i % 7 === 0, pinned: false, is_weekly_release: false, created_at: ago(30 + i * 90), edited_at: null, author_id: author,
      profiles: { display_name: names[author], avatar_url: null },
      community_comments: Array.from({ length: i % 6 }, (_, c) => ({
        id: `c${i}-${c}`, body: 'Great work today.', created_at: ago(20 + i * 90 - c), author_id: people[c % 3], media_url: null, edited_at: null,
        parent_comment_id: null, profiles: { display_name: names[people[c % 3]], avatar_url: null },
        community_comment_reactions: [{ emoji: HEART, author_id: OTHER }],
      })),
      community_reactions: [{ emoji: HEART, author_id: OTHER }, { emoji: HEART, author_id: DOC }],
    });
  }
  for (let i = 0; i < 300; i++) {
    db.group_chat_messages.push(chatMessage(`g${i}`, people[i % 3], `Group message number ${i + 1}, see everyone at six.`, 900 - i * 3));
    db.doc_messages.push(docMessage(`d${i}`, i % 2 ? DOC : MEMBER, `Direct message number ${i + 1}, thanks for the help.`, 900 - i * 3));
  }
  for (const user of [MEMBER, DOC]) {
    for (let i = 0; i < 40; i++) {
      db.notifications.push({ user_id: user, id: `n-${user}-${i}`, type: 'comment', title: 'New Comment', body: 'Other Member commented on your post.', url: 'community', created_at: ago(i * 200), read_at: ago(1) });
    }
  }
  // A few months of history: workouts repeated every week, and Deck cards.
  const log = { user_id: MEMBER, rounds: '', reps: null, time_taken: '', kettlebell_kg: null, media_url: null, media_type: null, is_pb: false, edited_at: null };
  for (let i = 0; i < 60; i++) {
    const at = ago(3000 + i * 2880);
    const [day, title] = [['mon', 'The Gauntlet'], ['tue', 'Iron Grip'], ['thu', 'Swing Set'], ['fri', 'The Grinder']][i % 4];
    db.wod_completions.push({ ...log, id: `w${i}`, day_key: day, workout_title: i % 3 ? title : `${title} ${i}`, date_label: `Week ${i}`, workout_timestamp: Date.parse(at), notes: `Used the 24. Attempt ${i}.`, completed_at: at });
    db.deck_completions.push({ ...log, id: `k${i}`, card_id: `${(i % 9) + 2}-heart`, notes: `Card notes ${i}.`, completed_at: at });
  }
  return db;
}

// Doc's Inbox with 40 conversations, not one, and badges that stay earned.
const fullInbox = (db, who) => async (page, json) => {
  const grants = [{ badge_id: 'day_one_doug', user_id: who, period_key: '', profiles: { display_name: 'Test Member' } }];
  // Nothing new to celebrate, or a celebration would sit over every tap.
  await page.route('**/rest/v1/badge_celebrations*', (route) => json(route, ['crew', 'founding_50', 'joker', 'cow_champ', 'on_fire', 'cow_killer', 'the_regular', 'day_one_doug', 'hundred_down', 'legacy', 'upstairs'].map((badge_id) => ({ badge_id }))));
  await page.route('**/rest/v1/badge_grants*', (route) => {
    if (route.request().method() === 'POST') grants.push(...[].concat(route.request().postDataJSON()).map((g) => ({ profiles: { display_name: 'Test Member' }, ...g })));
    return json(route, grants);
  });
  await page.route('**/rest/v1/rpc/doc_thread_summaries*', (route) => json(route, Array.from({ length: 40 }, (_, i) => ({
    member_id: i === 0 ? MEMBER : `${String(i).padStart(8, '0')}-9999-9999-9999-999999999999`, member_name: i === 0 ? 'Test Member' : `Member ${i}`,
    member_avatar_url: null, last_message_id: `x${i}`, last_text: db.doc_messages.at(-1).body, last_has_voice: false, last_media_type: null,
    last_sender_id: DOC, last_created_at: ago(5 + i), member_last_read_at: null, admin_last_read_at: null,
  }))));
};

const id = (v) => `[data-testid="${v}"]`;
const tab = (n) => `[role="tab"] >> nth=${n}`;

// Runs in the page. Times from the finger lifting to the first painted frame
// where every selector in `show` is on top on screen and none in `gone` is.
const watcher = () => {
  const onTop = (sel) => Array.from(document.querySelectorAll(sel)).some((el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1 || r.bottom < 0 || r.top > innerHeight) return false;
    const top = Math.max(r.top, 0);
    const bottom = Math.min(r.bottom, innerHeight);
    const hit = document.elementFromPoint(Math.min(r.left + r.width / 2, innerWidth - 2), (top + bottom) / 2);
    return !!hit && (el.contains(hit) || hit.contains(el));
  });
  window.__watch = ({ show, gone }) => new Promise((resolve) => {
    addEventListener('touchend', () => {
      const t0 = performance.now();
      const frame = () => {
        if (show.every(onTop) && !gone.some(onTop)) {
          // This frame paints right after this callback. Report once it has.
          const { port1, port2 } = new MessageChannel();
          port1.onmessage = () => resolve(performance.now() - t0);
          return port2.postMessage(0);
        }
        if (performance.now() - t0 > 8000) return resolve(null);
        requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    }, { capture: true, once: true });
  });
};

const HOME = '[data-testid="crew-card"], [data-testid="composer-bar"], [data-testid^="post-card-"]';
const WORKOUTS = id('this-week-card');
const COWS = `${id('cow-hero')}, ${id('cow-closed-no-challenge')}, ${id('cow-coming-this-week')}`;
const DECK = `${id('shuffle-deck-button')}, [data-testid^="browse-card-"]`;
const CHAT = '[data-testid^="group-chat-message-g"]';
const BUBBLE = '[data-testid^="message-bubble-"]';

const MEMBER_STEPS = [
  ['tab YOUR WORKOUTS', tab(1), [WORKOUTS]],
  ['open a workout', id('this-week-row-mon'), [id('week-day-detail-wod-title')]],
  ['open LOG RESULTS', 'text="LOG RESULTS"', [id('log-results-title')]],
  ['BACK from LOG RESULTS', id('close-log-results'), [id('week-day-detail-wod-title')], [id('log-results-title')]],
  ['BACK from a workout', id('docs-cows-back'), [WORKOUTS]],
  ["tab DOC'S COWS", tab(2), [COWS]],
  ['tab THE DECK', tab(3), [DECK]],
  ['BROWSE DECK', 'text="BROWSE DECK"', ['[data-testid^="browse-card-"]']],
  ['open a Deck of WODs card', '[data-testid^="browse-card-"] >> nth=1', [id('deck-card-close')]],
  ['BACK from a Deck of WODs card', id('deck-card-close'), ['[data-testid^="browse-card-"]'], [id('deck-card-close')]],
  ['tab COMMUNITY', tab(0), [HOME]],
  ['open a post', id('post-card-post5'), [id('close-post-detail'), id('post-detail-comment-input')]],
  ['BACK from a post', id('close-post-detail'), [HOME], [id('close-post-detail')]],
  ["open DOC'S GROUP CHAT", id('open-group-chat'), [CHAT, '#group-chat-input-field']],
  ["BACK from DOC'S GROUP CHAT", id('close-group-chat'), [HOME], [CHAT]],
  ['open the bell', id('open-notifications'), [id('close-notifications')]],
  ['BACK from the bell', id('close-notifications'), [HOME], [id('close-notifications')]],
  ['menu, for My Completed Workouts', id('open-sidebar'), [id('close-sidebar')]],
  ['open MY COMPLETED WORKOUTS', id('sidebar-workouts'), ['[data-testid^="my-workout-"]']],
  ['BACK from MY COMPLETED WORKOUTS', id('close-my-workouts'), [id('close-sidebar')], [id('close-my-workouts')]],
  ['BACK to COMMUNITY', id('close-sidebar'), [HOME], [id('close-sidebar')]],
];
const DOC_STEPS = [
  ['open the menu', id('open-sidebar'), [id('close-sidebar')]],
  ["open Doc's Inbox", id('sidebar-docs-inbox'), [id(`docs-inbox-thread-${MEMBER}`)]],
  ['open a conversation', id(`docs-inbox-thread-${MEMBER}`), [BUBBLE, '#message-draft-input']],
  ['BACK from a conversation', id('docs-inbox-thread-back'), [id(`docs-inbox-thread-${MEMBER}`)], [BUBBLE]],
  ["BACK from Doc's Inbox", id('close-docs-inbox'), [id('close-sidebar')], [id('close-docs-inbox')]],
  ['BACK from the menu', id('close-sidebar'), [HOME], [id('close-sidebar')]],
];

async function step(page, log, [name, tap, show, gone = []]) {
  const target = page.locator(tap).filter({ visible: true }).last();
  await target.scrollIntoViewIfNeeded();
  await page.waitForTimeout(350);
  const box = await target.boundingBox();
  const timing = page.evaluate((a) => window.__watch(a), { show, gone });
  await page.waitForTimeout(120);
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  const ms = await timing;
  if (ms === null) {
    await page.screenshot({ path: path.join(process.env.OUT || '/tmp', 'stuck.png') });
    throw new Error(`${name}: the next screen never showed`);
  }
  (log[name] ||= []).push(ms);
  await page.waitForTimeout(500);
}

const spin = () => {
  const t = performance.now();
  let x = 0;
  for (let i = 0; i < 6e7; i++) x = (x + i * 31) % 1000003;
  return performance.now() - t + x * 0;
};

async function slowDown(page) {
  await page.evaluate(spin);
  const free = await page.evaluate(spin);
  if (WEBKIT) {
    const group = `/sys/fs/cgroup/cpu/measure-taps-${process.pid}`;
    fs.mkdirSync(group, { recursive: true });
    fs.writeFileSync(`${group}/cpu.cfs_period_us`, '8000');
    fs.writeFileSync(`${group}/cpu.cfs_quota_us`, String(Math.round(8000 / RATE)));
    // Only this run's own browser, so two runs can go side by side.
    const mine = (p) => {
      for (let q = p; q > 1; q = Number(fs.readFileSync(`/proc/${q}/stat`, 'utf8').split(') ')[1].split(' ')[1])) if (q === process.pid) return true;
      return false;
    };
    const pids = fs.readdirSync('/proc').filter((p) => /^\d+$/.test(p) && (() => {
      try { return fs.readFileSync(`/proc/${p}/cmdline`, 'utf8').split('\0')[0].endsWith('WebProcess') && mine(Number(p)); } catch { return false; }
    })());
    for (const pid of pids) fs.writeFileSync(`${group}/cgroup.procs`, pid);
  } else {
    await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: RATE });
  }
  return (await page.evaluate(spin)) / free;
}

const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];

async function main() {
  const pw = require(process.env.PLAYWRIGHT_PKG || 'playwright');
  const only = process.env.ONLY;
  const rows = {};
  // Three separate sittings, so ONLY=tabs, ONLY=posts and ONLY=inbox can run side by side.
  for (const [part, who, steps] of [['tabs', MEMBER, MEMBER_STEPS.slice(0, 11)], ['posts', MEMBER, MEMBER_STEPS.slice(11)], ['inbox', DOC, DOC_STEPS]]) {
    if (only && only !== part) continue;
    const browser = WEBKIT ? await pw.webkit.launch() : await pw.chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
    const db = busyBackend();
    const { page } = await openAs(browser, db, who, BASE, { width: 390, height: 844 }, fullInbox(db, who));
    await page.waitForTimeout(2500);
    await page.evaluate(watcher);
    const slowdown = await slowDown(page);
    console.error(`${part}: running ${slowdown.toFixed(1)}x slower than normal`);
    for (let i = 0; i < ROUNDS; i++) for (const s of steps) await step(page, rows, s);
    await browser.close();
  }
  const table = Object.fromEntries(Object.entries(rows).map(([k, v]) => [k, { first: Math.round(v[0]), after: Math.round(median(v.slice(1))) }]));
  console.table(table);
  if (process.env.JSON_OUT) fs.writeFileSync(process.env.JSON_OUT, JSON.stringify(table, null, 1));
}

module.exports = { slowDown, busyBackend, fullInbox, watcher, step, MEMBER_STEPS, DOC_STEPS };
if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });
