// CHECKPOINT 8 TUNE UP 14 -- items 1, 2, 3 and 5: three dot menus,
// reactions and timestamps in Message Doc and Doc's Inbox, and composers
// that never move the content above them on a plain keystroke.
//
// Self contained so it can run by itself in about a minute:
//   BASE_URL=http://localhost:8090/docs-fitness-app node scripts/verify-composer-and-menus.js [name filter]
// The main standalone suite also calls run() from here.
const path = require('path');

const PROJECT_REF = 'qooezwnskaqvmquydijg';
const MEMBER = '99999999-9999-9999-9999-999999999999';
const OTHER = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const DOC = 'dddddddd-dddd-dddd-dddd-dddddddddddd';
const NAMES = { [MEMBER]: 'Test Member', [OTHER]: 'Other Member', [DOC]: 'Doc' };
const SIZES = [
  ['375x667', { width: 375, height: 667 }],
  ['430x932', { width: 430, height: 932 }],
];
const HEART = '\u2764\uFE0F';
const LONG_REPLY = 'This reply is long enough to wrap onto a second line and then a third line of the box.';

const ago = (min) => new Date(Date.now() - min * 60000).toISOString();
const eq = (url, key) => (url.searchParams.get(key) || '').replace(/^eq\./, '') || null;

function createBackend() {
  return { doc_messages: [], doc_message_cheers: [], group_chat_messages: [], group_chat_cheers: [], posts: [] };
}

function docMessage(id, sender, body, min) {
  return {
    id, member_id: MEMBER, sender_id: sender, body, media_url: null, media_type: null,
    voice_url: null, voice_duration_ms: null, created_at: ago(min), edited_at: null,
  };
}

function chatMessage(id, sender, body, min) {
  return {
    id, sender_id: sender, body, media_url: null, media_type: null, thumbnail_url: null,
    media_width: null, media_height: null, created_at: ago(min), deleted: false, edited_at: null,
    profiles: { display_name: NAMES[sender], avatar_url: null },
  };
}

// One in-memory backend shared by every page, so two signed in accounts in
// two browser contexts genuinely see each other's writes.
async function openAs(browser, db, userId, base, viewport) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  const json = (route, body, status = 200, headers) =>
    route.fulfill({ status, contentType: 'application/json', headers, body: JSON.stringify(body) });
  const user = { id: userId, email: 'member@example.com', aud: 'authenticated', role: 'authenticated' };

  await page.route('**/auth/v1/**', (route) => json(route, user));
  await page.route('**/rest/v1/**', (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const table = url.pathname.split('/').pop();
    const method = req.method();
    let body = {};
    try { body = JSON.parse(req.postData() || '{}'); } catch {}

    if (table === 'profiles') {
      const id = eq(url, 'id') || userId;
      return json(route, [{
        id, display_name: NAMES[id] || 'Test Member', instagram_handle: '', favorite_quote: '', avatar_url: null,
        how_train: 'boathouse', is_admin: id === DOC, show_tomorrows_workout: true,
        tour_completed_at: ago(43200), group_chat_muted: false,
      }]);
    }
    if (table === 'subscriptions') {
      return json(route, [{ user_id: userId, plan: 'in_person_monthly', status: 'active', current_period_end: ago(-30000), trial_end: null, cancel_at_period_end: false }]);
    }
    if (table === 'doc_thread_summaries') {
      const last = db.doc_messages[db.doc_messages.length - 1];
      return json(route, last ? [{
        member_id: MEMBER, member_name: NAMES[MEMBER], member_avatar_url: null, last_message_id: last.id,
        last_text: last.body, last_has_voice: false, last_media_type: null, last_sender_id: last.sender_id,
        last_created_at: last.created_at, member_last_read_at: null, admin_last_read_at: null,
      }] : []);
    }
    if (table === 'community_posts') return json(route, db.posts);
    if (table === 'next_scheduled_release_at') return json(route, null);

    if (table === 'doc_message_cheers' || table === 'group_chat_cheers') {
      if (method === 'POST') {
        db[table].push(body);
        return json(route, [body], 201);
      }
      if (method === 'DELETE') {
        db[table] = db[table].filter((c) => !(c.message_id === eq(url, 'message_id') && c.member_id === eq(url, 'member_id') && c.emoji === eq(url, 'emoji')));
        return json(route, []);
      }
      return json(route, db[table]);
    }
    if (table === 'doc_messages' || table === 'group_chat_messages') {
      const cheers = table === 'doc_messages' ? 'doc_message_cheers' : 'group_chat_cheers';
      const live = (r) => ({ ...r, [cheers]: db[cheers].filter((c) => c.message_id === r.id) });
      if (method === 'POST') {
        const row = { ...(table === 'doc_messages' ? docMessage('', userId, '', 0) : chatMessage('', userId, '', 0)), ...body, id: `live-${Date.now()}-${Math.random()}` };
        db[table].push(row);
        return json(route, live(row), 201);
      }
      const id = eq(url, 'id');
      if (method === 'PATCH') {
        const row = db[table].find((r) => r.id === id);
        if (row) Object.assign(row, body, body.body !== undefined ? { edited_at: ago(0) } : {});
        return json(route, row ? [live(row)] : []);
      }
      if (method === 'DELETE') {
        db[table] = db[table].filter((r) => r.id !== id);
        return json(route, []);
      }
      let rows = db[table].filter((r) => !r.deleted);
      for (const v of url.searchParams.getAll('created_at')) {
        const t = new Date(v.slice(3)).getTime();
        rows = rows.filter((r) => (v.startsWith('gt.') ? new Date(r.created_at) > t : new Date(r.created_at) < t));
      }
      rows.sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
      if (method === 'HEAD') return route.fulfill({ status: 200, headers: { 'content-range': `*/${rows.length}` }, body: '' });
      if ((url.searchParams.get('order') || '').includes('desc')) rows.reverse();
      const limit = Number(url.searchParams.get('limit'));
      if (limit) rows = rows.slice(0, limit);
      return json(route, rows.map(live));
    }
    return json(route, []);
  });
  await page.routeWebSocket(/realtime/, (ws) => ws.close());
  await page.addInitScript(({ ref, u }) => {
    localStorage.setItem(`sb-${ref}-auth-token`, JSON.stringify({
      access_token: 't', token_type: 'bearer', expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'r', user: u,
    }));
  }, { ref: PROJECT_REF, u: user });
  await page.goto(`${base}/`, { waitUntil: 'networkidle' });
  await page.getByTestId('open-sidebar').waitFor({ timeout: 15000 });
  await page.waitForTimeout(700);
  const alert = page.getByTestId('alert-backdrop');
  if (await alert.isVisible()) await alert.click({ position: { x: 5, y: 5 } });
  return { context, page };
}

async function openScreen(page, screen) {
  if (screen === 'chat') {
    await page.getByTestId('open-group-chat').click();
    await page.locator('#group-chat-input-field').waitFor();
  } else if (screen === 'message-doc') {
    await page.getByTestId('open-sidebar').click();
    await page.getByTestId('sidebar-message').click();
    await page.locator('#message-draft-input').waitFor();
  } else {
    await page.getByTestId('open-sidebar').click();
    await page.getByTestId('sidebar-docs-inbox').click();
    await page.getByTestId(`docs-inbox-thread-${MEMBER}`).click();
    await page.locator('#message-draft-input').waitFor();
  }
  await page.waitForTimeout(600);
}

// Every option label the open menu offers, in order.
async function menuLabels(page, menuTestId) {
  await page.getByTestId(menuTestId).click();
  await page.getByTestId('alert-backdrop').waitFor();
  const text = await page.getByTestId('alert-backdrop').innerText();
  return ['Edit', 'Copy', 'Unsend', 'Cancel'].filter((label) => text.split('\n').includes(label));
}
const tapMenu = (page, label) => page.getByTestId('alert-backdrop').getByText(label, { exact: true }).click();

async function longPressOpensMenu(page, locator) {
  const box = await locator.boundingBox();
  await page.mouse.move(box.x + 30, box.y + box.height - 12);
  await page.mouse.down();
  await page.waitForTimeout(700);
  const opened = await page.getByTestId('alert-backdrop').isVisible();
  await page.mouse.up();
  return opened;
}

async function setKeyboard(page, px) {
  await page.evaluate((k) => {
    const vv = window.visualViewport;
    const height = window.innerHeight - k;
    Object.defineProperty(vv, 'height', { get: () => height, configurable: true });
    vv.dispatchEvent(new Event('resize'));
  }, px);
}

// Types one character at a time and records, on every painted frame, where
// the reference row sits next to how tall the box is. A frame where the row
// moved while the box kept its height is jitter.
async function typeAndTrack(page, { inputId, rowSelector, text }) {
  await page.evaluate(({ inputId, rowSelector }) => {
    const track = (window.__track = { frames: [], on: true });
    // Sampled from a resize observer on a probe nudged every frame: it was
    // registered last, so it reads the layout exactly as it is about to be
    // painted, after the app's own observer has already run.
    const probe = document.createElement('div');
    probe.style.cssText = 'position:fixed;left:-99px;top:0;height:1px;width:1px;';
    document.body.appendChild(probe);
    new ResizeObserver(() => {
      if (!track.on) return;
      const row = document.querySelector(rowSelector);
      track.frames.push([row.getBoundingClientRect().top, document.getElementById(inputId).getBoundingClientRect().height]);
    }).observe(probe);
    const tick = () => {
      if (!track.on) return probe.remove();
      probe.style.width = probe.style.width === '1px' ? '2px' : '1px';
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, { inputId, rowSelector });
  await page.keyboard.type(text, { delay: 45 });
  await page.waitForTimeout(500);
  return page.evaluate(() => {
    const t = window.__track;
    t.on = false;
    let jitter = 0;
    let grew = 0;
    let worst = 0;
    for (let i = 1; i < t.frames.length; i++) {
      const move = Math.abs(t.frames[i][0] - t.frames[i - 1][0]);
      const growth = t.frames[i][1] - t.frames[i - 1][1];
      if (growth > 0.5) grew++;
      // A row may move by the height the box just took, never by more.
      const excess = move - Math.abs(growth);
      if (excess > 0.5) { jitter++; worst = Math.max(worst, excess); }
    }
    return { frames: t.frames.length, jitter, worst, grew, first: t.frames[0], last: t.frames[t.frames.length - 1] };
  });
}

const isFocused = (page, id) => page.evaluate((i) => document.activeElement?.id === i, id);

// One tap sends, the keyboard stays up, and the box returns to one line.
async function sendAndReset(page, inputId, sendTestId) {
  await page.getByTestId(sendTestId).click();
  await page.waitForTimeout(500);
  const box = await page.evaluate((i) => {
    const el = document.getElementById(i);
    return { value: el.value, height: el.getBoundingClientRect().height };
  }, inputId);
  return { sentInOneTap: box.value === '', backToOneLine: box.height < 30, keyboardStaysUp: await isFocused(page, inputId) };
}

async function run(browser, record, { base, screenshotDir = null, filter = '' }) {
  const shot = (page, name) => screenshotDir && page.screenshot({ path: path.join(screenshotDir, `tuneup14-${name}.png`) });
  const jobs = [];
  const check = (name, label, fn) => {
    if (!name.includes(filter)) return;
    jobs.push(async () => {
      let detail;
      let pass = false;
      const contexts = [];
      const open = async (db, user, viewport) => {
        const opened = await openAs(browser, db, user, base, viewport);
        contexts.push(opened.context);
        return opened.page;
      };
      try {
        detail = await fn(open);
        pass = Object.entries(detail).every(([k, v]) => k.startsWith('_') || v === true);
      } catch (e) {
        detail = { threw: String(e).slice(0, 400) };
      }
      await Promise.all(contexts.map((c) => c.close()));
      record(`[checkpoint8-tuneup14/${name}] ${label}`, pass, JSON.stringify(detail));
    });
  };

  for (const [size, viewport] of SIZES) {
    check(`item1-2-5-message-doc-two-accounts-${size}`, 'member and Doc each get the right three dot menu, see times, and see each other\'s reactions', async (open) => {
      const db = createBackend();
      db.doc_messages = [docMessage('d1', MEMBER, 'A question from the member', 9), docMessage('d2', DOC, 'An answer from Doc', 4)];
      const member = await open(db, MEMBER, viewport);
      await openScreen(member, 'message-doc');
      const own = await menuLabels(member, 'message-menu-d1');
      await shot(member, `message-doc-menu-own-${size}`);
      await tapMenu(member, 'Cancel');
      const docs = await menuLabels(member, 'message-menu-d2');
      await shot(member, `message-doc-menu-docs-message-${size}`);
      await tapMenu(member, 'Cancel');
      const holdOpens = await longPressOpensMenu(member, member.getByTestId('message-bubble-d1'));
      await member.waitForTimeout(200);
      const time = /^\S.*\d.*(AM|PM)$/;
      const memberTimes = [await member.getByTestId('message-time-d1').innerText(), await member.getByTestId('message-time-d2').innerText()];
      if (!(await member.getByTestId('message-reaction-picker-d2').isVisible())) await member.getByTestId('message-body-d2').click();
      await member.getByTestId(`message-reaction-picker-d2-${HEART}`).click();
      await member.waitForTimeout(400);
      const memberSeesOwn = await member.getByTestId(`message-reaction-d2-${HEART}`).innerText();
      await shot(member, `message-doc-reaction-${size}`);

      const doc = await open(db, DOC, viewport);
      await openScreen(doc, 'inbox');
      const docSees = await doc.getByTestId(`message-reaction-d2-${HEART}`).innerText();
      const docOnMembers = await menuLabels(doc, 'message-menu-d1');
      await shot(doc, `docs-inbox-menu-${size}`);
      await tapMenu(doc, 'Cancel');
      await doc.getByTestId('message-body-d1').click();
      await doc.getByTestId(`message-reaction-picker-d1-${HEART}`).click();
      await doc.waitForTimeout(400);
      const docTimes = await doc.getByTestId('message-time-d1').innerText();
      await shot(doc, `docs-inbox-reactions-${size}`);

      const memberAgain = await open(db, MEMBER, viewport);
      await openScreen(memberAgain, 'message-doc');
      const memberSeesDocs = await memberAgain.getByTestId(`message-reaction-d1-${HEART}`).innerText();
      await memberAgain.getByTestId(`message-reaction-d2-${HEART}`).click();
      await memberAgain.waitForTimeout(400);
      return {
        ownMenu: own.join() === 'Edit,Copy,Unsend,Cancel',
        docsMessageMenu: docs.join() === 'Copy,Cancel',
        docOnMembersMenu: docOnMembers.join() === 'Copy,Unsend,Cancel',
        holdDoesNothing: !holdOpens,
        timesShown: memberTimes.every((t) => time.test(t)) && time.test(docTimes),
        memberSeesOwnReaction: memberSeesOwn.includes('1'),
        docSeesMembersReaction: docSees.includes('1'),
        memberSeesDocsReaction: memberSeesDocs.includes('1'),
        secondTapRemoves: !db.doc_message_cheers.some((c) => c.message_id === 'd2'),
        _: { own, docs, docOnMembers, memberTimes, cheers: db.doc_message_cheers },
      };
    });

    check(`item1-group-chat-two-accounts-${size}`, 'the three dot menu in the group chat offers each account only what it may do, and press and hold does nothing', async (open) => {
      const db = createBackend();
      db.group_chat_messages = [chatMessage('g1', MEMBER, 'Mine', 9), chatMessage('g2', OTHER, 'Theirs', 4)];
      const member = await open(db, MEMBER, viewport);
      await openScreen(member, 'chat');
      const own = await menuLabels(member, 'group-chat-message-menu-g1');
      await shot(member, `group-chat-menu-own-${size}`);
      await tapMenu(member, 'Cancel');
      const theirs = await menuLabels(member, 'group-chat-message-menu-g2');
      await tapMenu(member, 'Cancel');
      const holdOpens = await longPressOpensMenu(member, member.getByTestId('group-chat-message-g1'));
      const doc = await open(db, DOC, viewport);
      await openScreen(doc, 'chat');
      const docOnMembers = await menuLabels(doc, 'group-chat-message-menu-g1');
      await tapMenu(doc, 'Unsend');
      await tapMenu(doc, 'Unsend');
      await doc.waitForTimeout(400);
      return {
        ownMenu: own.join() === 'Edit,Copy,Unsend,Cancel',
        theirsMenu: theirs.join() === 'Copy,Cancel',
        docMenu: docOnMembers.join() === 'Copy,Unsend,Cancel',
        docUnsends: db.group_chat_messages[0].deleted === true,
        holdDoesNothing: !holdOpens,
        _: { own, theirs, docOnMembers },
      };
    });

    check(`item3-comment-reply-still-${size}`, 'typing a multi line reply with the keyboard open never moves the comments above on a plain keystroke', async (open) => {
      const db = createBackend();
      const comments = Array.from({ length: 14 }, (_, i) => ({
        id: `c${i}`, body: `Comment number ${i + 1} on this post.`, created_at: ago(60 - i), author_id: OTHER,
        media_url: null, media_type: null, edited_at: null, parent_comment_id: null,
        profiles: { display_name: NAMES[OTHER] }, community_comment_reactions: [],
      }));
      db.posts = [{
        id: 'p1', title: 'A post with a real conversation', body: 'Body text.', category: 'General', kind: 'text',
        media_url: null, media_type: null, workout_title: null, workout_notes: null, workout_results_line: null,
        is_pb: false, pinned: false, is_weekly_release: false, created_at: ago(90), edited_at: null, author_id: OTHER,
        profiles: { display_name: NAMES[OTHER] }, community_comments: comments, community_reactions: [],
      }];
      const page = await open(db, MEMBER, viewport);
      await page.getByTestId('post-card-p1').click();
      await page.getByTestId('comment-reply-c13').click();
      // The keyboard arrives after the focus scroll was scheduled, the way
      // it does on a phone.
      await setKeyboard(page, 300);
      await page.waitForTimeout(1300);
      const pinned = () => page.evaluate(() => {
        const row = document.getElementById('post-detail-comment-c13').getBoundingClientRect();
        const box = document.getElementById('post-detail-composer-keyboard-rise').getBoundingClientRect();
        return { gap: box.top - row.bottom, boxBottom: box.bottom, visible: window.visualViewport.height };
      });
      const before = await pinned();
      await shot(page, `reply-before-typing-${size}`);
      const r = await typeAndTrack(page, { inputId: 'post-detail-comment-input-field', rowSelector: '#post-detail-comment-c13', text: LONG_REPLY });
      // Safari can clamp the scroller the moment the box is collapsed to be
      // measured, so also prove the scroller never changes size in between.
      const resizedWhileMeasuring = await page.evaluate(() => {
        const input = document.getElementById('post-detail-comment-input-field');
        const scroller = document.getElementById('post-detail-composer-keyboard-rise').previousElementSibling;
        const rest = scroller.clientHeight;
        const real = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollHeight');
        let changed = false;
        Object.defineProperty(input, 'scrollHeight', {
          configurable: true,
          get() {
            if (scroller.clientHeight !== rest) changed = true;
            return real.get.call(this);
          },
        });
        document.execCommand('delete'); // one character less never adds a line
        delete input.scrollHeight;
        return changed;
      });
      const after = await pinned();
      await shot(page, `reply-after-typing-${size}`);
      return {
        noJitter: r.jitter === 0,
        scrollerHeldWhileMeasuring: !resizedWhileMeasuring,
        boxGrew: r.grew >= 1,
        pinnedAboveBoxBefore: before.gap >= -1,
        pinnedAboveBoxAfter: Math.abs(after.gap - before.gap) <= 1,
        boxAboveKeyboard: after.boxBottom <= after.visible + 1,
        focusKept: await isFocused(page, 'post-detail-comment-input-field'),
        ...(await sendAndReset(page, 'post-detail-comment-input-field', 'post-detail-send-comment')),
        _: { r, before, after },
      };
    });

    for (const [screen, user, inputId] of [
      ['chat', MEMBER, 'group-chat-input-field'],
      ['message-doc', MEMBER, 'message-draft-input'],
      ['inbox', DOC, 'message-draft-input'],
    ]) {
      check(`item3-${screen}-still-${size}`, 'typing several lines with the keyboard open never moves the messages above on a plain keystroke, at the newest or the oldest end', async (open) => {
        const db = createBackend();
        for (let i = 0; i < 24; i++) {
          const who = i % 2 ? user : user === DOC ? MEMBER : DOC;
          db.doc_messages.push(docMessage(`m${i}`, who, `Message number ${i + 1}`, 60 - i));
          db.group_chat_messages.push(chatMessage(`m${i}`, i % 2 ? MEMBER : OTHER, `Message number ${i + 1}`, 60 - i));
        }
        const page = await open(db, user, viewport);
        await openScreen(page, screen);
        const prefix = screen === 'chat' ? 'group-chat-message-' : 'message-bubble-';
        await page.locator(`#${inputId}`).click();
        await setKeyboard(page, 300);
        await page.waitForTimeout(700);
        const newest = await typeAndTrack(page, { inputId, rowSelector: `[data-testid="${prefix}m23"]`, text: LONG_REPLY });
        await shot(page, `${screen}-typing-${size}`);
        // The oldest end is where the browser clamps scrollTop, the worst case.
        await page.evaluate((sel) => {
          let n = document.querySelector(sel);
          while (n && !(n.scrollHeight > n.clientHeight + 5 && /auto|scroll/.test(getComputedStyle(n).overflowY))) n = n.parentElement;
          n.scrollTop = n.scrollHeight;
        }, `[data-testid="${prefix}m5"]`);
        await page.waitForTimeout(500);
        const oldest = await typeAndTrack(page, { inputId, rowSelector: `[data-testid="${prefix}m1"]`, text: ' and a few more words' });
        return {
          noJitterAtNewest: newest.jitter === 0,
          noJitterAtOldest: oldest.jitter === 0,
          boxGrew: newest.grew >= 1,
          ...(await sendAndReset(page, inputId, screen === 'chat' ? 'group-chat-send' : 'send-message-button')),
          _: { newest, oldest },
        };
      });
    }
  }

  // Independent checks, each in its own browser contexts, a few at a time.
  const queue = [...jobs];
  await Promise.all([0, 1, 2].map(async () => {
    while (queue.length) await queue.shift()();
  }));
}

module.exports = { run, openAs, createBackend, docMessage, chatMessage, MEMBER, OTHER, DOC };

if (require.main === module) {
  (async () => {
    const { chromium } = require('playwright');
    const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
    let failed = 0;
    await run(browser, (name, pass, detail) => {
      if (!pass) failed++;
      console.log(`${pass ? 'PASS' : 'FAIL'} ${name}\n     ${detail}`);
    }, {
      base: process.env.BASE_URL || 'http://localhost:8090/docs-fitness-app',
      screenshotDir: process.env.SCREENSHOT_DIR || null,
      filter: process.argv[2] || '',
    });
    await browser.close();
    process.exit(failed ? 1 : 0);
  })();
}
