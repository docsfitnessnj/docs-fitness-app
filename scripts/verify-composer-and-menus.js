// CHECKPOINT 8 TUNE UP 14 -- items 1 through 6: @mentions, Message Doc notifications, three dot menus,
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
const JORDAN_SMITH = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const JORDAN_STONE = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
const NAMES = { [JORDAN_SMITH]: 'Jordan Smith', [JORDAN_STONE]: 'Jordan Stone', [MEMBER]: 'Test Member', [OTHER]: 'Other Member', [DOC]: 'Doc' };
const SIZES = [
  ['375x667', { width: 375, height: 667 }],
  ['430x932', { width: 430, height: 932 }],
];
// ENGINE=webkit runs everything in WebKit as an iPhone instead of Chromium.
// Needs a WebKit build that matches the playwright package in PLAYWRIGHT_PKG.
const playwright = () => require(process.env.PLAYWRIGHT_PKG || 'playwright');
const IPHONE = process.env.ENGINE === 'webkit' ? playwright().devices['iPhone 15 Pro'] : null;
const ALL_BADGES = ['crew', 'founding_50', 'og', 'horizon', 'joker', 'cow_champ', 'on_fire', 'cow_killer', 'the_regular', 'day_one_doug', 'hundred_down', 'legacy', 'upstairs'];
const HEART = '\u2764\uFE0F';
const LONG_REPLY = 'This reply is long enough to wrap onto a second line and then a third line of the box.';

// Two solid frames, gold then green, so a playing GIF can be told from a still.
const GIF = Buffer.from('R0lGODlhlgBkAPAAAOW4CwAAACH/C05FVFNDQVBFMi4wAwEAAAAh+QQAFAAAACH/C0ltYWdlTWFnaWNrDmdhbW1hPTAuNDU0NTQ1ACwAAAAAlgBkAAACk4SPqcvtD6OctNqLs968+w+G4kiW5omm6sq27gvH8kzX9o3n+s73/g8MCofEovGITCqXzKbzCY1Kp9Sq9YrNarfcrvcLDovH5LL5jE6r1+y2+w2Py+f0uv2Oz+v3/L7/DxgoOEhYaHiImKi4yNjo+AgZKTlJWWl5iZmpucnZ6fkJGio6SlpqeoqaqrrK2ur6CutXAAAh+QQAFAAAACH/C0ltYWdlTWFnaWNrDmdhbW1hPTAuNDU0NTQ1ACwAAAAAlgBkAIAHZlIAAAACk4SPqcvtD6OctNqLs968+w+G4kiW5omm6sq27gvH8kzX9o3n+s73/g8MCofEovGITCqXzKbzCY1Kp9Sq9YrNarfcrvcLDovH5LL5jE6r1+y2+w2Py+f0uv2Oz+v3/L7/DxgoOEhYaHiImKi4yNjo+AgZKTlJWWl5iZmpucnZ6fkJGio6SlpqeoqaqrrK2ur6CutXAAA7', 'base64');
const GIF_URL = 'https://media.giphy.com/media/test/giphy.gif';
const PHOTO = path.join(__dirname, '..', 'assets', 'brand', 'crew-photo.jpg');
const VIDEO = path.join(__dirname, 'fixtures', 'story-h264.mp4');
const LOG_TABLES = { wod_completions: 'day_key', deck_completions: 'card_id' };
const NOTES_LINES = [
  'What kettlebells did you use, and for what moves? Did you go up or down in weight?',
  'How did you feel?',
  'Modify or change any moves?',
  'Favorite move? Most challenging move?',
  'What GIF sums up this workout? Add it below.',
].join('\n');
const ago = (min) => new Date(Date.now() - min * 60000).toISOString();
const eq = (url, key) => (url.searchParams.get(key) || '').replace(/^eq\./, '') || null;

function createBackend() {
  return { doc_messages: [], doc_message_cheers: [], group_chat_messages: [], group_chat_cheers: [], posts: [], notifications: [], inserts: [], wod_completions: [], deck_completions: [], challenge_entries: [], uploads: [], logWrites: [], badge_grants: [], oneLogPerWorkout: false };
}

// The same rule migration_062 applies on insert: picked ids are the whole
// answer, and only without any does a first or full name typed by hand count.
function notifyMentions(db, row, author, text, where) {
  const typed = [...text.matchAll(/@([A-Za-z0-9_]+)/g)].map((m) => m[1].toLowerCase());
  const ids = row.mentioned_user_ids?.length
    ? row.mentioned_user_ids
    : Object.keys(NAMES).filter((id) => typed.includes(NAMES[id].split(' ')[0].toLowerCase()));
  for (const id of new Set(ids)) {
    if (id === author) continue;
    db.notifications.push({
      user_id: id, id: `n${db.notifications.length}`, type: 'mention', title: 'You Were Mentioned',
      body: `${NAMES[author]} mentioned you in ${where}.`, url: 'community', created_at: ago(0), read_at: null,
    });
  }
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
async function openAs(browser, db, userId, base, viewport, beforeLoad) {
  const context = await browser.newContext(db.device ? { ...playwright().devices[db.device], serviceWorkers: 'block' } : viewport.width > 1000 ? { viewport, serviceWorkers: 'block' } : IPHONE ? { ...IPHONE, viewport, screen: viewport, serviceWorkers: 'block', ...(db.userAgent && { userAgent: db.userAgent }) } : { viewport, hasTouch: true, isMobile: true, serviceWorkers: 'block', ...(db.tab && { userAgent: playwright().devices['iPhone 15 Pro'].userAgent }), ...(db.userAgent && { userAgent: db.userAgent }) });
  const page = await context.newPage();
  const json = (route, body, status = 200, headers) =>
    route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', ...headers }, body: JSON.stringify(body) });
  const user = { id: userId, email: 'member@example.com', aud: 'authenticated', role: 'authenticated' };

  await page.route('**/auth/v1/**', (route) => json(route, user));
  await page.route('**/rest/v1/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const table = url.pathname.split('/').pop();
    const method = req.method();
    let body = {};
    try { body = JSON.parse(req.postData() || '{}'); } catch {}

    if (table === 'profiles') {
      const id = eq(url, 'id') || userId;
      if (url.searchParams.get('select') === 'id,display_name,avatar_url' && !eq(url, 'id')) {
        return json(route, [...Object.entries(NAMES), ...(db.extraMembers || [])].map(([k, name]) => ({ id: k, display_name: name, avatar_url: null })));
      }
      return json(route, [{
        id, display_name: NAMES[id] || 'Test Member', instagram_handle: '', favorite_quote: '', avatar_url: null,
        how_train: 'boathouse', is_admin: id === DOC, show_tomorrows_workout: true,
        tour_completed_at: ago(43200), group_chat_muted: false, ...db.profile,
      }]);
    }
    if (table === 'scheduled_week_ticks') {
      if (db.refuseTicks) return json(route, { message: 'refused' }, 500);
      db.week_ticks ||= [];
      if (method === 'POST') db.week_ticks.push(`${body.week_id} ${body.slot}`);
      if (method === 'DELETE') db.week_ticks = db.week_ticks.filter((t) => t !== `${eq(url, 'week_id')} ${eq(url, 'slot')}`);
      return json(route, method === 'GET' ? db.week_ticks.map((t) => ({ week_id: t.split(' ')[0], slot: t.split(' ')[1] })) : []);
    }
    if (table === 'post_drafts') {
      db.draftReads = (db.draftReads || 0) + 1;
      if (db.refuseDrafts) return json(route, { message: 'refused' }, 500);
      db.post_drafts ||= [];
      const at = db.post_drafts.findIndex((d) => d.id === (body.id || eq(url, 'id')));
      if (method === 'POST') at < 0 ? db.post_drafts.push(body) : Object.assign(db.post_drafts[at], body);
      if (method === 'DELETE') db.post_drafts.splice(at, 1);
      return json(route, method === 'GET' ? [...db.post_drafts].sort((x, y) => y.updated_at.localeCompare(x.updated_at)) : []);
    }
    if (table === 'community_posts' && method === 'POST' && db.refusePosts) return json(route, { message: 'refused' }, 500);
    // Unless a check says otherwise every badge is already celebrated, or one
    // would open over whatever is being checked.
    if (table === 'badge_celebrations') {
      if (db.badge_celebrations === 'missing') return json(route, { code: 'PGRST205', message: 'no such table' }, 404);
      if (method === 'POST') db.badge_celebrations?.push(...[].concat(body).filter((r) => r.user_id === (userId || MEMBER)).map((r) => r.badge_id));
      return json(route, method === 'GET' ? (db.badge_celebrations || ALL_BADGES).map((badge_id) => ({ badge_id })) : []);
    }
    if (table === 'badge_grants') {
      if (method === 'POST') db.badge_grants.push(...[].concat(body).map((g) => ({ granted_at: ago(0), profiles: { display_name: NAMES[g.user_id] || NAMES[userId] }, ...g })));
      if (method === 'DELETE') db.badge_grants = db.badge_grants.filter((g) => !['user_id', 'badge_id', 'period_key'].every((k) => String(g[k]) === (eq(url, k) || '')));
      return json(route, method === 'GET' ? db.badge_grants : []);
    }
    if (table === 'class_bookings') {
      // Like the server: a cancelled booking keeps its row.
      let mine = db.class_bookings || [];
      if (eq(url, 'status')) mine = mine.filter((b) => (b.status || 'booked') === eq(url, 'status'));
      if (/first_class_free/.test(url.searchParams.get('or') || '')) mine = mine.filter((b) => b.payment_method !== 'first_class_free' || b.status !== 'cancelled');
      if (method === 'HEAD') return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'content-range', 'content-range': `*/${mine.length}` }, body: '' });
      return json(route, mine.map((b) => ({ ...b, class_sessions: { start_at: db.classes.find((c) => c.id === b.session_id)?.start_at } })));
    }
    if (table === 'book_class') {
      db.class_bookings = [...(db.class_bookings || []), { id: `b-${body.p_session_id}-${(db.class_bookings || []).length}`, session_id: body.p_session_id, payment_method: body.p_payment_method }];
      return json(route, []);
    }
    if (table === 'admin_add_one_time_class') {
      db.added = [...(db.added || []), body];
      if (db.refuseAdd) return json(route, { code: 'P0001', message: db.refuseAdd }, 400);
      const pilates = body.p_class_type === 'Group Mat Pilates';
      db.classes.push({
        id: `once-${db.added.length}`, class_key: `once-${db.added.length}`, session_date: body.p_date, start_at: new Date(`${body.p_date}T${body.p_start_time}-05:00`).toISOString(),
        class_name: body.p_class_name, class_type: body.p_class_type, location_name: 'Boathouse', capacity: body.p_capacity, is_guest_class: pilates,
        price_cents: pilates ? 2000 : null, stripe_price_id: null, booked_count: 0,
      });
      return json(route, 'once');
    }
    if (table === 'cancel_class_booking') {
      const booking = db.class_bookings.find((b) => b.id === body.p_booking_id);
      booking.status = 'cancelled';
      return json(route, [{ payment_method: booking.payment_method, needs_stripe_refund: /_paid$/.test(booking.payment_method), stripe_checkout_session_id: null }]);
    }
    if (table === 'class_sessions') {
      const one = (db.classes || []).find((c) => c.id === eq(url, 'id'));
      return json(route, one ? [{ canceled: !!one.canceled }] : []);
    }
    if (table === 'admin_class_roster') {
      return json(route, (db.class_bookings || []).filter((b) => b.session_id === body.p_session_id && b.status !== 'cancelled').map((b, i) => ({
        booking_id: b.id, user_id: b.id, display_name: Object.values(NAMES)[i], payment_method: b.payment_method, booked_at: ago(60), is_first_class: false,
      })));
    }
    if (table === 'admin_cancel_class_session' || table === 'admin_restore_class_session') {
      const cancel = table === 'admin_cancel_class_session';
      db.classChanges = [...(db.classChanges || []), table];
      Object.assign(db.classes.find((c) => c.id === body.p_session_id), { canceled: cancel, ...(cancel && { booked_count: 0 }) });
      if (cancel) for (const b of db.class_bookings || []) if (b.session_id === body.p_session_id) b.status = 'cancelled';
      return json(route, null);
    }
    if (table === 'class_sessions_with_availability') return json(route, db.classes || []);
    if (table === 'class_packs') return json(route, db.class_packs || []);
    if (table === 'stories_feed') return json(route, db.stories_feed || []);
    if (table === 'stories' && method === 'POST') {
      db.stories_feed.push({ id: `story${db.stories_feed.length}`, created_at: new Date().toISOString(), ...body });
      return json(route, []);
    }
    if (table === 'subscriptions') {
      return json(route, [{ user_id: userId, plan: 'in_person_monthly', status: 'active', current_period_end: ago(-30000), trial_end: null, cancel_at_period_end: false, ...db.subscription }]);
    }
    // Deleting and adding to a week's workouts, the way an import saves them.
    if (/^scheduled_(weeks|wods|cows)$/.test(table) && method !== 'GET') {
      const rows = [].concat(body);
      if (method === 'PATCH') {
        for (const w of db.scheduled_weeks) for (const row of [...w.scheduled_wods, w.scheduled_cows]) if (row && row.id === eq(url, 'id')) Object.assign(row, body);
        return json(route, []);
      }
      if (table === 'scheduled_weeks') {
        const week = { id: `new-${rows[0].week_start_date}`, released_at: null, scheduled_wods: [], scheduled_cows: null, ...rows[0] };
        const sunday = new Date(`${week.week_start_date}T00:00:00`);
        week.release_at = new Date(sunday.getTime() - 6 * 3600000).toISOString();
        db.scheduled_weeks.push(week);
        return json(route, { id: week.id }, 201);
      }
      const week = db.scheduled_weeks.find((w) => w.id === (method === 'DELETE' ? eq(url, 'week_id') : rows[0].week_id));
      const rowsNow = method === 'DELETE' ? [] : rows.map((row, i) => ({ id: `${table}-${week.id}-${i}`, ...row }));
      if (table === 'scheduled_cows') week.scheduled_cows = rowsNow[0] || null;
      else if (method !== 'DELETE' && week.scheduled_wods.length) return json(route, { message: 'duplicate day' }, 409);
      else week.scheduled_wods = rowsNow;
      return json(route, []);
    }
    if (table === 'scheduled_weeks' && eq(url, 'week_start_date')) return json(route, db.scheduled_weeks.find((w) => w.week_start_date === eq(url, 'week_start_date')) || null);
    if (table === 'scheduled_weeks') return json(route, [...(db.scheduled_weeks || [])].sort((a, b) => a.week_start_date.localeCompare(b.week_start_date)));
    if (table === 'doc_thread_summaries') {
      const last = db.doc_messages[db.doc_messages.length - 1];
      return json(route, last ? [{
        member_id: MEMBER, member_name: NAMES[MEMBER], member_avatar_url: null, last_message_id: last.id,
        last_text: last.body, last_has_voice: false, last_media_type: null, last_sender_id: last.sender_id,
        last_created_at: last.created_at, member_last_read_at: null, admin_last_read_at: null,
      }] : []);
    }
    if (table === 'notifications') return json(route, db.notifications.filter((n) => n.user_id === userId));
    if (table === 'community_comments' && method === 'POST' && (db.commentDelay || db.refuseComments)) {
      await new Promise((done) => setTimeout(done, db.commentDelay || 0));
      if (db.refuseComments) return json(route, { code: '42501', message: 'new row violates row-level security policy' }, 403);
    }
    if (table === 'community_reactions' || table === 'community_comment_reactions') {
      db.reactionCalls = [...(db.reactionCalls || []), method];
      const key = table === 'community_reactions' ? 'post_id' : 'comment_id';
      const id = body[key] || eq(url, key);
      const on = key === 'post_id' ? db.posts.find((p) => p.id === id) : db.posts.flatMap((p) => p.community_comments).find((c) => c.id === id);
      const same = (r) => r.author_id === userId && r.emoji === (body.emoji || eq(url, 'emoji'));
      if (method === 'POST') on[table].push({ emoji: body.emoji, author_id: userId, created_at: new Date().toISOString(), profiles: { display_name: NAMES[userId] } });
      if (method === 'DELETE') on[table] = on[table].filter((r) => !same(r));
      return json(route, []);
    }
    if (table === 'community_posts' && method === 'GET') db.feedLoads = (db.feedLoads || 0) + 1;
    if (table === 'community_comments' && method === 'GET') return json(route, db.posts.find((x) => x.id === eq(url, 'post_id'))?.community_comments || []);
    if ((table === 'community_posts' || table === 'community_comments') && method === 'POST') {
      db.inserts.push(body);
      const base = { created_at: ago(0), edited_at: null, profiles: { display_name: NAMES[userId] }, ...body };
      if (table === 'community_posts') {
        const row = {
          workout_title: null, workout_notes: null, workout_results_line: null, is_pb: false, pinned: false,
          is_weekly_release: false, community_comments: [], community_reactions: [], ...base, id: `post${db.posts.length}`,
        };
        db.posts.unshift(row);
        notifyMentions(db, row, userId, body.body, 'a post');
      } else {
        const post = db.posts.find((x) => x.id === body.post_id);
        const row = { id: `comment${post.community_comments.length}`, ...base, community_comment_reactions: [] };
        post.community_comments.push(row);
        notifyMentions(db, row, userId, body.body, 'a comment');
      }
      return json(route, [], 201);
    }
    if (LOG_TABLES[table]) {
      const key = LOG_TABLES[table];
      const [id, slot] = [eq(url, 'id'), eq(url, key)];
      const hit = (r) => (!id || r.id === id) && (!slot || r[key] === slot);
      if (method !== 'GET') db.logWrites.push({ method, id, slot });
      if (method === 'POST') {
        // How the database behaves until migration_064 has run.
        if (db.oneLogPerWorkout && db[table].some((r) => r[key] === body[key])) {
          return json(route, { code: '23505', message: 'duplicate key value violates unique constraint' }, 409);
        }
        db[table] = [...db[table], { edited_at: null, ...body }];
        return json(route, [], 201);
      }
      if (method === 'PATCH') {
        db[table].filter(hit).forEach((r) => Object.assign(r, body));
        return json(route, []);
      }
      if (method === 'DELETE') {
        db[table] = db[table].filter((r) => !hit(r));
        return json(route, []);
      }
      return json(route, db[table]);
    }
    if (table === 'community_posts' && method === 'PATCH') {
      Object.assign(db.posts.find((x) => x.id === eq(url, 'id')) || {}, body);
      return json(route, []);
    }
    if (table === 'community_posts' && eq(url, 'linked_workout_day_key')) {
      return json(route, db.posts.filter((x) => x.linked_workout_day_key === eq(url, 'linked_workout_day_key')));
    }
    if (table === 'challenge_entries' && method === 'POST') {
      const row = { id: `ce${db.challenge_entries.length}`, created_at: '2026-12-30T14:00:00Z', edited_at: null, ...[route.request().postDataJSON()].flat()[0] };
      db.challenge_entries.push({ ...row, profiles: { display_name: NAMES[row.user_id], avatar_url: null } });
      return json(route, db.challenge_entries[db.challenge_entries.length - 1], 201);
    }
    if (table === 'challenge_entries') return json(route, db.challenge_entries);
    if (table === 'badge_grants') return json(route, [{ badge_id: 'day_one_doug', user_id: userId, period_key: '', profiles: { display_name: NAMES[userId] } }]);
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
        if (table === 'doc_messages') {
          const toDoc = userId === row.member_id;
          db.notifications.push({
            user_id: toDoc ? DOC : row.member_id, id: `n${db.notifications.length}`, type: 'message',
            title: toDoc ? 'New Message' : 'New Message from Doc',
            body: toDoc ? `${NAMES[userId]} sent you a message.` : 'Doc sent you a message.',
            url: toDoc ? `message:${row.member_id}` : 'message', created_at: ago(0), read_at: null,
          });
        }
        if (table === 'group_chat_messages') {
          db.inserts.push(body);
          notifyMentions(db, row, userId, body.body, "Doc's Group Chat");
        }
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
      let rows = db[table].filter((r) => !r.deleted && (!eq(url, 'member_id') || r.member_id === eq(url, 'member_id')));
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
  await page.route('**/storage/v1/object/**', (route) => {
    const req = route.request();
    const file = new URL(req.url()).pathname;
    if (req.method() === 'POST') {
      db.uploads.push(file);
      return json(route, { Key: file });
    }
    return route.fulfill(file.endsWith('.mp4')
      ? { status: 200, contentType: 'video/mp4', path: VIDEO }
      : { status: 200, contentType: 'image/jpeg', path: PHOTO });
  });
  await page.route('https://api.giphy.com/**', (route) => {
    const image = { url: GIF_URL, width: '150', height: '100' };
    json(route, { data: [{ id: 'g1', title: 'Kettlebell', images: { fixed_width_downsampled: image, downsized_medium: image } }] });
  });
  await page.route('https://media.giphy.com/**', (route) => route.fulfill({ status: 200, contentType: 'image/gif', body: GIF }));
  await page.routeWebSocket(/realtime/, (ws) => ws.close());
  if (IPHONE) {
    // The app as it runs from the home screen icon. WebKit also checks CORS on
    // mocked replies, so backend calls go to this same origin instead.
    await page.addInitScript((tab) => {
      const realFetch = window.fetch.bind(window);
      const local = (u) => String(u).replace(/^https:\/\/[^/]+\.supabase\.co/, location.origin);
      window.fetch = (input, init) => realFetch(typeof input === 'string' || input instanceof URL ? local(input) : input, init);
      // db.tab: an ordinary Safari tab instead.
      if (tab) return;
      Object.defineProperty(navigator, 'standalone', { value: true });
      const real = window.matchMedia.bind(window);
      window.matchMedia = (q) => (q.includes('display-mode: standalone') ? { matches: true, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} } : real(q));
    }, !!db.tab);
  }
  // db.standalone: an installed Android app, for the checks that use db.device.
  if (db.standalone) await page.addInitScript(() => {
    const real = window.matchMedia.bind(window);
    window.matchMedia = (q) => (q.includes('display-mode: standalone') ? { matches: true, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} } : real(q));
  });
  if (userId) await page.addInitScript(({ ref, u }) => {
    localStorage.setItem(`sb-${ref}-auth-token`, JSON.stringify({
      access_token: 't', token_type: 'bearer', expires_in: 3600,
      // Long, so a check can move the clock forward and stay signed in.
      expires_at: Math.floor(Date.now() / 1000) + 90 * 86400, refresh_token: 'r', user: u,
    }));
  }, { ref: PROJECT_REF, u: user });
  if (beforeLoad) await beforeLoad(page, json);
  await page.goto(`${base}/`, { waitUntil: 'networkidle' });
  // Signed out, the installed app opens on Sign In. START HERE leads to About.
  if (!userId && IPHONE && !db.tab) await page.getByTestId('sign-in-start-here').click();
  await page.getByTestId(userId ? 'open-sidebar' : 'about-start-free').waitFor({ timeout: 15000 });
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

const optionNames = (page) => page.locator('[data-testid^="mention-option-"]').allInnerTexts().then((all) => all.map((t) => t.trim().split('\n').pop()));

// Types a few letters, picks Jordan Smith, finishes the sentence. Reports
// what the list showed and whether it was fully in view above the keyboard.
async function pickJordanSmith(page, inputId, onOpen) {
  await page.locator(`#${inputId}`).click();
  await page.keyboard.type('Hey @', { delay: 20 });
  const closedOnBareAt = !(await page.getByTestId('mention-picker').isVisible());
  await page.keyboard.type('j', { delay: 20 });
  await page.getByTestId('mention-picker').waitFor({ timeout: 4000 });
  await setKeyboard(page, 300);
  await page.waitForTimeout(500);
  const both = await optionNames(page);
  const inView = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="mention-picker"]');
    const box = el.getBoundingClientRect();
    const onTop = (y) => el.contains(document.elementFromPoint(box.left + 60, y));
    return box.top >= 40 && box.bottom <= window.visualViewport.height + 1 && onTop(box.top + 20) && onTop(box.bottom - 20);
  });
  if (onOpen) await onOpen();
  await page.keyboard.type('ordan sm', { delay: 20 });
  const narrowed = await optionNames(page);
  // No pause: the first letter used to land in the wrong place in Safari.
  await page.getByTestId(`mention-option-${JORDAN_SMITH}`).click();
  await page.keyboard.type('nice work');
  const value = await page.locator(`#${inputId}`).inputValue();
  return {
    closedOnBareAt,
    listsBoth: both.join() === 'Jordan Smith,Jordan Stone',
    inView,
    narrows: narrowed.join() === 'Jordan Smith',
    inserted: value === 'Hey @Jordan Smith nice work',
    listCloses: !(await page.getByTestId('mention-picker').isVisible()),
    keepsFocus: await isFocused(page, inputId),
  };
}

// Picks a name with words already typed after it, reads where the caret is the
// moment the tap is over, then types straight away.
async function pickMidText(page, inputId) {
  const box = page.locator(`#${inputId}`);
  await box.click();
  await box.fill('Hey  and thanks');
  await box.evaluate((el) => el.setSelectionRange(4, 4));
  await page.keyboard.type('@jordan sm');
  await page.getByTestId(`mention-option-${JORDAN_SMITH}`).waitFor({ timeout: 4000 });
  const atTap = await page.evaluate(([i, id]) => {
    document.querySelector(`[data-testid="mention-option-${id}"]`).click();
    const el = document.getElementById(i);
    return `${el.value.slice(0, el.selectionStart)}|${el.value.slice(el.selectionEnd)}`;
  }, [inputId, JORDAN_SMITH]);
  await page.keyboard.type('great');
  await page.waitForTimeout(200);
  const value = await box.inputValue();
  return { caretAfterName: atTap === 'Hey @Jordan Smith |and thanks', typedThere: value === 'Hey @Jordan Smith greatand thanks', _: { atTap, value } };
}

async function pickFile(page, file) {
  await page.getByTestId('media-add').click();
  const chooser = page.waitForEvent('filechooser', { timeout: 5000 });
  await page.getByLabel('Photo Library', { exact: true }).click();
  await (await chooser).setFiles(file);
  await page.getByTestId('media-preview').waitFor();
}

// With a workout open on YOUR WORKOUTS the menu button is a back arrow.
async function openMenu(page) {
  const back = page.getByTestId('docs-cows-back');
  if (await back.count()) await back.click();
  await page.getByTestId('open-sidebar').click();
}

async function openMyWorkouts(page, kind) {
  await openMenu(page);
  await page.getByTestId('sidebar-workouts').click();
  await page.getByTestId('my-workouts-screen').waitFor();
  if (kind === 'deck') await page.getByTestId('my-workouts-section-deck').click();
  await page.waitForTimeout(500);
}

const isFocused = (page, id) => page.evaluate((i) => document.activeElement?.id === i, id);

// One tap sends, the keyboard closes, and the box returns to one line.
async function sendAndReset(page, inputId, sendTestId) {
  const hint = await page.locator(`#${inputId}`).getAttribute('placeholder');
  await page.getByTestId(sendTestId).click();
  await page.waitForTimeout(500);
  const box = await page.evaluate((i) => {
    const el = document.getElementById(i);
    return { value: el.value, hint: el.placeholder, height: el.getBoundingClientRect().height };
  }, inputId);
  return { sentInOneTap: box.value === '', backToOneLine: box.height < 50, placeholderKept: !!hint && box.hint === hint, keyboardCloses: !(await isFocused(page, inputId)) };
}

// A conversation is full screen when the tabs are gone and the message box
// sits on the bottom edge with nothing under it.
const fullScreen = (page) => page.evaluate(() => {
  const box = document.getElementById('doc-thread-composer-keyboard-rise') || document.getElementById('group-chat-composer-keyboard-rise');
  const tabs = document.querySelector('[role="tablist"]').getBoundingClientRect();
  const { bottom, left, right } = box.getBoundingClientRect();
  const onTop = box.contains(document.elementFromPoint((left + right) / 2, bottom - 4));
  return { tabs: tabs.height, bottom: Math.round(bottom), window: window.innerHeight, onTop, ok: tabs.height === 0 && Math.abs(bottom - window.innerHeight) <= 1 && onTop };
});

// What public/sw.js posts to an app that is already open when a push is tapped.
async function tapPush(page, base, query) {
  await page.evaluate((url) => {
    navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { type: 'docsfitness-notification-click', url } }));
  }, `${base}/?${query}`);
  await page.waitForTimeout(700);
}

// A real finger drag down the list, reporting how far it moved.
async function dragList(page, testId) {
  const list = page.getByTestId(testId);
  const box = await list.boundingBox();
  const top = () => list.evaluate((el) => el.scrollTop);
  const before = await top();
  if (IPHONE) {
    // WebKit takes no scripted drags. What the phone needs is room to scroll.
    await list.evaluate((el) => (el.scrollTop = el.scrollTop < 0 ? el.scrollTop - 200 : el.scrollTop + 200));
    const after = await top();
    return { before, during: after, moved: Math.abs(after - before), room: await list.evaluate((el) => el.scrollHeight - el.clientHeight) };
  }
  const cdp = await page.context().newCDPSession(page);
  const x = box.x + box.width / 2;
  const y = box.y + box.height * 0.3;
  const touch = (type, dy) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: y + dy }] });
  await touch('touchStart', 0);
  for (let i = 1; i <= 10; i++) await touch('touchMove', i * 20);
  await page.waitForTimeout(150);
  const during = await top();
  await touch('touchEnd');
  return { before, during, moved: Math.abs(during - before), room: await list.evaluate((el) => el.scrollHeight - el.clientHeight) };
}

// Opens LOG RESULTS on a plain weekday workout.
async function openWorkoutLog(page) {
  await page.getByRole('tab', { name: 'YOUR WORKOUTS' }).click();
  await page.getByTestId('this-week-row-mon').click();
  await page.getByTestId('week-day-detail-log').click();
  await page.locator('#log-results-notes-input').waitFor();
  await page.waitForTimeout(500);
}

async function openDeckLog(page) {
  await page.getByRole('tab', { name: /THE DECK/ }).click();
  await page.getByText('BROWSE DECK', { exact: true }).click();
  await page.getByTestId('browse-card-A-spade').click();
  await page.getByTestId('deck-card-log-results').click();
  await page.locator('#log-results-notes-input').waitFor();
  await page.waitForTimeout(500);
}

const bodyText = (page) => page.evaluate(() => document.body.innerText);

// True when two looks at the same spot, a few frames apart, are different.
async function isPlaying(page, testId) {
  const box = page.getByTestId(testId).first();
  await box.scrollIntoViewIfNeeded();
  await box.page().waitForTimeout(500);
  const looks = new Set();
  // Uneven gaps: an even one can fall into step with the GIF's own loop and
  // catch the same frame every time.
  for (let i = 0; i < 12 && looks.size < 2; i++) {
    looks.add((await box.screenshot()).toString('base64'));
    await box.page().waitForTimeout(60 + (i % 4) * 70);
  }
  return looks.size > 1;
}

async function postIt(page) {
  await page.getByTestId('post-to-community').click();
  await page.waitForTimeout(300);
  await page.getByTestId('alert-backdrop').getByText('POST IT', { exact: true }).click();
  await page.waitForTimeout(1300);
}

const roundOf = (name) => (/^reactors/.test(name) ? 'reactors' : /^(horizon|share-line|badge-(horizon|share-lines))/.test(name) ? 'uxround198' : /^(story-two|grant-badge|hundred-down)/.test(name) ? 'uxround197' : /^(cache-purge|one-time|add-class)/.test(name) ? 'livefix' : /^drafts/.test(name) ? 'postdrafts' : /^links/.test(name) ? 'postlinks' : /^results/.test(name) ? 'uxround38' : /^search/.test(name) ? 'uxround37' : /^posted-stays/.test(name) ? 'uxround36' : /^(comment-|post-follows)/.test(name) ? 'uxround35' : /^(founding-faq|pinned)/.test(name) ? 'uxround27' : name.startsWith('expand') ? 'uxround26' : /^(card-collected|deck-(shuffle|browse|collected)|share-card|badge-share)/.test(name) ? 'uxround25' : name.startsWith('vertical') ? 'uxround22' : /^(library|cow-schedule)/.test(name) ? 'uxround21' : /^release-weeks/.test(name) ? 'uxround20' : /^(import|admin-locks)/.test(name) ? 'uxround19' : name.startsWith('fixes-') ? 'uxround15' : /^gym-cancel/.test(name) ? 'uxround12' : name.startsWith('logs-') ? 'tuneup15' : /^(attempts|post-media|mention-caret)/.test(name) ? 'tuneup17' : /^menu-schedule/.test(name) ? 'uxround14' : /^menu-boathouse/.test(name) ? 'uxround13' : /^(badge|menu-order)/.test(name) ? 'uxround4' : /^(week|again|search)/.test(name) ? 'tuneup18' : /^visit/.test(name) ? 'uxround6' : /^dots/.test(name) ? 'uxround1' : /^(cancel-spot|first-class)/.test(name) ? 'uxround10' : /^swipe/.test(name) ? 'uxround11' : /^(booked|confirming)/.test(name) ? 'uxround9' : /^schedule/.test(name) ? 'uxround7' : /^(deck-browse|share)/.test(name) ? 'uxround3' : /^(community|tour|story|home|deck)/.test(name) ? 'uxround2' : 'tuneup14');

// Mondays at local midnight, `n` weeks from the one the test clock starts in.
const TEST_MONDAY = '2026-12-28T09:00:00';
const weekday = (n, offset = 0) => {
  const d = new Date(TEST_MONDAY);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + n * 7 + offset);
  return d;
};
const makePost = (id, minutesAgo, over) => ({
  id, author_id: OTHER, kind: 'text', category: 'General', title: `Post ${id}`, body: 'Good morning crew', created_at: new Date(new Date(TEST_MONDAY) - minutesAgo * 60000).toISOString(),
  pinned: false, edited_at: null, profiles: { display_name: NAMES[OTHER], avatar_url: null }, community_comments: [], community_reactions: [], ...over,
});
const LABEL = (d) => new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric' }).format(d);
const wodRow = (id, day_key, day, over = {}) => ({
  id, user_id: MEMBER, day_key, workout_title: `Workout ${day_key}`, date_label: LABEL(day), workout_timestamp: day.getTime(),
  rounds: '', reps: null, time_taken: '', kettlebell_kg: null, notes: '', media_url: null, media_type: null, is_pb: false, edited_at: null,
  completed_at: new Date(day.getTime() + 10 * 3600000).toISOString(), ...over,
});
const deckRow = (id, card_id, day, over = {}) => {
  const { day_key, workout_title, date_label, workout_timestamp, ...row } = wodRow(id, '', day, over);
  return { ...row, card_id };
};
// A released week with four workouts and a COW, as Doc loads them.
const dateOnly = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const scheduledWeek = (n = 0) => ({
  id: `w${n}`, week_start_date: dateOnly(weekday(n)), release_at: weekday(n, -1).toISOString(), released_at: weekday(n, -1).toISOString(),
  scheduled_wods: [['mon', 'Kettlebell Strength'], ['tue', 'Swing Ladder'], ['thu', 'Full Body Basics'], ['fri', 'Friday Finisher']].map(([day_of_week, name]) => ({
    id: `${day_of_week}${n}`, day_of_week, name, format: '30 Minute AMQRAP', format_description: 'As Many Quality Rounds As Possible',
    movements: ['5 Goblet Squats', '15 Swings', '10 Push-Ups'], video_url: '', notes: '', numbered_list: null,
  })),
  scheduled_cows: { id: `c${n}`, name: n ? `Closing Bell ${-n}` : 'Opening Bell', video_url: '', scoring_type: 'rounds_reps', kettlebells: '24kg', the_work: '20 Swings', the_catch: 'Count every round.', finish_note: '' },
});
// Three weeks of real classes from `from`: Monday to Saturday, never Sunday,
// and none on the days listed in `closed`.
const classSessions = (from, closed = []) => {
  const list = [];
  for (let n = 0; n < 21; n++) {
    const d = new Date(from);
    d.setDate(d.getDate() + n);
    const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    if (closed.includes(date)) continue;
    const rows = [[], ['mwf-530a', 'mwf-930a'], ['tth-930a'], ['mwf-530a', 'pilates-wed-830a', 'mwf-930a'], ['tth-930a'], ['mwf-530a', 'mwf-930a'], ['sat-815a']][d.getDay()];
    for (const key of rows) {
      list.push({
        id: `${key}-${date}`, class_key: key, session_date: date, start_at: `${date}T${{ 'mwf-530a': '10:30', 'pilates-wed-830a': '13:30', 'sat-815a': '13:15' }[key] || '14:30'}:00Z`,
        class_name: { 'mwf-530a': 'Dawn Patrol', 'pilates-wed-830a': 'Downbeach Pilates with Marina', 'sat-815a': 'The Saturday Special' }[key] || 'Yawn Patrol',
        class_type: { 'tth-930a': 'Kettlebell Cardio', 'pilates-wed-830a': 'Group Mat Pilates', 'sat-815a': 'Hybrid' }[key] || 'Kettlebell Strength',
        location_name: 'Boathouse', capacity: 50, is_guest_class: false, price_cents: null, stripe_price_id: null, booked_count: 3,
        ...(key === 'pilates-wed-830a' && { capacity: null, is_guest_class: true, price_cents: 2000 }),
      });
    }
  }
  return list;
};
const ONLINE = { profile: { how_train: 'online' }, subscription: { plan: 'monthly' } };
const LOCKED = { profile: { how_train: 'online' }, subscription: { plan: 'monthly', status: 'canceled' } };
// YouTube cannot be reached from here: a tall picture where it keeps the
// vertical ones, and a plain page where the player would be.
const stubYoutube = async (page) => {
  await page.route('https://i.ytimg.com/**', (route) => route.fulfill({
    contentType: 'image/svg+xml',
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920" viewBox="0 0 9 16"><rect width="9" height="16" fill="#7a5c46"/><circle cx="4.5" cy="5" r="1.4" fill="#e8c9a8"/><rect x="3" y="6.6" width="3" height="5" rx="1" fill="#222"/></svg>',
  }));
  await page.route('https://www.youtube-nocookie.com/**', (route) => route.fulfill({ contentType: 'text/html', body: '<body style="margin:0;background:#7a5c46;color:#fff;font:16px sans-serif;display:grid;place-items:center;height:100vh">video playing</body>' }));
};
const startClock = (at) => (page) => page.clock.install({ time: new Date(at) });
const menuNumber = async (page) => {
  await page.getByTestId('open-sidebar').click();
  const text = await page.getByTestId('sidebar-workouts').innerText();
  await page.getByTestId('close-sidebar').click();
  await page.waitForTimeout(300);
  return Number((text.match(/\d+/) || [0])[0]);
};
const CHECKS = ['mon', 'tue', 'thu', 'fri'];
const checksShown = async (page) => {
  const shown = [];
  for (const key of CHECKS) if (await page.getByTestId(`this-week-row-${key}-check`).filter({ visible: true }).count()) shown.push(key);
  return shown.join();
};

async function run(browser, record, { base, screenshotDir = null, filter = '' }) {
  const shot = (page, name) => screenshotDir && page.screenshot({ path: path.join(screenshotDir, `${roundOf(name)}-${name}.png`) });
  const jobs = [];
  const check = (name, label, fn) => {
    if (!name.includes(filter)) return;
    jobs.push(async () => {
      let detail;
      let pass = false;
      const contexts = [];
      const open = async (db, user, viewport, beforeLoad) => {
        const opened = await openAs(browser, db, user, base, viewport, beforeLoad);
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
      record(`[checkpoint8-${roundOf(name)}/${name}] ${label}`, pass, JSON.stringify(detail));
    });
  };

  // The keyboard is gone and what was just sent sits in view above the box.
  const landed = async (page, rowSelector, boxSelector, name) => {
    await setKeyboard(page, 0);
    await page.waitForTimeout(1200);
    await shot(page, name);
    return page.evaluate(([row, box]) => {
      const r = document.querySelector(row).getBoundingClientRect();
      return r.top >= 0 && r.bottom <= document.querySelector(box).getBoundingClientRect().top + 1;
    }, [rowSelector, boxSelector]);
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
      const docsDots = await member.getByTestId('message-menu-d2').count();
      await shot(member, `message-doc-no-dots-on-docs-message-${size}`);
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
        ownMenu: own.join() === 'Edit,Unsend,Cancel',
        noDotsOnDocsMessage: docsDots === 0,
        docOnMembersMenu: docOnMembers.join() === 'Unsend,Cancel',
        holdDoesNothing: !holdOpens,
        timesShown: memberTimes.every((t) => time.test(t)) && time.test(docTimes),
        memberSeesOwnReaction: memberSeesOwn.includes('1'),
        docSeesMembersReaction: docSees.includes('1'),
        memberSeesDocsReaction: memberSeesDocs.includes('1'),
        secondTapRemoves: !db.doc_message_cheers.some((c) => c.message_id === 'd2'),
        _: { own, docOnMembers, memberTimes, cheers: db.doc_message_cheers },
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
      const theirDots = await member.getByTestId('group-chat-message-menu-g2').count();
      await shot(member, `group-chat-no-dots-on-theirs-${size}`);
      const holdOpens = await longPressOpensMenu(member, member.getByTestId('group-chat-message-g1'));
      const doc = await open(db, DOC, viewport);
      await openScreen(doc, 'chat');
      const docOnMembers = await menuLabels(doc, 'group-chat-message-menu-g1');
      await tapMenu(doc, 'Unsend');
      await tapMenu(doc, 'Unsend');
      await doc.waitForTimeout(400);
      return {
        ownMenu: own.join() === 'Edit,Unsend,Cancel',
        noDotsOnTheirs: theirDots === 0,
        docMenu: docOnMembers.join() === 'Unsend,Cancel',
        docUnsends: db.group_chat_messages[0].deleted === true,
        holdDoesNothing: !holdOpens,
        _: { own, docOnMembers },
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
        sentReplyInView: await landed(page, `#post-detail-comment-${db.posts[0].community_comments[14].id}`, '#post-detail-composer-keyboard-rise', `reply-sent-${size}`),
        _: { r, before, after },
      };
    });

    check(`item4-message-notifications-two-accounts-${size}`, 'a message each way notifies only the other side, and tapping it opens the right conversation', async (open) => {
      const db = createBackend();
      const send = async (page, text) => {
        await page.locator('#message-draft-input').fill(text);
        await page.getByTestId('send-message-button').click();
        await page.waitForTimeout(400);
      };
      const tapNotification = async (page) => {
        await page.getByTestId('open-notifications').click();
        const row = page.locator('[data-testid^="notification-row-"]');
        const texts = await row.first().innerText();
        const count = await row.count();
        await row.first().click();
        await page.waitForTimeout(700);
        return { texts, count };
      };
      const member = await open(db, MEMBER, viewport);
      await openScreen(member, 'message-doc');
      await send(member, 'Hi Doc');
      const doc = await open(db, DOC, viewport);
      const docGot = await tapNotification(doc);
      const docThread = await doc.getByText('Hi Doc', { exact: true }).last().isVisible() && await doc.getByTestId('docs-inbox-thread-back').isVisible();
      const docScreen = await fullScreen(doc);
      await shot(doc, `notification-docs-inbox-conversation-${size}`);
      await send(doc, 'Hi back');
      await doc.getByTestId('docs-inbox-thread-back').click();
      const backToInbox = await doc.getByTestId('close-docs-inbox').isVisible() && await doc.getByTestId(`docs-inbox-thread-${MEMBER}`).isVisible();
      const memberAgain = await open(db, MEMBER, viewport);
      const memberGot = await tapNotification(memberAgain);
      return {
        docNotified: docGot.count === 1 && docGot.texts.includes('Test Member sent you a message.'),
        docLandsInThread: docThread,
        docFullScreen: docScreen.ok,
        backGoesToInbox: backToInbox,
        memberNotified: memberGot.count === 1 && memberGot.texts.includes('New Message from Doc'),
        memberLandsInThread: await memberAgain.getByText('Hi back', { exact: true }).last().isVisible(),
        memberFullScreen: (await fullScreen(memberAgain)).ok,
        _: { docGot, memberGot, docScreen, shot: await shot(memberAgain, `notification-message-doc-${size}`) && true },
      };
    });

    check(`landing-pushes-${size}`, 'a tapped push opens the same full screen conversation, whether the app was closed or already open on something else', async (open) => {
      const db = createBackend();
      db.doc_messages = [docMessage('d1', MEMBER, 'Hi Doc', 9)];
      db.group_chat_messages = [chatMessage('g1', OTHER, 'Hello all', 9)];
      const doc = await open(db, DOC, viewport);
      const inThread = async () => (await doc.getByTestId('docs-inbox-thread-back').isVisible()) && (await fullScreen(doc)).ok;
      const query = `notif=message&id=${MEMBER}`;
      await openScreen(doc, 'inbox');
      const fromMenu = await fullScreen(doc);
      await doc.goto(`${base}/?${query}`, { waitUntil: 'networkidle' });
      await doc.getByTestId('docs-inbox-thread-back').waitFor({ timeout: 8000 });
      await doc.waitForTimeout(500);
      const cold = await inThread();
      const fromPush = await fullScreen(doc);
      await doc.getByTestId('docs-inbox-thread-back').click();
      await tapPush(doc, base, query);
      const againFromList = await inThread();
      await tapPush(doc, base, 'notif=groupchat');
      const groupChat = await fullScreen(doc);
      await tapPush(doc, base, query);
      const overGroupChat = await inThread();
      await doc.getByTestId('docs-inbox-thread-back').click();
      await doc.getByTestId('close-docs-inbox').click();
      const tabsReturn = await doc.getByRole('tab', { name: /COMMUNITY/ }).isVisible();
      const member = await open(db, MEMBER, viewport);
      await member.getByTestId('open-sidebar').click();
      await tapPush(member, base, 'notif=message');
      const memberScreen = await fullScreen(member);
      await member.getByTestId('close-messages').click();
      return {
        cold, againFromList, overGroupChat, tabsReturn,
        sameAsFromMenu: fromMenu.ok && fromMenu.bottom === fromPush.bottom,
        groupChat: groupChat.ok,
        memberFullScreen: memberScreen.ok,
        memberBackToCommunity: await member.getByTestId('composer-bar').first().isVisible(),
        _: { fromMenu, fromPush, groupChat, memberScreen },
      };
    });

    check(`landing-bell-${size}`, 'a message opened from the bell looks and backs out exactly like one opened from Doc\'s Inbox', async (open) => {
      const db = createBackend();
      db.doc_messages = [docMessage('d1', MEMBER, 'Hi Doc', 9)];
      const note = (user_id, url, body) => ({ user_id, id: `n-${user_id}`, type: 'message', title: 'New Message', body, url, created_at: ago(1), read_at: null });
      db.notifications = [note(DOC, `message:${MEMBER}`, 'Test Member sent you a message.'), note(MEMBER, 'message', 'Doc sent you a message.')];
      const doc = await open(db, DOC, viewport);
      await doc.getByTestId('open-notifications').click();
      await doc.getByText('Test Member sent you a message.').click();
      await doc.waitForTimeout(700);
      const inbox = await fullScreen(doc);
      await shot(doc, `landing-inbox-${size}`);
      await doc.getByTestId('docs-inbox-thread-back').click();
      await doc.waitForTimeout(400);
      const backToInbox = await doc.getByTestId(`docs-inbox-thread-${MEMBER}`).isVisible();
      await shot(doc, `landing-inbox-back-${size}`);
      const member = await open(db, MEMBER, viewport);
      await member.getByTestId('open-notifications').click();
      await member.getByText('Doc sent you a message.').click();
      await member.waitForTimeout(700);
      const own = await fullScreen(member);
      await shot(member, `landing-member-${size}`);
      return { inboxFullScreen: inbox.ok, backToInbox, memberFullScreen: own.ok, _: { inbox, own } };
    });

    check(`update-${size}`, 'an app that was left open moves onto a new version when it comes back, but never while a message is half typed, and still lands on a tapped push', async (open) => {
      const db = createBackend();
      db.doc_messages = [docMessage('d1', MEMBER, 'Hi Doc', 9)];
      const page = await open(db, DOC, viewport);
      const bundle = /index-[0-9a-f]+\.js/;
      let version = null;
      const root = new URL(`${base}/`).pathname;
      await page.route((u) => u.pathname === root, async (route) => {
        const html = await (await route.fetch()).text();
        await route.fulfill({ contentType: 'text/html', body: version ? html.replace(bundle, `index-${version}.js`) : html });
      });
      const real = await page.evaluate(() => [...document.scripts].map((x) => x.src).find((x) => /_expo/.test(x)));
      await page.route(/index-0+\d\.js/, async (route) => route.fulfill({ contentType: 'text/javascript', body: await (await page.request.get(real)).text() }));
      const running = () => page.evaluate((re) => [...document.scripts].map((x) => x.src).join().match(new RegExp(re))[0], bundle.source).catch(() => '');
      const comeBack = async () => {
        await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
        await page.waitForTimeout(3000);
      };
      await comeBack();
      const sameVersionStays = real.endsWith(await running());
      await page.getByTestId('open-group-chat').click();
      await page.locator('#group-chat-input-field').fill('half typed');
      version = '01';
      await comeBack();
      const draftKept = real.endsWith(await running()) && (await page.locator('#group-chat-input-field').inputValue()) === 'half typed';
      await page.locator('#group-chat-input-field').fill('');
      await page.locator('#group-chat-input-field').blur();
      await comeBack();
      const moved = (await running()) === 'index-01.js';
      const sameScreen = await page.locator('#group-chat-input-field').waitFor({ timeout: 8000 }).then(() => true, () => false);
      version = '02';
      await tapPush(page, base, `notif=message&id=${MEMBER}`);
      await comeBack();
      return {
        sameVersionStays, draftKept, moved, sameScreen,
        movedOnPush: (await running()) === 'index-02.js',
        landsOnPush: (await page.getByTestId('docs-inbox-thread-back').waitFor({ timeout: 8000 }).then(() => true, () => false)) && (await page.getByTestId('docs-inbox-thread-back').isVisible()) && (await fullScreen(page)).ok,
      };
    });

    // Every scroll area on top of the screen, with how far it can move, and
    // where the header and tabs sit before and after it does.
    const SCREENS = ['tab-COMMUNITY', 'tab-YOUR WORKOUTS', "tab-DOC'S COWS", 'tab-THE DECK', 'open-group-chat', 'open-search', 'open-notifications', 'composer-bar', 'open-sidebar',
      ...['profile', 'memberships', 'workouts', 'invite', 'trophy-case', 'movement-vault', 'schedule', 'settings', 'docs-inbox', 'admin-roster', 'member-manager', 'switchover-admin', 'push-setup', 'announcements'].map((k) => `sidebar-${k}`)];
    [0, 1, 2].forEach((part) => check(`scroll-every-screen-${part + 1}-${size}`, 'every screen has room to move under a finger, and only its content moves', async (open) => {
      const page = await open(createBackend(), DOC, viewport);
      page.setDefaultTimeout(6000);
      const out = {};
      const seen = {};
      for (const name of SCREENS.filter((_, i) => i % 3 === part)) {
        await page.goto(`${base}/`);
        await page.getByTestId('open-sidebar').waitFor({ timeout: 15000 });
        await page.waitForTimeout(400);
        if (name.startsWith('sidebar-')) { await page.getByTestId('open-sidebar').click(); await page.waitForTimeout(300); }
        await (name.startsWith('tab-') ? page.getByRole('tab', { name: name.slice(4) }) : page.getByTestId(name).first()).click();
        await page.waitForTimeout(600);
        const r = await page.evaluate(() => {
          const area = [...document.querySelectorAll('div')].filter((e) => {
            const b = e.getBoundingClientRect();
            return getComputedStyle(e).overflowY === 'auto' && b.height > 100 && b.width > 200 && e.contains(document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2));
          }).pop();
          if (!area) return { room: 0 };
          const shell = () => JSON.stringify([document.getElementById('root'), document.querySelector('[role="tablist"]'), area].map((e) => e.getBoundingClientRect()));
          const before = shell();
          const start = area.scrollTop;
          area.scrollBy(0, 40);
          if (area.scrollTop === start) area.scrollBy(0, -40);
          return { room: area.scrollHeight - area.clientHeight, moved: area.scrollTop !== start, shellStill: shell() === before && scrollY === 0 };
        });
        seen[name] = r.room;
        out[name] = r.room >= 1 && r.moved && r.shellStill;
      }
      return { ...out, _: seen };
    }));

    // Every screen opened from a tab, the menu, the bell, search or another
    // screen: BACK sits in the top left, and tapping it puts whatever was
    // tapped to get there back under the finger. Each row is a way in.
    const MENU = 'open-sidebar';
    const TRAILS = [
      ...['profile', 'memberships', 'workouts', 'invite', 'trophy-case', 'movement-vault', 'schedule', 'settings', 'docs-inbox', 'admin-roster', 'member-manager', 'founding-fifty-admin', 'content-library', 'email-admin', 'switchover-admin', 'push-setup', 'announcements'].map((k) => [DOC, MENU, `sidebar-${k}`]),
      [MEMBER, MENU, 'sidebar-message'],
      [MEMBER, 'open-group-chat', 'group-chat-message-media-m1'],
      [MEMBER, 'open-notifications'], [MEMBER, 'open-search'], [MEMBER, 'composer-bar'],
      [MEMBER, 'post-card-p1'], [MEMBER, 'story-ring-doc'],
      [MEMBER, 'tab YOUR WORKOUTS', 'this-week-row-mon', 'lookup-movement'],
      [MEMBER, 'tab YOUR WORKOUTS', 'this-week-row-mon', 'text LOG RESULTS'],
      [MEMBER, 'tab YOUR WORKOUTS', 'this-week-row-wed'],
      [MEMBER, 'tab YOUR WORKOUTS', 'this-week-row-mon', 'complete-circle'],
      [DOC, MENU, 'sidebar-docs-inbox', `docs-inbox-thread-${MEMBER}`],
      [DOC, MENU, 'sidebar-docs-inbox', 'docs-inbox-new-message'],
      [DOC, MENU, 'sidebar-movement-vault', '^vault-movement-'],
      [DOC, MENU, 'sidebar-content-library', 'content-tab-weekend?', 'content-new-workout'],
      [DOC, MENU, 'sidebar-content-library', 'content-archive-toggle?', 'content-archived-weapon-x'],
      [MEMBER, MENU, 'sidebar-workouts', 'my-workouts-section-deck?', '^my-workout-', 'completion-card-preview'],
    ];
    [0, 1, 2, 3].forEach((part) => check(`back-every-screen-${part + 1}-${size}`, 'every screen has BACK in the top left, and it returns to where the member came from', async (open) => {
      const db = Object.assign(createBackend(), { scheduled_weeks: [scheduledWeek(-1)] });
      db.doc_messages = [docMessage('d1', MEMBER, 'Hi Doc', 60)];
      db.group_chat_messages = [{ ...chatMessage('m1', OTHER, '', 60), media_url: GIF_URL, media_type: 'image', media_width: 150, media_height: 100 }];
      db.deck_completions = [{ id: 'dc1', user_id: MEMBER, card_id: 'A-spade', completed_at: ago(600), rounds: '', reps: null, time_taken: '', kettlebell_kg: null, media_url: null, media_type: null, edited_at: null, notes: 'Good one', movement_weights: {}, is_pb: false }];
      db.posts = [{ id: 'p1', author_id: OTHER, kind: 'text', category: 'General', title: 'Hello', body: 'First post', created_at: ago(90), pinned: false, profiles: { display_name: NAMES[OTHER], avatar_url: null }, community_comments: [], community_reactions: [] }];
      db.stories_feed = [{ id: 's1', media_url: GIF_URL, media_type: 'photo', created_at: ago(30) }];
      const out = {};
      const pages = {};
      for (const [user, ...trail] of TRAILS.filter((_, i) => i % 4 === part)) {
        const page = (pages[user] ||= await open(db, user, viewport));
        page.setDefaultTimeout(6000);
        const name = trail.filter((t) => !t.endsWith('?')).pop();
        const find = (t) => {
          const id = t.replace(/\?$/, '');
          const loc = id.startsWith('tab ') ? page.getByRole('tab', { name: id.slice(4) })
            : id.startsWith('text ') ? page.getByText(id.slice(5), { exact: true })
              : id.startsWith('^') ? page.locator(`[data-testid^="${id.slice(1)}"]`) : page.getByTestId(id);
          return loc.filter({ visible: true });
        };
        try {
          await page.goto(`${base}/`);
          await page.getByTestId('open-sidebar').waitFor({ timeout: 15000 });
          await page.waitForTimeout(500);
          const opened = [];
          for (const t of trail) {
            const target = t.startsWith('^') ? find(t).first() : find(t).last();
            await target.click();
            await page.waitForTimeout(600);
            if (!t.startsWith('tab ') && !t.endsWith('?')) opened.push(target);
          }
          let ok = true;
          for (const target of opened.reverse()) {
            const at = await page.evaluate(() => {
              for (const el of document.querySelectorAll('[data-testid]')) {
                const b = el.getBoundingClientRect();
                if (!b.width || b.left < 0 || b.left > 40 || b.top < 0 || b.top > 150) continue;
                if (el.innerText.trim().split('\n').pop() !== 'BACK' && el.dataset.testid !== 'docs-cows-back' && el.dataset.testid !== 'close-sidebar') continue;
                const p = { x: b.left + b.width / 2, y: b.top + b.height / 2 };
                if (el.contains(document.elementFromPoint(p.x, p.y))) return p;
              }
              return null;
            });
            if (!at) { ok = 'no BACK'; break; }
            await page.touchscreen.tap(at.x, at.y);
            await page.waitForTimeout(700);
            const back = await target.evaluate((el) => {
              const b = el.getBoundingClientRect();
              return el.contains(document.elementFromPoint(b.left + b.width / 2, b.top + Math.min(b.height / 2, 200)));
            }).catch(() => false);
            if (!back) { ok = 'BACK landed elsewhere'; break; }
          }
          out[`${name}${user === DOC ? '' : ' '}`] = ok;
        } catch (e) {
          out[name] = String(e.message).split('\n')[0];
        }
      }
      return out;
    }));

    // A message deleted on the server by anything but the app itself, like the
    // launch wipe, while this device still has it saved.
    for (const kind of ['chat', 'message-doc']) check(`cache-purge-${kind}-${size}`, 'a saved message the server no longer has shows only until the server answers, and never comes back', async (open) => {
      const db = createBackend();
      const chat = kind === 'chat';
      const table = chat ? 'group_chat_messages' : 'doc_messages';
      const key = chat ? 'docsfitness.groupChatCache.v2' : 'docsfitness.myDocThreadCache.v1';
      const row = (id) => (chat ? `group-chat-message-${id}` : `message-bubble-${id}`);
      const make = chat ? chatMessage : docMessage;
      db[table] = [make('gone1', OTHER, 'Old test message', 90), make('stays', DOC, 'A real message', 60), make('gone2', MEMBER, 'Newest test message', 30)];
      const hold = { GET: null, POST: null };
      const holdNext = (method) => {
        let release;
        hold[method] = new Promise((r) => { release = r; });
        return () => { hold[method] = null; release(); };
      };
      const page = await open(db, MEMBER, viewport, async (p) => {
        await p.route(`**/rest/v1/${table}**`, async (route) => {
          await hold[route.request().method()];
          await route.fallback().catch(() => {});
        });
        await p.addInitScript(() => {
          if (sessionStorage.getItem('seeded')) return;
          sessionStorage.setItem('seeded', '1');
          localStorage.setItem('docsfitness.groupChatCache.v1', JSON.stringify({ messages: [], pinnedPrompt: 'Old', muted: false, hasMoreOlder: false }));
        });
      });
      const has = (id) => page.getByTestId(row(id)).isVisible();
      const saved = () => page.evaluate((k) => localStorage.getItem(k) || '', key);
      const reload = async () => {
        await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
        await page.getByTestId('open-sidebar').waitFor();
        await page.waitForTimeout(1200);
        const alert = page.getByTestId('alert-backdrop');
        if (await alert.isVisible()) await alert.click({ position: { x: 5, y: 5 } });
      };
      const close = async () => {
        await page.getByTestId(chat ? 'close-group-chat' : 'close-messages').click();
        if (!chat) await page.getByTestId('close-sidebar').click();
        await page.waitForTimeout(400);
      };
      const oldCacheCleared = await page.evaluate(() => localStorage.getItem('docsfitness.groupChatCache.v1') === null);
      const savedFirst = (await saved()).includes('Newest test message');

      // The server is wiped, and its answer is slow the next time the app opens.
      db[table] = db[table].filter((m) => m.id === 'stays');
      let release = holdNext('GET');
      await reload();
      await openScreen(page, kind);
      const cacheShowsAtOnce = (await has('gone1')) && (await has('gone2')) && (await has('stays'));
      await shot(page, `cache-purge-${kind}-before-${size}`);
      await page.getByTestId(row('stays')).evaluate((n) => { n.dataset.same = '1'; });
      let releaseSend = () => {};
      if (chat) {
        releaseSend = holdNext('POST');
        await page.locator('#group-chat-input-field').fill('Sent just now');
        await page.getByTestId('group-chat-send').click();
        await page.getByText('Sent just now', { exact: true }).waitFor();
      }
      release();
      await page.getByTestId(row('gone2')).waitFor({ state: 'detached', timeout: 5000 });
      await page.waitForTimeout(400);
      const purged = !(await has('gone1')) && (await has('stays'));
      const notRedrawn = await page.getByTestId(row('stays')).evaluate((n) => n.dataset.same === '1');
      const mine = page.getByText('Sent just now', { exact: true });
      const sendingKept = !chat || (await mine.count()) === 1;
      releaseSend();
      await page.waitForTimeout(500);
      const sentOnce = !chat || (await mine.count()) === 1;
      await shot(page, `cache-purge-${kind}-after-${size}`);
      const savedClean = !(await saved()).includes('test message');

      // Reopened, and the app started again, both before the server answers.
      await close();
      release = holdNext('GET');
      await openScreen(page, kind);
      const goneOnReopen = !(await has('gone1')) && !(await has('gone2')) && (await has('stays'));
      release();
      release = holdNext('GET');
      await reload();
      await openScreen(page, kind);
      const goneAfterRestart = !(await has('gone1')) && !(await has('gone2')) && (await has('stays'));
      release();
      await page.waitForTimeout(500);

      // Nothing left on the server at all.
      await close();
      db[table] = [];
      await openScreen(page, kind);
      await page.getByTestId(chat ? 'group-chat-welcome-card' : 'thread-empty-state').waitFor({ timeout: 5000 });
      const emptySaved = JSON.parse(await saved()).messages.length === 0;
      return { oldCacheCleared, savedFirst, cacheShowsAtOnce, purged, notRedrawn, sendingKept, sentOnce, savedClean, goneOnReopen, goneAfterRestart, emptySaved };
    });

    check(`scroll-always-${size}`, 'every conversation moves under a finger, with one message, none, or many', async (open) => {
      const out = {};
      const seen = {};
      for (const count of [0, 2, 40]) {
        const db = createBackend();
        const ids = Array.from({ length: count }, (_, i) => i);
        db.doc_messages = ids.map((i) => docMessage(`d${i}`, i % 2 ? DOC : MEMBER, `Message ${i}`, 60 - i));
        db.group_chat_messages = ids.map((i) => chatMessage(`g${i}`, i % 2 ? OTHER : MEMBER, `Message ${i}`, 60 - i));
        for (const [screen, user] of [['chat', MEMBER], ['message-doc', MEMBER], ['inbox', DOC]]) {
          if (count === 0 && screen === 'inbox') continue; // no thread to list yet
          const page = await open(db, user, viewport);
          await openScreen(page, screen);
          const d = await dragList(page, screen === 'chat' ? 'group-chat-list' : 'doc-thread-list');
          seen[`${screen}-${count}`] = d;
          out[`${screen}-${count}`] = count === 40 ? d.moved > 100 : d.moved > 0 && d.room <= 2;
        }
      }
      return { ...out, _: seen };
    });

    for (const [kind, openLog, table] of [['workout', openWorkoutLog, 'wod_completions'], ['deck', openDeckLog, 'deck_completions']]) {
      check(`logs-${kind}-notes-and-gif-${size}`, 'LOG RESULTS asks for notes only, takes a GIF, and shows it playing on the posted card and in My Completed Workouts with no RESULTS line', async (open) => {
        const db = createBackend();
        const page = await open(db, MEMBER, viewport);
        await openLog(page);
        await shot(page, `logs-${kind}-open-${size}`);
        const notes = page.locator('#log-results-notes-input');
        const measure = () => notes.evaluate((el) => ({ h: el.clientHeight, inside: el.scrollHeight - el.clientHeight, placeholder: el.placeholder }));
        const atOpen = await measure();
        const boxes = await page.locator('#log-results-rounds-input, #log-results-reps-input, #log-results-time-input, #log-results-kettlebell-input').count();
        const order = (await bodyText(page)).split('PHOTO / VIDEO / GIF')[1] || '';
        const row = await Promise.all(['media-add', 'media-add-gif'].map((id) => page.getByTestId(id).boundingBox()));
        await notes.click();
        await notes.pressSequentially('Swings with the 24.', { delay: 5 });
        for (let i = 0; i < 12; i++) await page.keyboard.press('Enter');
        await notes.pressSequentially('Felt great.', { delay: 5 });
        const grown = await measure();
        await notes.fill('Swings with the 24. Felt great.');
        await page.waitForTimeout(150);
        const shrunk = await measure();
        // Straight from typing to the GIF button, keyboard still up.
        await setKeyboard(page, 300);
        await page.getByTestId('media-add-gif').click();
        await page.waitForTimeout(400);
        const opened = await page.getByTestId('gif-picker').isVisible();
        await page.getByTestId('gif-picker-search').click();
        await setKeyboard(page, 300);
        await page.waitForTimeout(500);
        await shot(page, `logs-${kind}-gif-search-${size}`);
        const fits = await page.evaluate(() => {
          const p = document.querySelector('[data-testid="gif-picker"]').getBoundingClientRect();
          const r = document.getElementById('root').getBoundingClientRect();
          return p.bottom <= r.bottom + 1 && p.top >= r.top;
        });
        await page.getByTestId('gif-picker-result-g1').click();
        await setKeyboard(page, 0);
        await page.waitForTimeout(400);
        const preview = await isPlaying(page, 'media-preview');
        await shot(page, `logs-${kind}-gif-chosen-${size}`);
        await page.getByTestId('media-remove').click();
        const removed = (await page.getByTestId('media-preview').count()) === 0;
        await page.getByTestId('media-add-gif').click();
        await page.getByTestId('gif-picker-result-g1').click();
        await postIt(page);
        const saved = db[table][0] || {};
        const post = db.posts[0] || {};
        if (kind === 'deck') await page.getByTestId('deck-upsell-close').click();
        await page.getByTestId('close-log-results').click();
        if (kind === 'deck') {
          await page.getByTestId('deck-card-close').last().click();
        }
        // The same card also sits under the workout itself, so look at Community's.
        await page.getByRole('tab', { name: /COMMUNITY/ }).click();
        await page.waitForTimeout(700);
        const cardPlays = await isPlaying(page.getByTestId('posts-feed'), `post-media-${post.id}`);
        const cardText = await page.getByTestId('posts-feed').getByTestId(`post-card-${post.id}`).innerText();
        await shot(page, `logs-${kind}-posted-card-${size}`);
        await openMenu(page);
        await page.getByTestId('sidebar-workouts').click();
        if (kind === 'deck') await page.getByTestId('my-workouts-section-deck').click();
        await page.locator('[data-testid^="my-workout-"]').first().click();
        await page.waitForTimeout(700);
        const panelPlays = await isPlaying(page, 'detail-panel-media');
        const saidNothing = await page.getByTestId('detail-panel-no-results').count();
        await shot(page, `logs-${kind}-completed-panel-${size}`);
        return {
          noNumberBoxes: boxes === 0,
          placeholderExact: atOpen.placeholder === NOTES_LINES,
          placeholderFits: atOpen.inside <= 0,
          aboutEightLines: atOpen.h >= 176 && atOpen.h <= 220,
          growsAndShrinks: grown.h > atOpen.h + 60 && grown.inside <= 0 && shrunk.h === atOpen.h,
          sideBySideButtons: /^\s*\+ PHOTO OR VIDEO\s+\+ GIF/.test(order) && row[0].y === row[1].y && row[1].x > row[0].x,
          oneTapOpensGifs: opened,
          gifPickerFitsAboveKeyboard: fits,
          previewPlays: preview,
          canRemove: removed,
          savedWithLog: saved.media_type === 'gif' && saved.media_url === GIF_URL,
          savedOnPost: post.media_type === 'gif' && post.media_url === GIF_URL,
          cardPlays,
          noResultsLine: !post.workout_results_line && !/RESULTS/.test(cardText),
          panelPlays,
          panelDoesNotSayNothingLogged: saidNothing === 0,
          _: { atOpen, grown, shrunk, cardText },
        };
      });
    }

    check(`logs-old-numbers-kept-${size}`, 'a log and post already saved with numbers keep them, PB included, after the notes are edited', async (open) => {
      const db = createBackend();
      const page = await open(db, MEMBER, viewport);
      await openWorkoutLog(page);
      await page.locator('#log-results-notes-input').fill('First try');
      await postIt(page);
      Object.assign(db.wod_completions[0], { rounds: '14', reps: '3', time_taken: '9:42', kettlebell_kg: '24kg', is_pb: true });
      Object.assign(db.posts[0], { workout_results_line: 'RESULTS: 24kg · 14 rounds + 3 · 9:42', is_pb: true });
      // Filed the way posts were before attempts had ids.
      const day = new Date(db.wod_completions[0].workout_timestamp);
      db.posts[0].linked_workout_day_key = `wod:${db.wod_completions[0].day_key}:${day.getFullYear()}-${day.getMonth() + 1}-${day.getDate()}`;
      await page.goto(`${base}/`, { waitUntil: 'networkidle' });
      await page.waitForTimeout(700);
      await openMyWorkouts(page, 'workout');
      await page.locator('[data-testid^="my-workout-wod-"]').first().click();
      await page.getByTestId('detail-panel-edit').click();
      await page.locator('#log-results-notes-input').fill('First try, edited');
      await page.getByTestId('save-results').click();
      await page.waitForTimeout(1500);
      const row = db.wod_completions[0];
      const post = db.posts[0];
      const cardText = await page.getByTestId(`post-card-${post.id}`).textContent();
      return {
        logKept: [row.rounds, row.reps, row.time_taken, row.kettlebell_kg].join() === '14,3,9:42,24kg' && row.is_pb === true,
        onePost: db.posts.length === 1 && post.workout_notes === 'First try, edited',
        postKept: post.workout_results_line === 'RESULTS: 24kg · 14 rounds + 3 · 9:42' && post.is_pb === true,
        cardShowsThem: cardText.includes('24kg · 14 rounds + 3 · 9:42'),
        _: { row, post },
      };
    });

    for (const [kind, openLog, table, slot] of [['workout', openWorkoutLog, 'wod_completions', 'day_key'], ['deck', openDeckLog, 'deck_completions', 'card_id']]) {
      for (const oldLimit of [false, true]) {
        const name = `attempts-${kind}-twice${oldLimit ? '-before-migration' : ''}-${size}`;
        check(name, 'a second log is its own row, LAST TIME shows the first, both sit in My Completed Workouts, and editing or deleting one leaves the other alone', async (open) => {
          const db = createBackend();
          db.oneLogPerWorkout = oldLimit;
          const page = await open(db, MEMBER, viewport);
          await openLog(page);
          const nothingFirstTime = (await page.getByTestId('log-results-last-time').count()) === 0;
          await page.locator('#log-results-notes-input').fill('placeholder');
          await page.getByTestId('save-results').click();
          await page.waitForTimeout(700);
          // Make that one last week's, with a long note and a GIF.
          const week = 7 * 86400000;
          const longNotes = 'Two 16kg bells for the swings and one 20kg for the squats. Form got shaky in the last three rounds, so I broke the push ups into sets of five and rested before the run. Next time start slower and finish with the 24.';
          Object.assign(db[table][0], {
            notes: longNotes, media_url: GIF_URL, media_type: 'gif', completed_at: new Date(Date.now() - week).toISOString(),
            ...(kind === 'workout' ? { workout_timestamp: db[table][0].workout_timestamp - week, date_label: 'LAST WEEK' } : {}),
          });
          const first = JSON.stringify(db[table][0]);
          await page.goto(`${base}/`, { waitUntil: 'networkidle' });
          await page.waitForTimeout(700);
          const menuCount = async () => {
            await openMenu(page);
            const text = await page.getByTestId('sidebar-workouts').innerText();
            await page.getByTestId('close-sidebar').click();
            await page.waitForTimeout(300);
            return text.replace(/\s+/g, ' ');
          };
          const countBefore = await menuCount();

          await openLog(page);
          await page.waitForTimeout(700);
          const last = page.getByTestId('log-results-last-time');
          const lastText = await last.innerText();
          const belowHowTo = await page.evaluate(() => {
            const how = [...document.querySelectorAll('*')].filter((e) => e.children.length === 0 && e.textContent === 'HOW TO DO IT').pop();
            const box = document.querySelector('[data-testid="log-results-last-time"]').getBoundingClientRect();
            return !how || box.top > how.getBoundingClientRect().bottom - 1;
          });
          const thumb = await page.getByTestId('last-time-media').boundingBox();
          await shot(page, `${name}-last-time`);
          const height = (await page.getByTestId('last-time-notes').boundingBox()).height;
          await page.getByTestId('last-time-toggle').click();
          const expanded = (await page.getByTestId('last-time-notes').boundingBox()).height > height + 20;
          await page.getByTestId('last-time-toggle').click();
          const startsEmpty = (await page.locator('#log-results-notes-input').inputValue()) === '';
          await page.locator('#log-results-notes-input').fill('Beat it. Used the 24 all the way.');
          await page.getByTestId('save-results').click();
          await page.waitForTimeout(700);
          // Saving again on the same visit is still the same attempt.
          await page.locator('#log-results-notes-input').fill('Beat it. Used the 24 the whole way.');
          await page.getByTestId('save-results').click();
          await page.waitForTimeout(700);
          const afterSecond = db[table].map((r) => ({ ...r }));
          await page.getByTestId('close-log-results').click();
          if (kind === 'deck') {
            await page.getByTestId('deck-card-close').last().click();
            await page.waitForTimeout(400);
          }
          const countAfter = await menuCount();

          await openMyWorkouts(page, kind);
          await page.waitForTimeout(700);
          const lines = page.locator('[data-testid^="my-workout-attempt-"]');
          const attemptText = await lines.allInnerTexts();
          const groups = await page.locator('[data-testid^="my-workout-group-"]').count();
          await shot(page, `${name}-history`);
          // Edit the older one.
          await lines.nth(1).click();
          await page.waitForTimeout(500);
          await shot(page, `${name}-panel`);
          await page.getByTestId('detail-panel-edit').click();
          const editShowsOwn = (await page.locator('#log-results-notes-input').inputValue()) === longNotes;
          await page.locator('#log-results-notes-input').fill('Older one, edited');
          await page.getByTestId('save-results').click();
          await page.waitForTimeout(700);
          await page.getByTestId('close-log-results').click();
          await page.waitForTimeout(400);
          const panelFollows = (await page.getByTestId('detail-panel-notes').innerText()).includes('Older one, edited');
          const edited = db[table].map((r) => ({ ...r }));
          await page.getByTestId('detail-panel-close').click();
          await page.waitForTimeout(500);
          // Delete the newer one.
          await lines.nth(0).click();
          await page.waitForTimeout(400);
          await page.getByTestId('detail-panel-remove').click();
          await page.waitForTimeout(300);
          await page.getByTestId('alert-backdrop').getByText('REMOVE', { exact: true }).click();
          await page.waitForTimeout(7200);
          const left = db[table];
          await page.getByTestId('close-my-workouts').click().catch(() => {});
          return {
            nothingFirstTime,
            lastTimeShown: /LAST TIME/.test(lastText) && lastText.includes('Two 16kg bells') && /\b20\d\d\b/.test(lastText),
            belowHowTo,
            thumbnail: thumb.width === 64 && thumb.height === 64,
            expanded,
            startsEmpty,
            twoRows: afterSecond.length === 2 && afterSecond[1].notes === 'Beat it. Used the 24 the whole way.',
            firstUntouched: JSON.stringify(afterSecond[0]) === first,
            newNameOnlyWhenNeeded: oldLimit ? afterSecond[1][slot] === `${afterSecond[0][slot]}#${afterSecond[1].id}` : afterSecond[1][slot] === afterSecond[0][slot],
            // The same workout in a new week counts again; the same card never does.
            menuCount: /\b1\b/.test(countBefore) && (kind === 'workout' ? /\b2\b/ : /\b1\b/).test(countAfter),
            oneGroupTwoAttempts: groups === 1 && attemptText.length === 2 && attemptText[0].includes('Beat it') && attemptText[1].includes('Two 16kg'),
            editShowsOwn,
            panelFollows,
            onlyThatOneEdited: edited[0].notes === 'Older one, edited' && edited[0].media_url === GIF_URL && edited[1].notes === 'Beat it. Used the 24 the whole way.' && !edited[1].edited_at,
            onlyThatOneDeleted: left.length === 1 && left[0].id === JSON.parse(first).id,
            alwaysById: db.logWrites.filter((w) => w.method !== 'POST').every((w) => w.id && !w.slot),
            _: { lastText, attemptText, countBefore, countAfter, writes: db.logWrites },
          };
        });
      }

      const isVideo = kind === 'deck';
      check(`attempts-${kind}-${isVideo ? 'video' : 'photo'}-saved-${size}`, 'a saved log uploads its photo or video once, shows it in My Completed Workouts, and a later post reuses that same file', async (open) => {
        const db = createBackend();
        const page = await open(db, MEMBER, viewport);
        await openLog(page);
        await page.locator('#log-results-notes-input').fill('With proof');
        await pickFile(page, isVideo ? VIDEO : PHOTO);
        await page.getByTestId('save-results').click();
        await page.waitForTimeout(1200);
        const row = { ...db[table][0] };
        const uploadsOnSave = db.uploads.length;
        if (kind === 'deck') await page.getByTestId('deck-upsell-close').click();
        await postIt(page);
        const post = db.posts[0] || {};
        const postReuses = db.uploads.length === 1 && post.media_url === row.media_url;
        db.posts = [];
        await page.goto(`${base}/`, { waitUntil: 'networkidle' });
        await page.waitForTimeout(700);
        await openMyWorkouts(page, kind);
        await page.locator('[data-testid^="my-workout-"]').first().click();
        await page.waitForTimeout(1500);
        const media = page.getByTestId('detail-panel-media').first();
        await media.scrollIntoViewIfNeeded();
        await page.waitForTimeout(500);
        const real = isVideo || await media.evaluate((el) => [el, ...el.querySelectorAll('*')].some((n) => (getComputedStyle(n).backgroundImage || '').includes('/storage/v1/object/public/') || (n.tagName === 'IMG' && n.naturalWidth > 100)));
        await shot(page, `attempts-${kind}-saved-media-${size}`);
        // Posting it from here later still uses the same file.
        await page.getByTestId('detail-panel-edit').click();
        await page.waitForTimeout(500);
        await postIt(page);
        return {
          uploadedOnSave: uploadsOnSave === 1,
          realAddress: /^https:.*\/storage\/v1\/object\/public\/community-media\//.test(row.media_url || '') && row.media_type === (isVideo ? 'video' : 'image'),
          postReuses,
          showsInHistory: real,
          laterPostReuses: db.uploads.length === 1 && db.posts[0]?.media_url === row.media_url,
          _: { row, uploads: db.uploads },
        };
      });
    }

    check(`week-reset-${size}`, 'a new week starts with nothing done, one logged workout marks only that week, COMPLETED never deletes, and each week counts once', async (open) => {
      const db = createBackend();
      // Last week in full: one placed by its workout day, one only by its
      // written date, one only by when it was logged, one logged the day after.
      db.wod_completions = [
        wodRow('a', 'mon', weekday(-1)),
        wodRow('b', 'tue', weekday(-1, 1), { workout_timestamp: 0, completed_at: weekday(0, 0).toISOString() }),
        wodRow('c', 'thu', weekday(-1, 3), { workout_timestamp: 0, date_label: '' }),
        wodRow('d', 'fri', weekday(-1, 4), { completed_at: new Date(weekday(0).getTime() + 3600000).toISOString() }),
      ];
      const before = JSON.stringify(db.wod_completions);
      const page = await open(db, MEMBER, viewport, startClock(TEST_MONDAY));
      const menuBefore = await menuNumber(page);
      const noFireYet = !db.badge_grants.some((g) => g.badge_id === 'on_fire');
      await page.getByRole('tab', { name: /YOUR WORKOUTS/ }).click();
      await page.getByTestId('this-week-row-mon').filter({ visible: true }).waitFor();
      await page.waitForTimeout(500);
      const freshWeek = await checksShown(page);
      await shot(page, `week-fresh-${size}`);
      await page.getByTestId('this-week-row-mon').filter({ visible: true }).click();
      const complete = page.getByTestId('complete-circle').filter({ visible: true });
      await complete.scrollIntoViewIfNeeded();
      const startsOpen = (await complete.innerText()).trim() === 'MARK COMPLETE' && (await page.getByTestId('do-this-one-again').count()) === 0;
      await complete.click();
      await page.waitForTimeout(700);
      await page.getByTestId('completion-share-card-close').click().catch(() => {});
      await page.waitForTimeout(500);
      const isDone = (await complete.innerText()).includes('COMPLETED');
      for (let i = 0; i < 3; i++) await complete.click({ force: true });
      await page.waitForTimeout(500);
      const stillDone = (await complete.innerText()).includes('COMPLETED') && !(await page.getByTestId('undo-toast').isVisible().catch(() => false));
      await page.getByTestId('do-this-one-again').scrollIntoViewIfNeeded();
      await shot(page, `week-completed-${size}`);
      await page.getByTestId('do-this-one-again').click();
      await page.locator('#log-results-notes-input').waitFor();
      await page.waitForTimeout(500);
      const last = await page.getByTestId('log-results-last-time').innerText();
      await shot(page, `week-last-time-no-notes-${size}`);
      await page.locator('#log-results-notes-input').fill('Second go this week');
      await page.getByTestId('save-results').click();
      await page.waitForTimeout(700);
      await page.getByTestId('close-log-results').click();
      await page.waitForTimeout(400);
      await page.getByTestId('docs-cows-back').click();
      await page.waitForTimeout(300);
      const menuAfter = await menuNumber(page);
      await openMyWorkouts(page, 'workout');
      const history = await page.getByTestId('my-workouts-screen').innerText();
      await shot(page, `week-history-${size}`);
      const monday = db.wod_completions.slice(4);
      return {
        oldRowsUntouched: JSON.stringify(db.wod_completions.slice(0, 4)) === before,
        neverDeleted: db.logWrites.every((w) => w.method === 'POST'),
        freshWeek: freshWeek === '',
        noFireYet,
        startsOpen,
        isDone,
        stillDone,
        lastTime: last.includes('MON, DEC 28, 2026') && last.includes('WEEK OF DEC 28') && last.includes('No notes'),
        twoNewRows: monday.length === 2 && monday.every((r) => r.day_key === 'mon' && r.workout_timestamp === weekday(0).getTime()) && monday[0].notes === '' && monday[1].notes === 'Second go this week',
        menuCounts: menuBefore === 4 && menuAfter === 5,
        weeksShown: history.includes('WEEK OF DEC 28') && history.includes('WEEK OF DEC 21') && history.includes('WODS · 5'),
        _: { freshWeek, last, menuBefore, menuAfter, history },
      };
    });

    check(`hundred-down-${size}`, 'HUNDRED DOWN counts Somble classes: three workouts with 97 brought over earn it on opening the app, with 96 they do not, and LEGACY is the same either way', async (open) => {
      const withCount = async (count) => {
        const db = createBackend();
        db.badge_celebrations = [...ALL_BADGES];
        db.profile = { legacy_starting_count: count };
        db.wod_completions = [1, 2, 3].map((n) => wodRow(`m${n}`, 'mon', weekday(-n)));
        const page = await open(db, MEMBER, viewport, startClock(TEST_MONDAY));
        await page.getByTestId('open-sidebar').click();
        await page.getByTestId('sidebar-trophy-case').click();
        const row = page.getByTestId('trophy-case-badge-hundred_down');
        await row.waitFor();
        await page.waitForTimeout(700);
        await row.evaluate((n) => n.scrollIntoView({ block: 'center' }));
        await shot(page, `hundred-down-${count}-${size}`);
        const keys = (id) => db.badge_grants.filter((g) => g.badge_id === id).map((g) => g.period_key).join();
        return { text: await row.innerText(), hundred: db.badge_grants.filter((g) => g.badge_id === 'hundred_down').length, legacy: keys('legacy') };
      };
      const [no, yes] = [await withCount(96), await withCount(97)];
      return {
        notAt99: no.hundred === 0 && /99 of 100/.test(no.text), at100: yes.hundred === 1 && /EARNED/.test(yes.text),
        legacySame: no.legacy === '50' && yes.legacy === '50', _: { no, yes },
      };
    });

    check(`week-every-week-counts-${size}`, 'fifty Mondays count fifty times, a second go in one week does not, and one hundred workouts earn HUNDRED DOWN', async (open) => {
      const db = createBackend();
      for (let n = 1; n <= 50; n++) {
        db.wod_completions.push(wodRow(`m${n}`, 'mon', weekday(-n)));
        if (n <= 48) db.wod_completions.push(wodRow(`t${n}`, 'tue', weekday(-n, 1)));
      }
      db.wod_completions.push(wodRow('again', 'mon', weekday(-1), { completed_at: weekday(-1, 2).toISOString() }));
      db.deck_completions = [deckRow('x', 'A-spade', weekday(-3)), deckRow('y', 'A-spade', weekday(-2)), deckRow('z', '2-spade', weekday(-1))];
      const page = await open(db, MEMBER, viewport, startClock(TEST_MONDAY));
      await page.waitForTimeout(500);
      const count = await menuNumber(page);
      const granted = db.badge_grants.map((g) => g.badge_id).sort().join();
      return { count: count === 100, badges: granted === 'day_one_doug,hundred_down', _: { count, granted } };
    });

    check(`week-on-fire-${size}`, 'ON FIRE needs four in this same week, and one already given this week is kept until Monday', async (open) => {
      const trophy = async (page) => {
        await page.getByTestId('open-sidebar').click();
        await page.getByTestId('sidebar-trophy-case').click();
        await page.getByTestId('trophy-case-badge-on_fire').waitFor();
        return page.getByTestId('trophy-case-badge-on_fire').innerText();
      };
      const spread = createBackend();
      spread.wod_completions = ['mon', 'tue', 'wed', 'thu', 'fri'].map((k, i) => wodRow(k, k, weekday(i === 0 ? 0 : -i, i)));
      const kept = createBackend();
      kept.wod_completions = spread.wod_completions;
      kept.badge_grants = [{ user_id: MEMBER, badge_id: 'on_fire', period_key: String(weekday(0).getTime()), granted_at: weekday(0).toISOString(), profiles: { display_name: 'Test Member' } }];
      const full = createBackend();
      full.wod_completions = ['mon', 'tue', 'wed', 'thu', 'fri'].map((k, i) => wodRow(k, k, weekday(0, i)));
      const clock = startClock('2027-01-01T18:00:00');
      const [a, b, c] = await Promise.all([spread, kept, full].map((db) => open(db, MEMBER, viewport, clock).then(trophy)));
      return {
        spreadIsOne: /1 of 5/.test(a) && !spread.badge_grants.some((g) => g.badge_id === 'on_fire'),
        keptStays: /5 of 5/.test(b),
        fullEarns: /5 of 5/.test(c) && full.badge_grants.some((g) => g.badge_id === 'on_fire'),
        _: { a, b, c },
      };
    });

    check(`community-in-person-${size}`, 'Community shows today\'s classes with sign up and the full schedule button, no days and no workouts, then the posts', async (open) => {
      const page = await open(Object.assign(createBackend(), { scheduled_weeks: [scheduledWeek()], posts: [makePost('p1', 0)], classes: classSessions(TEST_MONDAY) }), MEMBER, viewport, startClock(TEST_MONDAY));
      const community = page.getByTestId('community-scroll');
      await community.getByText('SIGN UP', { exact: true }).first().waitFor();
      await page.waitForTimeout(500);
      await shot(page, `community-in-person-${size}`);
      const order = await page.evaluate(() => ['crew-card', 'todays-classes', 'see-full-schedule', 'composer-bar', 'post-card-p1'].map((id) => document.querySelector(`[data-testid="${id}"]`)?.getBoundingClientRect().top));
      const today = (await community.getByTestId('todays-classes-date').innerText()).startsWith('TODAY');
      const noDays = (await community.getByTestId('date-strip').count()) + (await community.getByTestId('this-week-card').count()) === 0;
      await community.getByTestId('see-full-schedule').click();
      await page.waitForTimeout(500);
      const schedule = (await page.locator('body').innerText()).includes('BOATHOUSE SCHEDULE');
      return { inOrder: order.every((y, i) => y !== undefined && (i === 0 || y > order[i - 1])), signUps: (await community.getByText('SIGN UP', { exact: true }).count()) === 2, today, noDays, schedule, _: order };
    });

    check(`community-no-classes-loaded-${size}`, 'with no classes at all there is no empty card, only the full schedule button', async (open) => {
      const page = await open(createBackend(), MEMBER, viewport, startClock(TEST_MONDAY));
      await page.getByTestId('composer-bar').waitFor();
      await page.waitForTimeout(700);
      return { noCard: (await page.getByTestId('todays-classes-date').count()) === 0, schedule: await page.getByTestId('see-full-schedule').isVisible() };
    });

    const STORY = [{ id: 's1', media_url: 'https://x.supabase.co/storage/v1/object/public/a.jpg', media_type: 'photo', created_at: TEST_MONDAY, created_by: DOC }];
    const GOLD = 'rgb(229, 184, 11)';
    // The ring stands clear of the card on its left, and everything in the
    // card is on one line and inside it.
    const besideCard = (page, cardId, ringId = 'story-ring-doc') => page.evaluate(([cardId, ringId]) => {
      const box = (el) => el.getBoundingClientRect();
      const card = document.querySelector(`[data-testid="${cardId}"]`);
      const [c, r] = [box(card), box(document.querySelector(`[data-testid="${ringId}"]`))];
      const leaves = [...card.querySelectorAll('*')].filter((n) => !n.children.length && n.textContent.trim());
      const lines = leaves.map((n) => { const range = document.createRange(); range.selectNodeContents(n); return new Set([...range.getClientRects()].map((q) => Math.round(q.top))).size; });
      const parts = [...card.children].map(box);
      return {
        ringLeft: r.right < c.left, round: Math.abs(r.width - r.height) < 1, middle: Math.abs((r.top + r.bottom) / 2 - (c.top + c.bottom) / 2) < 2,
        oneLine: lines.every((n) => n === 1), inside: parts.concat(leaves.map(box)).every((p) => p.left >= c.left && p.right <= c.right + 0.5),
        apart: parts.every((p, i) => !i || p.left >= parts[i - 1].right - 0.5),
      };
    }, [cardId, ringId]);
    const ringColor = (page) => page.getByTestId('story-ring-doc').evaluate((n) => getComputedStyle(n).borderTopColor);

    check(`story-crew-${size}`, 'the ring sits beside the CREW banner with every badge on its one line, is gold until watched, gray after, and still gray when the app is opened again', async (open) => {
      const db = Object.assign(createBackend(), { stories_feed: STORY, classes: classSessions(TEST_MONDAY) });
      db.badge_grants = [['joker', ''], ['hundred_down', ''], ['cow_champ', 'a'], ['cow_champ', 'b'], ['legacy', '50']].map(([badge_id, period_key]) => ({ user_id: MEMBER, badge_id, period_key, granted_at: ago(9), profiles: { display_name: 'Test Member' } }));
      const page = await open(db, MEMBER, viewport, startClock(TEST_MONDAY));
      const layout = await besideCard(page, 'crew-card');
      const before = await ringColor(page);
      await shot(page, `story-crew-${size}`);
      await page.getByTestId('story-ring-doc').click();
      await page.getByTestId('story-photo').waitFor();
      const noDelete = (await page.getByTestId('story-delete').count()) === 0;
      await page.getByTestId('story-close').click();
      await page.waitForTimeout(300);
      const after = await ringColor(page);
      await shot(page, `story-crew-watched-${size}`);
      await page.goto(`${base}/`, { waitUntil: 'networkidle' });
      await page.getByTestId('story-ring-doc').waitFor();
      return { ...layout, gold: before === GOLD, gray: after === 'rgb(196, 200, 198)', stays: (await ringColor(page)) === after, noDelete, _: { before, after } };
    });

    check(`story-dockside-${size}`, 'the ring sits beside the DOCKSIDE banner, every subtitle on one line, and gives the join card', async (open) => {
      const result = {};
      for (const [kind, over] of [['online', LOCKED], ['booking', { subscription: LOCKED.subscription }], ['first', { profile: {}, subscription: { plan: null, status: null } }]]) {
        const page = await open(Object.assign(createBackend(), { stories_feed: STORY, classes: classSessions(TEST_MONDAY) }, over), MEMBER, viewport, startClock(TEST_MONDAY));
        const layout = await besideCard(page, 'dockside-card');
        result[kind] = Object.values(layout).every(Boolean);
        result._ = { ...result._, [kind]: [layout, await page.getByTestId('dockside-card').innerText()] };
        await shot(page, `story-dockside-${kind}-${size}`);
        if (kind !== 'online') continue;
        await page.getByTestId('story-ring-doc').click();
        await page.waitForTimeout(400);
        result.locked = (await page.getByTestId('story-photo').count()) === 0 && (await page.locator('body').innerText()).includes('Daily Story');
      }
      return result;
    });

    // The whole box takes the tap, not only the line of text in it, with the
    // home bar's room below it as on an installed iPhone.
    check(`comment-box-${size}`, 'one tap anywhere on the comment box focuses it, and a comment on someone else\'s post, on your own and a reply each show before the server answers', async (open) => {
      const post = (id, author, title) => ({ id, author_id: author, kind: 'text', category: 'General', title, body: 'Who is training today?', created_at: ago(90), pinned: false, edited_at: null, profiles: { display_name: NAMES[author], avatar_url: null }, community_comments: [], community_reactions: [] });
      const db = Object.assign(createBackend(), { commentDelay: 1500, posts: [post('theirs', OTHER, 'Morning crew'), post('mine', MEMBER, 'My first week')] });
      const page = await open(db, MEMBER, viewport);
      await page.addStyleTag({ content: ':root { --real-safe-bottom: 34px !important; }' });
      const box = page.locator('#post-detail-comment-input-field');
      const tapsOn = async () => {
        const missed = [];
        const pill = await box.evaluate((n) => { const r = n.parentElement.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
        for (const [spot, x, y] of [['top', 0.3, 0.1], ['middle', 0.5, 0.5], ['bottom', 0.3, 0.9], ['left', 0.03, 0.5], ['right', 0.97, 0.5]]) {
          await page.evaluate(() => document.activeElement.blur());
          await page.touchscreen.tap(pill.x + pill.w * x, pill.y + pill.h * y);
          await page.waitForTimeout(100);
          if (!(await isFocused(page, 'post-detail-comment-input-field'))) missed.push(spot);
        }
        return { missed, clear: Math.round(viewport.height - pill.y - pill.h) };
      };
      // How the thread looks right after the tap, with the server still busy.
      const send = async (text, name) => {
        await box.fill(text);
        await page.getByTestId('post-detail-send-comment').tap();
        await page.waitForTimeout(150);
        const at = await page.evaluate((t) => {
          const row = [...document.querySelectorAll('[id^="post-detail-comment-"]')].find((n) => n.tagName === 'DIV' && n.textContent.includes(t));
          const r = row?.getBoundingClientRect();
          return { shown: !!r && r.top >= 0 && r.bottom <= document.getElementById('post-detail-composer-keyboard-rise').getBoundingClientRect().top + 1, waiting: !!row?.querySelector('[data-testid^="comment-pending-"]'), left: r?.left, empty: document.getElementById('post-detail-comment-input-field').value === '' };
        }, text);
        await shot(page, `comment-${name}-${size}`);
        await page.locator('[data-testid^="comment-pending-"]').waitFor({ state: 'detached' });
        return at;
      };
      await page.getByTestId('post-card-theirs').click();
      await box.waitFor();
      const taps = await tapsOn();
      await shot(page, `comment-focused-${size}`);
      const loads = db.feedLoads;
      const theirs = await send('See you at 9:30', 'on-theirs');
      await page.locator('[data-testid^="comment-reply-"]').first().tap();
      const left = { banner: await page.getByTestId('post-detail-reply-banner').count() };
      const reply = await send('Bringing a friend', 'reply');
      // Everything half done here must be gone on the next post.
      await page.locator('[data-testid^="comment-reply-"]').first().tap();
      await box.fill('Never sent');
      await page.getByTestId('close-post-detail').click();
      await page.getByTestId('post-card-mine').click();
      await box.waitFor();
      const fresh = (await box.inputValue()) === '' && (await page.getByTestId('post-detail-reply-banner').count()) === 0;
      const own = await send('Thank you all', 'on-own');
      const good = (r) => r.shown && r.waiting && r.empty;
      return {
        everyTap: taps.missed.length === 0, clearsHomeBar: taps.clear >= 34,
        theirs: good(theirs), reply: good(reply) && reply.left > theirs.left && left.banner === 1, own: good(own), fresh,
        saved: db.posts[0].community_comments.length === 2 && db.posts[0].community_comments[1].parent_comment_id === db.posts[0].community_comments[0].id && db.posts[1].community_comments.length === 1,
        feedNotReloaded: db.feedLoads === loads,
        _: { taps, theirs, reply, own },
      };
    });

    check(`comment-refused-${size}`, 'a comment the server refuses comes off the thread, says so, and goes back in the box to send again', async (open) => {
      const db = Object.assign(createBackend(), { refuseComments: true, commentDelay: 700, posts: [{ id: 'p1', author_id: OTHER, kind: 'text', category: 'General', title: 'Hello', body: 'First post', created_at: ago(90), pinned: false, profiles: { display_name: NAMES[OTHER], avatar_url: null }, community_comments: [], community_reactions: [] }] });
      const page = await open(db, MEMBER, viewport);
      const box = page.locator('#post-detail-comment-input-field');
      await page.getByTestId('post-card-p1').click();
      await box.fill('Keep this text');
      await page.getByTestId('post-detail-send-comment').tap();
      await page.getByTestId('alert-backdrop').waitFor();
      const said = (await page.getByTestId('alert-backdrop').innerText()).includes("Your comment didn't post. Try again.");
      await shot(page, `comment-refused-${size}`);
      await page.getByTestId('alert-close').click();
      const back = (await box.inputValue()) === 'Keep this text' && (await page.getByText('No comments yet. Be the first.').count()) === 1;
      // Refused after the post was closed: the text waits for the next visit.
      await page.getByTestId('post-detail-send-comment').tap();
      await page.getByTestId('close-post-detail').click();
      await page.getByTestId('alert-close').click();
      await page.getByTestId('post-card-p1').click();
      await box.waitFor();
      await page.waitForTimeout(100);
      const kept = (await box.inputValue()) === 'Keep this text';
      db.refuseComments = false;
      await page.getByTestId('post-detail-send-comment').tap();
      await page.waitForTimeout(1200);
      return { said, back, kept, sends: db.posts[0].community_comments.length === 1 && db.posts[0].community_comments[0].body === 'Keep this text' };
    });

    for (const kind of ['wod', 'deck']) check(`post-follows-${kind}-${size}`, 'editing the notes of a posted workout from My Completed Workouts changes that same post and marks it edited, and a deleted post stays gone', async (open) => {
      const db = Object.assign(createBackend(), { scheduled_weeks: [scheduledWeek()] });
      const page = await open(db, MEMBER, viewport, startClock(TEST_MONDAY));
      await (kind === 'deck' ? openDeckLog : openWorkoutLog)(page);
      await page.locator('#log-results-notes-input').fill('Used the 16kg');
      await postIt(page);
      const posted = db.posts.map((p) => p.workout_notes).join();
      await page.goto(`${base}/`, { waitUntil: 'networkidle' });
      const edit = async (text, photo) => {
        await openMyWorkouts(page, kind);
        await page.locator(`[data-testid^="my-workout-${kind}-"]`).first().click();
        await page.getByText('EDIT NOTES OR PHOTO', { exact: true }).click();
        if (photo) await pickFile(page, PHOTO);
        else await page.locator('#log-results-notes-input').fill(text);
        await page.getByTestId('save-results').click();
        await page.waitForTimeout(1500);
      };
      await edit('Went up to the 20kg');
      await shot(page, `post-follows-${kind}-log-${size}`);
      const row = db.posts[0];
      const once = db.posts.length === 1 && row.workout_notes === 'Went up to the 20kg' && !!row.edited_at;
      await page.goto(`${base}/`, { waitUntil: 'networkidle' });
      const card = page.getByTestId(`post-card-${row.id}`);
      await card.scrollIntoViewIfNeeded();
      const feed = await card.innerText();
      await shot(page, `post-follows-${kind}-feed-${size}`);
      await card.click();
      await page.getByTestId('post-detail-edited').waitFor();
      const detail = await bodyText(page);
      await page.waitForTimeout(400);
      await shot(page, `post-follows-${kind}-detail-${size}`);
      await page.getByTestId('close-post-detail').click();
      // Only the photo: the post keeps the words the member gave it since.
      row.workout_notes = 'Reworded on the post';
      await page.goto(`${base}/`, { waitUntil: 'networkidle' });
      await edit(null, true);
      const photo = /^http/.test(row.media_url || '') && row.media_type === 'image' && row.workout_notes === 'Reworded on the post';
      await page.goto(`${base}/`, { waitUntil: 'networkidle' });
      db.posts = [];
      await edit('And one more round');
      return {
        posted: posted === 'Used the 16kg', once, photo,
        feed: feed.includes('Went up to the 20kg') && feed.includes('EDITED'), detail: detail.includes('Went up to the 20kg'),
        staysGone: db.posts.length === 0 && db[kind === 'deck' ? 'deck_completions' : 'wod_completions'][0].notes === 'And one more round',
        _: { posted, row, feed },
      };
    });

    // How one saved workout's post can be filed: by the app as it is now, and
    // by each older version. `late` is the row LOG RESULTS saved until Round
    // 134: the moment it was logged as its workout day, and the real day only
    // in the written date.
    const lateRow = () => wodRow('late', 'mon', new Date('2026-12-23T18:30:00'), { workout_title: 'FULL BODY BASICS 6.0', date_label: 'Monday, December 14', completed_at: new Date('2026-12-23T18:30:00').toISOString(), notes: 'Used the 16kg' });
    const latePost = (id, key, over) => ({ id, author_id: MEMBER, kind: 'wod', category: 'Workout', title: 'FULL BODY BASICS 6.0 · DEC 14, 2026', body: '', workout_title: 'FULL BODY BASICS 6.0', workout_notes: 'Used the 16kg', workout_results_line: null, linked_workout_day_key: key, media_url: null, media_type: null, is_pb: false, pinned: false, created_at: new Date('2026-12-23T18:32:00').toISOString(), edited_at: null, profiles: { display_name: NAMES[MEMBER], avatar_url: null }, community_comments: [], community_reactions: [], ...over });
    for (const how of ['wod', 'deck', 'older-key', 'no-key', 'already-twice']) check(`posted-stays-${how}-${size}`, 'a posted workout reopened from My Completed Workouts says POSTED, and saving new notes changes that same post and never adds one', async (open) => {
      const kind = how === 'deck' ? 'deck' : 'wod';
      const db = Object.assign(createBackend(), { scheduled_weeks: [scheduledWeek()] });
      const byHand = how === 'wod' || how === 'deck';
      if (!byHand) {
        db.wod_completions = [lateRow()];
        db.posts = [latePost('original', how === 'no-key' ? null : 'wod:mon:2026-12-14')];
        // What the app added when it could not find the first one.
        if (how === 'already-twice') db.posts.unshift(latePost('second', 'attempt:late@mon:2026-12-21', { title: 'FULL BODY BASICS 6.0 · DEC 23, 2026', created_at: new Date('2026-12-27T12:00:00').toISOString() }));
      }
      const page = await open(db, MEMBER, viewport, startClock(TEST_MONDAY));
      if (byHand) {
        await (kind === 'deck' ? openDeckLog : openWorkoutLog)(page);
        await page.locator('#log-results-notes-input').fill('Used the 16kg');
        await postIt(page);
        // A first card brings its own popups, so that one starts over instead.
        if (kind === 'deck') await page.goto(`${base}/`, { waitUntil: 'networkidle' });
        else await page.getByTestId('close-log-results').click();
      }
      const count = db.posts.length;
      const target = db.posts[db.posts.length - 1];
      const button = page.getByTestId('post-to-community');
      const says = [];
      const look = async () => says.push(await button.innerText());
      await openMyWorkouts(page, kind);
      await page.locator(`[data-testid^="my-workout-${kind}-"]`).first().click();
      await page.getByTestId('detail-panel-edit').click();
      await look();
      await shot(page, `posted-stays-${how}-reopened-${size}`);
      const title = await page.getByTestId('log-results-title').inputValue();
      await page.locator('#log-results-notes-input').fill('Went up to the 20kg');
      await look();
      await page.getByTestId('save-results').click();
      await page.waitForTimeout(1500);
      await look();
      await button.scrollIntoViewIfNeeded();
      await shot(page, `posted-stays-${how}-saved-${size}`);
      // Tapping POSTED offers nothing.
      await button.click({ force: true });
      await page.waitForTimeout(300);
      const offered = await page.getByText('POST IT', { exact: true }).count();
      const notes = target.workout_notes;
      await page.getByTestId('log-results-title').fill('My new title');
      await page.getByTestId('save-results').click();
      await page.waitForTimeout(1500);
      await page.goto(`${base}/`, { waitUntil: 'networkidle' });
      const card = page.getByTestId(`post-card-${target.id}`);
      await card.scrollIntoViewIfNeeded();
      const feed = await card.innerText();
      await shot(page, `posted-stays-${how}-feed-${size}`);
      return {
        alwaysPosted: says.length === 3 && says.every((t) => t.startsWith('POSTED')), nothingOffered: offered === 0,
        samePost: notes === 'Went up to the 20kg' && !!target.edited_at, title: title === (byHand ? title : latePost().title) && target.title === 'My new title',
        none: db.posts.length === count, feed: feed.includes('Went up to the 20kg') && feed.includes('My new title'),
        _: { says, title, feed, key: target.linked_workout_day_key },
      };
    });

    check(`posted-stays-again-${size}`, 'the same workout done again has its own post, and never takes over the first one', async (open) => {
      const again = { ...lateRow(), id: 'again', completed_at: new Date('2026-12-26T10:00:00').toISOString(), notes: 'Second time' };
      const db = Object.assign(createBackend(), { wod_completions: [lateRow(), again], posts: [latePost('original', 'wod:mon:2026-12-14')] });
      const page = await open(db, MEMBER, viewport, startClock(TEST_MONDAY));
      await openMyWorkouts(page, 'wod');
      await page.getByTestId('my-workout-attempt-again').click();
      await page.getByTestId('detail-panel-edit').click();
      const says = await page.getByTestId('post-to-community').innerText();
      const which = await page.locator('#log-results-notes-input').inputValue();
      await postIt(page);
      return { open: says === 'POST TO COMMUNITY' && which === 'Second time', two: db.posts.length === 2 && db.posts[0].linked_workout_day_key === 'attempt:again@mon:2026-12-14' && db.posts[1].workout_notes === 'Used the 16kg', _: { says, which, posts: db.posts } };
    });

    // One tap on the button itself, ten times running, each with the message
    // box focused first so its keyboard is open when the popup comes up.
    for (const [screen, box, add] of [
      ['message-doc', 'message-draft-input', 'attach-media-button'],
      ['chat', 'group-chat-input-field', 'group-chat-attach-photo'],
      ['composer', 'compose-post-body-input', 'media-add'],
      ['log', 'log-results-notes-input', 'media-add'],
    ]) {
      check(`picker-${screen}-${size}`, 'Photo Library and Take Photo open the picker on the first tap, ten times in a row', async (open) => {
        const page = await open(Object.assign(createBackend(), { scheduled_weeks: [scheduledWeek()] }), MEMBER, viewport, startClock(TEST_MONDAY));
        if (screen === 'log') await openWorkoutLog(page);
        else if (screen === 'composer') await page.getByTestId('composer-bar').click();
        else await openScreen(page, screen);
        const popup = page.getByTestId('alert-backdrop');
        const opened = {};
        const same = [];
        for (const [label, capture] of [['Photo Library', null], ['Take Photo', 'environment']]) {
          opened[label] = 0;
          for (let i = 0; i < 10; i++) {
            await page.locator(`#${box}`).tap();
            await page.getByTestId(add).tap();
            await popup.waitFor();
            if (i === 0) await shot(page, `picker-${screen}-${size}`);
            const button = page.getByLabel(label, { exact: true });
            const chooser = page.waitForEvent('filechooser', { timeout: 1500 }).then(() => 1, () => 0);
            await button.tap();
            opened[label] += await chooser;
            same.push(await button.evaluate((el, c) => el.accept === 'image/*,video/mp4' && el.getAttribute('capture') === c && !el.multiple && document.activeElement?.tagName !== 'TEXTAREA', capture));
            // Backing out of the picker closes the popup too.
            await button.evaluate((el) => el.dispatchEvent(new Event('cancel')));
            await popup.waitFor({ state: 'hidden' });
          }
        }
        await page.getByTestId(add).tap();
        await popup.getByText('Cancel', { exact: true }).tap();
        await popup.waitFor({ state: 'hidden' });
        await page.getByTestId(add).tap();
        await page.getByTestId('alert-close').tap();
        await popup.waitFor({ state: 'hidden' });
        await page.getByTestId(add).tap();
        const chooser = page.waitForEvent('filechooser', { timeout: 3000 });
        await page.getByLabel('Photo Library', { exact: true }).tap();
        await (await chooser).setFiles(PHOTO);
        await popup.waitFor({ state: 'hidden' });
        await page.locator('img[src^="blob:"]').first().waitFor({ state: 'attached' });
        return { library: opened['Photo Library'] === 10, camera: opened['Take Photo'] === 10, same: same.every(Boolean), attached: true, _: opened };
      });
    }

    check(`story-doc-${size}`, 'Doc taps the ring to add a story when there is none and to watch and delete it when there is, and the plus always adds', async (open) => {
      const picker = async (page, id) => {
        const chosen = page.waitForEvent('filechooser', { timeout: 3000 }).catch(() => null);
        await page.getByTestId(id).click();
        await page.waitForTimeout(300);
        const sheet = await page.getByTestId('alert-backdrop').count();
        return sheet > 0 || !!(await chosen);
      };
      const empty = await open(createBackend(), DOC, viewport, startClock(TEST_MONDAY));
      const besideEmpty = await besideCard(empty, 'crew-card', 'story-add-empty');
      await shot(empty, `story-doc-empty-${size}`);
      const adds = await picker(empty, 'story-add-empty');
      const page = await open(Object.assign(createBackend(), { stories_feed: STORY, classes: classSessions(TEST_MONDAY) }), DOC, viewport, startClock(TEST_MONDAY));
      const plus = await picker(page, 'story-add-badge');
      await page.goto(`${base}/`, { waitUntil: 'networkidle' });
      await page.getByTestId('story-ring-doc').waitFor();
      await shot(page, `story-doc-${size}`);
      await page.getByTestId('story-ring-doc').click({ position: { x: 15, y: 15 } });
      await page.getByTestId('story-photo').waitFor();
      const canDelete = await page.getByTestId('story-delete').isVisible();
      await page.getByTestId('story-close').click();
      await page.waitForTimeout(400);
      await shot(page, `story-doc-watched-${size}`);
      return { ...besideEmpty, adds, plus, canDelete };
    });

    // Two videos of different lengths and shapes, posted one after the other by
    // Doc. The first is 2 seconds, so it runs into the second by itself.
    check(`story-two-videos-${size}`, 'Doc posts two videos through the plus, the ring turns gold for the newest and opens on it, and both he and a member see the two in order, one running into the next', async (open) => {
      const files = [VIDEO, path.join(__dirname, 'fixtures', 'story-real-30s.mp4')];
      const db = Object.assign(createBackend(), { stories_feed: [] });
      const serve = (page) => page.route('**/storage/v1/object/public/story-media/**', (route) =>
        route.fulfill({ status: 200, contentType: 'video/mp4', path: files[db.stories_feed.findIndex((s) => route.request().url().endsWith(s.media_url.split('/').pop()))] }));
      const gold = async (page) => (await ringColor(page)) === 'rgb(229, 184, 11)';
      const playing = async (page, i) => page.waitForFunction((name) => {
        const v = document.querySelector('video');
        return v && v.src.endsWith(name) && v.currentTime > 0.15 && !v.paused && getComputedStyle(v).opacity === '1';
      }, db.stories_feed[i].media_url.split('/').pop(), { timeout: 9000 }).then(() => true, () => false);
      const bars = (page) => page.locator('[data-testid="story-progress"]').count();
      const post = async (page, i, button) => {
        await page.getByTestId(button).click();
        await page.getByTestId('file-input').last().setInputFiles(files[i]);
        for (let n = 0; n < 60 && db.stories_feed.length <= i; n++) await page.waitForTimeout(100);
        await page.getByTestId('story-ring-doc').waitFor();
        await page.waitForTimeout(500);
      };

      const doc = await open(db, DOC, viewport, serve);
      await post(doc, 0, 'story-add-empty');
      const first = { gold: await gold(doc) };
      await doc.getByTestId('story-ring-doc').click({ position: { x: 15, y: 15 } });
      first.plays = await playing(doc, 0);
      await doc.getByTestId('story-close').click();
      await doc.waitForTimeout(400);
      first.gray = !(await gold(doc));

      // A member whose app is already open, and only knows the first.
      const member = await open(db, MEMBER, viewport, serve);
      await post(doc, 1, 'story-add-badge');
      const second = { posted: db.stories_feed.length === 2, gold: await gold(doc) };
      await doc.getByTestId('story-ring-doc').click({ position: { x: 15, y: 15 } });
      second.opensOnNewest = await playing(doc, 1);
      second.bars = await bars(doc) === 2;
      await doc.getByTestId('story-tap-left').click();
      second.back = await playing(doc, 0);
      await doc.getByTestId('story-close').click();

      // Coming back to the app finds the second, with nothing sent live here.
      await member.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      await member.waitForTimeout(500);
      await member.getByTestId('story-ring-doc').click();
      const order = [await playing(member, 0)];
      await shot(member, `story-two-first-${size}`);
      const el = await member.evaluateHandle(() => document.querySelector('video'));
      order.push(await playing(member, 1));
      await member.waitForTimeout(400);
      await shot(member, `story-two-second-${size}`);
      const sameElement = await member.evaluate((v) => v === document.querySelector('video'), el);
      const memberBars = await bars(member) === 2;
      await member.getByTestId('story-tap-right').click();
      await member.waitForTimeout(500);
      return {
        firstGold: first.gold, firstPlays: first.plays, firstGray: first.gray, ...second,
        firstThenSecond: order.join() === 'true,true', sameElement, memberBars,
        closesAtEnd: (await member.getByTestId('story-close').count()) === 0, grayAfter: !(await gold(member)),
      };
    });

    // A browser that will not start a video without a tap shows a play button
    // over the story instead of a black screen.
    check(`story-two-play-button-${size}`, 'a video the browser refuses to start shows a play button, and tapping it plays that same story', async (open) => {
      const db = Object.assign(createBackend(), { stories_feed: [1, 2].map((n) => ({ id: `s${n}`, media_url: `https://${PROJECT_REF}.supabase.co/storage/v1/object/public/story-media/${n}.mp4`, media_type: 'video', created_at: ago(30 - n) })) });
      const page = await open(db, MEMBER, viewport, (p) => p.addInitScript(() => {
        const real = HTMLMediaElement.prototype.play;
        window.refusePlay = true;
        HTMLMediaElement.prototype.play = function () { return window.refusePlay ? Promise.reject(new DOMException('no', 'NotAllowedError')) : real.call(this); };
      }));
      await page.getByTestId('story-ring-doc').click();
      const button = page.getByTestId('story-play');
      await button.waitFor({ timeout: 4000 });
      await shot(page, `story-two-play-${size}`);
      await page.evaluate(() => { window.refusePlay = false; });
      await button.click();
      await page.waitForTimeout(700);
      return {
        gone: (await button.count()) === 0,
        plays: await page.evaluate(() => { const v = document.querySelector('video'); return v.src.endsWith('/1.mp4') && !v.paused && v.currentTime > 0; }),
      };
    });

    check(`community-next-classes-${size}`, 'on a day with no classes the card is the next day that has some, a closed Monday skipped too', async (open) => {
      const dates = [];
      for (const closed of [[], ['2026-12-28']]) {
        const page = await open(Object.assign(createBackend(), { classes: classSessions('2026-12-27T09:00:00', closed) }), MEMBER, viewport, startClock('2026-12-27T09:00:00'));
        dates.push(await page.getByTestId('todays-classes-date').innerText());
        if (!closed.length) await shot(page, `community-next-classes-${size}`);
      }
      return { monday: /^TOMORROW · MONDAY, DEC\w* 28/.test(dates[0]), tuesday: /^TUESDAY, DEC\w* 29/.test(dates[1]), _: dates };
    });

    check(`community-online-${size}`, 'an online member goes from the banner straight to LOG IT, POST IT and the posts', async (open) => {
      const page = await open(Object.assign(createBackend(), { scheduled_weeks: [scheduledWeek()], posts: [makePost('p1', 0)], classes: classSessions(TEST_MONDAY) }, ONLINE), MEMBER, viewport, startClock(TEST_MONDAY));
      const community = page.getByTestId('community-scroll');
      await shot(page, `community-online-${size}`);
      const gone = [];
      for (const id of ['todays-classes', 'see-full-schedule', 'date-strip', 'this-week-card']) gone.push(await community.getByTestId(id).count());
      return { noClasses: gone.every((n) => n === 0), feed: await community.getByTestId('post-card-p1').isVisible(), _: gone };
    });

    const wodPost = (id, minutesAgo, title, key, over) => makePost(id, minutesAgo, { kind: 'wod', category: 'Workout', title, body: '', workout_title: title.split(' · ')[0], workout_notes: `notes ${id}`, linked_workout_day_key: key, ...over });
    const WEEKS = [-2, -1, 0, 1].map(scheduledWeek);
    const openHome = async (open, over) => {
      const page = await open(Object.assign(createBackend(), { scheduled_weeks: WEEKS }, over), MEMBER, viewport, startClock('2026-12-30T09:00:00'));
      await page.getByRole('tab', { name: 'YOUR WORKOUTS' }).click();
      await page.getByTestId('this-week-card').waitFor();
      const results = async () => {
        await page.getByTestId('crew-results').waitFor();
        await page.waitForTimeout(300);
        return page.getByTestId('crew-results').evaluate((n) => [...n.querySelectorAll('[data-testid^="post-card-"]')].map((c) => c.dataset.testid.slice(10)).filter((id) => !id.startsWith('reaction')).join());
      };
      return { page, results, cell: (i) => page.getByTestId(`date-strip-cell-${i}`), wod: page.getByTestId('week-day-detail-wod-title'), back: page.getByTestId('docs-cows-back') };
    };
    const DAY = 1440;

    // Every day card: where it sits, and whether each word is whole and inside.
    const dayCards = (page) => page.locator('[data-testid^="calendar-cell-"]').evaluateAll((all) => all.map((n) => {
      const r = n.getBoundingClientRect();
      const texts = [...n.querySelectorAll('div')].filter((d) => !d.children.length && d.textContent);
      const lines = (d, from, to) => { const w = document.createRange(); w.setStart(d.firstChild, from); w.setEnd(d.firstChild, to); return new Set([...w.getClientRects()].map((q) => Math.round(q.top))).size; };
      const css = getComputedStyle(n);
      return { top: Math.round(r.top), w: Math.round(r.width), text: texts.map((d) => d.textContent).join('|'), gold: css.borderTopColor === 'rgb(229, 184, 11)', faded: css.opacity === '0.4', off: n.getAttribute('aria-disabled') === 'true',
        good: r.left >= 0 && r.right <= innerWidth && texts.every((d) => parseFloat(getComputedStyle(d).fontSize) >= 13 && d.scrollWidth <= d.clientWidth + 1 && d.getBoundingClientRect().right <= r.right && [...d.textContent.matchAll(/\w+/g)].every((m) => lines(d, m.index, m.index + m[0].length) === 1)) };
    }));
    const threeThenFour = (c) => c.length === 7 && c.slice(0, 3).every((x) => x.top === c[0].top && Math.abs(x.w - c[0].w) <= 1) && c[3].top > c[0].top && c.slice(3).every((x) => x.top === c[3].top && Math.abs(x.w - c[3].w) <= 1);
    const noSideways = (page) => page.evaluate(() => [document.scrollingElement, ...document.querySelectorAll('*')].every((n) => !(n.scrollWidth > n.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(n).overflowX) && n.querySelector('[data-testid^="calendar-cell-"]'))));
    const openSchedule = async (open, at) => {
      const page = await open(Object.assign(createBackend(), { classes: classSessions('2026-12-21T09:00:00') }), MEMBER, viewport, startClock(at));
      await page.getByTestId('see-full-schedule').click();
      await page.getByTestId('schedule-month').waitFor();
      await page.waitForTimeout(500);
      const [prev, next] = [page.getByTestId('schedule-this-week'), page.getByTestId('schedule-next-week')];
      return { page, prev, next, head: async () => `${await page.getByTestId('schedule-month').innerText()} | ${await page.getByTestId('schedule-week-label').innerText()}`, off: async (b) => (await b.getAttribute('aria-disabled')) === 'true' };
    };

    check(`schedule-${size}`, 'the Boathouse Schedule shows one week as three days over four, past days faded, today in gold, and the arrows go to next week and back', async (open) => {
      const { page, prev, next, head, off } = await openSchedule(open, '2026-12-22T09:00:00');
      const now = { head: await head(), cards: await dayCards(page), arrows: (await off(prev)) && !(await off(next)), still: await noSideways(page) };
      await shot(page, `schedule-this-week-${size}`);
      await next.click();
      await page.waitForTimeout(450);
      const later = { head: await head(), cards: await dayCards(page), arrows: !(await off(prev)) && (await off(next)), still: await noSideways(page) };
      await shot(page, `schedule-two-months-${size}`);
      const directions = await page.getByTestId('full-schedule-location').count();
      await prev.click();
      await page.waitForTimeout(450);
      const plain = await openSchedule(open, '2026-12-15T09:00:00');
      await plain.next.click();
      await plain.page.waitForTimeout(450);
      await shot(plain.page, `schedule-next-week-${size}`);
      return {
        oneMonth: (await plain.head()) === 'DECEMBER 2026 | NEXT WEEK · DEC 21 TO 27',
        thisWeek: now.head === 'DECEMBER 2026 | THIS WEEK · DEC 21 TO 27',
        nextWeek: later.head === 'DECEMBER / JANUARY | NEXT WEEK · DEC 28 TO JAN 3',
        comesBack: (await head()) === now.head,
        arrows: now.arrows && later.arrows,
        layout: threeThenFour(now.cards) && threeThenFour(later.cards) && now.still && later.still,
        readable: [...now.cards, ...later.cards].every((c) => c.good),
        past: now.cards.map((c) => c.faded && c.off).join() === 'true,false,false,false,false,false,false' && later.cards.every((c) => !c.faded),
        today: now.cards.map((c) => c.gold).join() === 'false,true,false,false,false,false,false' && later.cards.map((c) => c.gold).join() === 'true,false,false,false,false,false,false',
        inOrder: now.cards[2].text === 'WED|23|Dawn Patrol|5:30 AM|Downbeach Pilates with Marina|8:30 AM|Yawn Patrol|9:30 AM',
        noClasses: now.cards[6].text === 'SUN|27|No classes',
        firstOfMonth: later.cards[4].text.startsWith('FRI|JAN|1|'),
        directions: directions === 1,
        _: { now, later },
      };
    });

    check(`schedule-tap-${size}`, 'tapping a day only moves the gold outline to it, and tapping a class opens a half screen popup for that class with the schedule behind it', async (open) => {
      const { page, prev, next, head } = await openSchedule(open, '2026-12-22T09:00:00');
      const popup = page.getByTestId('class-popup');
      const cards = page.locator('[data-testid^="calendar-cell-"]');
      const outlined = async () => (await dayCards(page)).map((c, i) => (c.gold ? i : '')).join('');
      // The number inside the filled gold circle, on any card.
      const circled = () => page.locator('[data-testid^="calendar-cell-"] div').evaluateAll((all) => all.filter((n) => getComputedStyle(n).backgroundColor === 'rgb(229, 184, 11)').map((n) => n.textContent).join());
      // Just inside the bottom of a card, under its last class.
      const tapEmpty = async (i) => { const b = await cards.nth(i).boundingBox(); await page.mouse.click(b.x + b.width / 2, b.y + b.height - 8); await page.waitForTimeout(250); };
      const gone = () => popup.waitFor({ state: 'detached', timeout: 3000 }).then(() => true, () => false);

      const opensOn = await outlined();
      await tapEmpty(4);
      const friday = { outline: await outlined(), circle: await circled(), popups: await popup.count() };
      await shot(page, `schedule-friday-${size}`);
      await tapEmpty(0);
      const afterPast = await outlined();
      await cards.nth(0).getByText('Yawn Patrol').click({ force: true });
      const pastOpens = await popup.count();
      await tapEmpty(6);
      const sunday = await outlined();
      await tapEmpty(3);

      await cards.nth(4).getByText('Yawn Patrol').click();
      await popup.waitFor();
      await page.waitForTimeout(300);
      await shot(page, `schedule-class-popup-${size}`);
      const box = await popup.boundingBox();
      const text = await popup.innerText();
      const classOutline = await outlined();
      const signUp = page.getByTestId('class-popup-signup');
      const b = await signUp.boundingBox();
      const buttonShows = await signUp.evaluate((n) => { const q = n.getBoundingClientRect(); return n.contains(document.elementFromPoint(q.x + q.width / 2, q.bottom - 3)); });
      await page.getByTestId('class-popup-close').click();
      const closedByX = await gone();
      await cards.nth(4).getByText('Dawn Patrol').click();
      await popup.waitFor();
      const other = await popup.innerText();
      await page.mouse.click(viewport.width / 2, 150);
      const closedByDim = await gone();

      await next.click();
      await page.waitForTimeout(450);
      const nextWeek = await outlined();
      const nextCircle = await circled();
      await cards.nth(2).getByText('Downbeach', { exact: false }).click();
      await popup.waitFor();
      const pilates = { outline: await outlined(), text: await popup.innerText() };
      await page.getByTestId('class-popup-close').click();
      await gone();
      const sameWeek = (await head()).includes('NEXT WEEK');
      await prev.click();
      await page.waitForTimeout(450);
      const back = await outlined();
      await cards.nth(4).getByText('Yawn Patrol').click();
      await signUp.click();
      await page.waitForTimeout(500);
      const booked = await page.locator('body').innerText();
      return {
        opensOn: opensOn === '1',
        friday: friday.outline === '4' && friday.circle === '22' && friday.popups === 0,
        past: afterPast === '4' && pastOpens === 0,
        sunday: sunday === '6',
        classOutline: classOutline === '4',
        oneClass: text.includes('FRIDAY, DECEMBER 25') && text.includes('Yawn Patrol') && text.includes('9:30 AM') && text.includes('Kettlebell cardio') && text.includes('SIGN UP') && !text.includes('Dawn Patrol') && other.includes('Dawn Patrol') && !other.includes('Yawn Patrol'),
        half: box.height <= viewport.height / 2 + 1 && Math.abs(box.y + box.height - viewport.height) <= 1,
        buttonShows: buttonShows && b.y + b.height <= viewport.height,
        closes: closedByX && closedByDim,
        nextWeek: nextWeek === '0' && nextCircle === '' && sameWeek,
        pilates: pilates.outline === '2' && pilates.text.includes('Downbeach Pilates with Marina'),
        back: back === '1',
        signUp: /YOU'RE IN|Have You Trained|TRAINED|Drop In|DROP IN/i.test(booked.replace(text, '')),
        _: { friday, box, text, booked: booked.slice(-300) },
      };
    });

    check(`booked-${size}`, 'a tapped class is gold only while its popup is open, and a booked one is green and says BOOKED on the schedule and Community as soon as it is booked, until it is cancelled', async (open) => {
      const { page } = await openSchedule(open, '2026-12-22T09:00:00');
      const cards = page.locator('[data-testid^="calendar-cell-"]');
      const box = (day, id) => cards.nth(day).getByTestId(`calendar-class-${id}`);
      const look = (l) => l.evaluate((n) => `${getComputedStyle(n).backgroundColor} ${getComputedStyle([...n.querySelectorAll('div')].find((d) => !d.children.length && d.textContent)).color} ${/BOOKED/.test(n.textContent)}`);
      const [plain, gold, green] = ['rgba(7, 102, 82, 0.09) rgb(7, 102, 82) false', 'rgb(229, 184, 11) rgb(18, 33, 28)', 'rgb(7, 102, 82) rgb(255, 255, 255) true'];
      const popup = page.getByTestId('class-popup');
      const open1 = async (l) => { await l.click(); await popup.waitFor(); await page.waitForTimeout(300); };
      const close = async () => { await page.getByTestId('class-popup-close').click(); await popup.waitFor({ state: 'detached' }); };
      // Nothing covers the tapped box, wherever on the screen it is.
      const seen = (l) => l.evaluate((n) => n.getBoundingClientRect().bottom <= document.querySelector('[data-testid="class-popup"]').getBoundingClientRect().top + 1);

      const before = await look(box(2, 'mwf-930a'));
      await open1(box(2, 'mwf-930a'));
      const tapped = await look(box(2, 'mwf-930a'));
      const others = await look(box(2, 'mwf-530a'));
      const topSeen = await seen(box(2, 'mwf-930a'));
      await shot(page, `booked-tapped-gold-${size}`);
      await close();
      const after = await look(box(2, 'mwf-930a'));
      await open1(box(4, 'mwf-930a'));
      const lowSeen = await seen(box(4, 'mwf-930a'));
      await shot(page, `booked-tapped-low-${size}`);
      await close();

      await open1(box(1, 'tth-930a'));
      await page.getByTestId('class-popup-signup').click();
      await page.getByTestId('class-popup-booked').waitFor();
      await page.getByText('OK', { exact: true }).click();
      await page.waitForTimeout(400);
      // A first booking asks about notifications, where the browser has them.
      const ask = page.getByTestId('alert-backdrop');
      if (await ask.isVisible()) await ask.click({ position: { x: 5, y: 5 } });
      await page.waitForTimeout(300);
      const words = await popup.innerText();
      const openBooked = await look(box(1, 'tth-930a'));
      await shot(page, `booked-popup-${size}`);
      await close();
      const booked = await look(box(1, 'tth-930a'));
      const fits = (await dayCards(page))[1].good || !!IPHONE;
      await shot(page, `booked-schedule-${size}`);

      await page.getByTestId('close-full-schedule').click();
      await page.waitForTimeout(400);
      const row = page.getByTestId('class-row-tth-930a');
      const community = { bg: await row.evaluate((n) => getComputedStyle(n).backgroundColor), text: await row.innerText() };
      await shot(page, `booked-community-${size}`);

      await page.getByTestId('see-full-schedule').click();
      await open1(box(1, 'tth-930a'));
      await page.getByTestId('class-popup-cancel').click();
      await page.getByText('YES, CANCEL', { exact: true }).click();
      await popup.waitFor({ state: 'detached' });
      await page.waitForTimeout(400);
      const cancelled = await look(box(1, 'tth-930a'));
      return {
        gold: before === plain && tapped === `${gold} false` && others === plain && after === plain,
        tappedInView: topSeen && lowSeen,
        popup: words.includes("YOU'RE BOOKED") && words.includes('CANCEL MY SPOT') && !words.includes('SIGN UP') && openBooked === `${gold} true`,
        booked: booked === green && fits,
        community: community.bg === 'rgb(7, 102, 82)' && community.text.includes('BOOKED') && community.text.includes('CANCEL MY SPOT'),
        cancelled: cancelled === plain,
        _: { before, tapped, others, after, topSeen, lowSeen, words, openBooked, booked, community, cancelled },
      };
    });

    check(`cancel-spot-${size}`, 'CANCEL MY SPOT asks once, says what happens for each way of paying, puts the class back at once without waiting for the refund, and is gone once a class has started', async (open) => {
      const db = Object.assign(createBackend(), {
        classes: classSessions('2026-12-21T09:00:00'),
        subscription: { status: 'canceled' },
        class_packs: [{ id: 'p1', user_id: MEMBER, credits_remaining: 6, total_credits: 10, expires_at: ago(-300000) }],
      });
      const id = (key, day) => db.classes.find((c) => c.class_key === key && c.session_date === day).id;
      const book = (key, day, payment_method) => db.class_bookings.push({ id: `b-${key}-${day}`, session_id: id(key, day), payment_method, status: 'booked' });
      db.class_bookings = [];
      book('tth-930a', '2026-12-22', 'pack_credit');
      book('mwf-530a', '2026-12-23', 'drop_in_paid');
      book('mwf-930a', '2026-12-23', 'first_class_free');
      book('pilates-wed-830a', '2026-12-23', 'pilates_paid');
      book('mwf-530a', '2026-12-25', 'unlimited');
      const page = await open(db, MEMBER, viewport, startClock('2026-12-22T09:00:00'));
      // The refund never answers; the class must not wait for it.
      let refunds = 0;
      await page.route('**/functions/v1/refund-booking', () => { refunds += 1; });
      const confirm = page.getByTestId('alert-backdrop');
      const popup = page.getByTestId('class-popup');
      const row = page.getByTestId('class-row-tth-930a');
      await row.scrollIntoViewIfNeeded();
      const card = await row.innerText();
      await shot(page, `cancel-spot-community-${size}`);
      await page.getByTestId('cancel-class-tth-930a').click();
      await confirm.waitFor();
      const fromCommunity = await confirm.innerText();
      await page.getByText('KEEP MY SPOT', { exact: true }).click();
      const kept = /YOU'RE BOOKED/.test(await row.innerText());

      await page.getByTestId('see-full-schedule').click();
      const cards = page.locator('[data-testid^="calendar-cell-"]');
      const box = (day, key) => cards.nth(day).getByTestId(`calendar-class-${key}`);
      await box(1, 'tth-930a').waitFor();
      const says = [];
      for (const [day, key] of [[2, 'mwf-530a'], [2, 'mwf-930a'], [2, 'pilates-wed-830a'], [4, 'mwf-530a'], [1, 'tth-930a']]) {
        await box(day, key).click();
        await popup.waitFor();
        await page.waitForTimeout(300);
        const last = key === 'tth-930a';
        if (last) await shot(page, `cancel-spot-popup-${size}`);
        await page.getByTestId('class-popup-cancel').click();
        await confirm.waitFor();
        const text = await confirm.innerText();
        await page.waitForTimeout(300);
        if (last) await shot(page, `cancel-spot-confirm-${size}`);
        const popups = await confirm.count();
        await page.getByText('YES, CANCEL', { exact: true }).click();
        await page.waitForTimeout(600);
        says.push({ text: text.split('\n').filter((t) => /[a-z]\.$/.test(t)).join(), popups, title: text.includes('Cancel This Class?'), open: await popup.count() + await confirm.count(), booked: /BOOKED/.test(await box(day, key).textContent()) });
      }
      await shot(page, `cancel-spot-after-${size}`);
      const cancelled = db.class_bookings.every((b) => b.status === 'cancelled');

      // The same class half an hour after it started.
      db.class_bookings = [{ id: 'b-late', session_id: id('tth-930a', '2026-12-22'), payment_method: 'pack_credit', status: 'booked' }];
      const late = await open(db, MEMBER, viewport, startClock('2026-12-22T15:00:00Z'));
      const lateCard = await late.getByTestId('class-row-tth-930a').innerText();
      await late.getByTestId('see-full-schedule').click();
      await late.locator('[data-testid^="calendar-cell-"]').nth(1).getByTestId('calendar-class-tth-930a').click();
      const latePopup = await late.getByTestId('class-popup').innerText();
      const card2 = (t) => /YOU'RE BOOKED/.test(t) && !/CANCEL/.test(t) && !/SIGN UP/.test(t);
      return {
        community: /YOU'RE BOOKED/.test(card) && /CANCEL MY SPOT/.test(card) && !/SIGN UP/.test(card) && fromCommunity.includes('Your class credit goes back on your pack.') && kept,
        lines: says.map((s) => s.text).join('|') === "You'll get a full refund to your card.|Your free first class goes back on your account.|You'll get a full refund to your card.|Your spot opens up for someone else.|Your class credit goes back on your pack.",
        oneConfirm: says.every((s) => s.title && s.popups === 1 && s.open === 0),
        backAtOnce: says.every((s) => !s.booked) && cancelled && refunds === 2,
        started: card2(lateCard) && card2(latePopup),
        _: { card, says, refunds, lateCard, latePopup },
      };
    });

    check(`gym-cancel-member-${size}`, 'a class the gym canceled stays on the schedule and Community, crossed out with CLASS CANCELED in red, cannot be tapped, and a day with nothing left says CLASSES CANCELED', async (open) => {
      const db = Object.assign(createBackend(), { classes: classSessions('2026-12-21T09:00:00'), subscription: { plan: 'in_person_monthly', status: 'active' } });
      const at = (key, day) => db.classes.find((c) => c.class_key === key && c.session_date === day);
      for (const c of [at('mwf-930a', '2026-12-23'), at('pilates-wed-830a', '2026-12-23'), at('mwf-530a', '2026-12-25'), at('mwf-930a', '2026-12-25')]) c.canceled = true;
      db.class_bookings = [{ id: 'b1', session_id: at('mwf-530a', '2026-12-23').id, payment_method: 'unlimited', status: 'booked' }];
      const page = await open(db, MEMBER, viewport, startClock('2026-12-23T09:00:00'));
      const look = (locator) => locator.evaluate((el) => {
        const texts = [...el.querySelectorAll('*')].filter((n) => n.childNodes.length && [...n.childNodes].every((c) => c.nodeType === 3));
        const red = texts.find((n) => n.textContent === 'CLASS CANCELED');
        const crossed = texts.filter((n) => getComputedStyle(n).textDecorationLine === 'line-through').map((n) => n.textContent);
        return { red: red && getComputedStyle(red).color, crossed: crossed.join(), text: el.innerText };
      });
      const good = (l, name) => l.red === 'rgb(200, 16, 46)' && l.crossed === name && !/SIGN UP|BOOK ·|BOOKED/.test(l.text);
      const row = page.getByTestId('class-row-mwf-930a');
      await row.scrollIntoViewIfNeeded();
      const community = await look(row);
      const pilates = await look(page.getByTestId('pilates-class-row'));
      const buttons = await page.getByTestId('sign-up-mwf-930a').count() + await page.getByTestId('sign-up-pilates').count();
      await page.getByTestId('todays-classes-card').evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await shot(page, `gym-cancel-community-${size}`);

      await page.getByTestId('see-full-schedule').click();
      const cards = page.locator('[data-testid^="calendar-cell-"]');
      const box = (day, key) => cards.nth(day).getByTestId(`calendar-class-${key}`);
      await box(2, 'mwf-930a').waitFor();
      await page.waitForTimeout(500);
      await shot(page, `gym-cancel-schedule-${size}`);
      const boxes = [await look(box(2, 'mwf-930a')), await look(box(4, 'mwf-530a')), await look(box(4, 'mwf-930a'))];
      const wednesday = await cards.nth(2).innerText();
      const friday = await cards.nth(4).innerText();
      await box(2, 'mwf-930a').click({ force: true });
      await page.waitForTimeout(400);
      const opened = await page.getByTestId('class-popup').count();
      await box(2, 'mwf-530a').click();
      await page.getByTestId('class-popup-booked').waitFor();
      return {
        community: good(community, 'Yawn Patrol') && good(pilates, 'Downbeach Pilates with Marina') && buttons === 0,
        schedule: good(boxes[0], 'Yawn Patrol') && good(boxes[1], 'Dawn Patrol') && good(boxes[2], 'Yawn Patrol'),
        wholeDay: /CLASSES CANCELED/.test(friday) && !/CLASSES CANCELED/.test(wednesday),
        noPopup: opened === 0,
        _: { community, pilates, boxes, friday },
      };
    });

    check(`gym-cancel-admin-${size}`, 'CLASS ROSTER says how many are booked before canceling, and a canceled class can be restored until it starts', async (open) => {
      const db = Object.assign(createBackend(), { classes: classSessions('2026-12-21T09:00:00') });
      const id = 'mwf-930a-2026-12-23';
      db.class_bookings = ['pack_credit', 'drop_in_paid', 'first_class_free'].map((payment_method, i) => ({ id: `b${i}`, session_id: id, payment_method, status: 'booked' }));
      Object.assign(db.classes.find((c) => c.id === 'tth-930a-2026-12-22'), { canceled: true, start_at: '2026-12-22T14:30:00Z' });
      const page = await open(db, DOC, viewport, startClock('2026-12-22T15:00:00Z'));
      const alert = page.getByTestId('alert-backdrop');
      await page.getByTestId('open-sidebar').click();
      await page.getByTestId('sidebar-admin-roster').click();
      const card = page.getByTestId(`roster-class-${id}`);
      await card.scrollIntoViewIfNeeded();
      await card.click();
      const cancel = page.getByTestId(`cancel-class-${id}`);
      await cancel.scrollIntoViewIfNeeded();
      await page.waitForTimeout(300);
      await cancel.click();
      await alert.waitFor();
      await page.waitForTimeout(300);
      const asks = await alert.innerText();
      await shot(page, `gym-cancel-confirm-${size}`);
      await alert.getByText('CANCEL CLASS', { exact: true }).click();
      const restore = page.getByTestId(`restore-class-${id}`);
      await restore.waitFor();
      await restore.scrollIntoViewIfNeeded();
      await page.waitForTimeout(400);
      const after = await card.innerText();
      await shot(page, `gym-cancel-restore-button-${size}`);
      await restore.click();
      await alert.waitFor();
      await page.waitForTimeout(300);
      const restoreAsks = await alert.innerText();
      await shot(page, `gym-cancel-restore-confirm-${size}`);
      await alert.getByText('RESTORE CLASS', { exact: true }).click();
      await cancel.waitFor();
      const restored = await card.innerText();
      await cancel.click();
      const empty = await alert.innerText();
      await alert.getByText('KEEP IT', { exact: true }).click();
      // Started half an hour ago.
      const started = page.getByTestId('roster-class-tth-930a-2026-12-22');
      await started.click();
      await page.getByTestId('roster-canceled-tth-930a-2026-12-22').waitFor();
      return {
        count: asks.includes('3 members are booked. They will be notified and refunded right away.'),
        canceled: /CLASS CANCELED/.test(after) && /0\/50/.test(after) && !/CHANGE TIME/.test(after),
        restoreAsks: /Restore This Class\?/i.test(restoreAsks) && restoreAsks.includes('Nobody is booked or charged.'),
        restored: !/CANCELED/.test(restored) && empty.includes('Nobody is booked on this class.'),
        notOnceStarted: await page.getByTestId('restore-class-tth-930a-2026-12-22').count() === 0,
        once: db.classChanges.join() === 'admin_cancel_class_session,admin_restore_class_session',
        _: { asks, after, restoreAsks, restored, empty },
      };
    });

    // New Year's Day: both weekly classes canceled, and one class added by hand.
    const newYearsDay = () => {
      const classes = classSessions('2026-12-31T09:00:00');
      for (const c of classes) if (c.session_date === '2027-01-01') c.canceled = true;
      const like = classes.find((c) => c.session_date === '2027-01-01');
      // Last in the list, so only sorting puts it in the middle.
      classes.push({ ...like, id: 'nyd', class_key: 'nyd-2027-730a', class_name: "New Year's Day Kickoff", class_type: 'Hybrid', start_at: '2027-01-01T12:30:00Z', booked_count: 0, canceled: false });
      return classes;
    };
    const NYD_AT = startClock('2027-01-01T08:00:00Z');

    check(`one-time-shows-${size}`, 'a class added only to the database shows in time order between the canceled weekly ones, on Community, the full schedule and the class roster, with its own name, type and time', async (open) => {
      const db = Object.assign(createBackend(), { classes: newYearsDay(), subscription: { plan: 'in_person_monthly', status: 'active' } });
      const page = await open(db, MEMBER, viewport, NYD_AT);
      const card = page.getByTestId('todays-classes-card');
      await card.waitFor();
      await card.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await page.waitForTimeout(400);
      await shot(page, `one-time-community-${size}`);
      const community = await card.innerText();
      const signUps = await card.getByText('SIGN UP', { exact: true }).count();

      await page.getByTestId('see-full-schedule').click();
      const day = page.getByTestId('calendar-cell-2027-01-01');
      const box = day.getByTestId('calendar-class-nyd-2027-730a');
      await box.waitFor();
      await page.waitForTimeout(700);
      await shot(page, `one-time-schedule-${size}`);
      const friday = await day.innerText();
      const fits = await box.evaluate((el) => [...el.querySelectorAll('*')].every((n) => n.scrollWidth <= n.clientWidth + 1));
      await box.click();
      const popup = page.getByTestId('class-popup');
      await popup.waitFor();
      await page.waitForTimeout(500);
      await shot(page, `one-time-popup-${size}`);
      const details = await popup.innerText();
      await page.getByTestId('class-popup-signup').click();
      await page.getByText('OK', { exact: true }).click();
      await page.waitForTimeout(400);
      const alert = page.getByTestId('alert-backdrop');
      if (await alert.isVisible()) await alert.click({ position: { x: 5, y: 5 } });
      await page.getByTestId('class-popup-booked').waitFor();

      const doc = await open({ ...db, profile: {} }, DOC, viewport, NYD_AT);
      await doc.getByTestId('open-sidebar').click();
      await doc.getByTestId('sidebar-admin-roster').click();
      const roster = await doc.getByTestId('roster-class-nyd').innerText();
      const order = (t) => /Dawn Patrol[\s\S]*CANCELED[\s\S]*New Year's Day Kickoff[\s\S]*Yawn Patrol[\s\S]*CANCELED/.test(t);
      return {
        community: order(community) && signUps === 1 && /7:30 AM · New Year's Day Kickoff\s+Hybrid/.test(community),
        schedule: order(friday) && /7:30 AM/.test(friday) && !/CLASSES CANCELED/.test(friday) && fits,
        popup: /FRIDAY, JANUARY 1/.test(details) && /Kickoff[\s\S]*7:30 AM[\s\S]*Hybrid/.test(details),
        booked: db.class_bookings.length === 1 && db.class_bookings[0].session_id === 'nyd',
        roster: /7:30 AM · New Year's Day Kickoff · Hybrid/i.test(roster) && /0\/50/.test(roster),
        _: { community, friday, details, roster },
      };
    });

    check(`one-time-books-${size}`, 'a one time class books with a pack credit, a drop in and a free first class like any other, says CLASS FULL when it is, and one time Pilates is $20 for everyone', async (open) => {
      const start = async (more, change = {}) => {
        const db = Object.assign(createBackend(), { classes: newYearsDay() }, more);
        Object.assign(db.classes.find((c) => c.id === 'nyd'), change);
        const page = await open(db, MEMBER, viewport, NYD_AT);
        const paid = [];
        await page.route('**/functions/v1/create-checkout', (route) => { paid.push(route.request().postDataJSON()); return route.fulfill({ status: 400, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"error":"stop here"}' }); });
        const button = page.getByTestId(change.is_guest_class ? 'sign-up-pilates' : 'sign-up-nyd-2027-730a');
        await button.scrollIntoViewIfNeeded();
        return { db, page, paid, button, alert: page.getByTestId('alert-backdrop') };
      };
      const none = { subscription: { status: 'canceled' } };
      const before = [{ id: 'old', session_id: 'not-loaded', payment_method: 'drop_in_paid', status: 'booked' }];
      const [pack, dropIn, first, full, pilates] = await Promise.all([
        start({ ...none, class_packs: [{ id: 'p', user_id: MEMBER, total_credits: 10, credits_remaining: 4, expires_at: '2027-06-01T00:00:00Z' }] }),
        start({ ...none, class_bookings: before }),
        start(none),
        start({ subscription: { plan: 'in_person_monthly', status: 'active' } }, { booked_count: 50 }),
        start({ subscription: { plan: 'in_person_monthly', status: 'active' } }, { class_type: 'Group Mat Pilates', is_guest_class: true, capacity: null, price_cents: 2000 }),
      ]);
      await pack.button.click();
      await pack.page.getByText('OK', { exact: true }).waitFor();
      await dropIn.button.click();
      await dropIn.page.getByText('PAY $25 AND BOOK', { exact: true }).click();
      await dropIn.page.waitForTimeout(600);
      await first.button.click();
      await first.page.getByText(/^FIRST TIME HERE/).click();
      await first.page.getByText('OK', { exact: true }).waitFor();
      await pilates.button.click();
      await pilates.page.getByText('PAY $20 AND BOOK', { exact: true }).click();
      await pilates.page.waitForTimeout(600);
      const last = (x) => x.db.class_bookings.at(-1);
      const fullText = (await full.button.innerText()).trim();
      return {
        pack: last(pack).session_id === 'nyd' && last(pack).payment_method === 'pack_credit',
        dropIn: dropIn.paid[0]?.plan === 'drop_in' && dropIn.paid[0]?.classSessionId === 'nyd',
        first: last(first).session_id === 'nyd' && last(first).payment_method === 'first_class_free',
        full: fullText === 'CLASS FULL' && await full.button.getAttribute('aria-disabled') === 'true',
        pilates: pilates.paid[0]?.plan === 'pilates_guest' && pilates.paid[0]?.classSessionId === 'nyd',
        _: { dropIn: dropIn.paid, pilates: pilates.paid, fullText },
      };
    });

    check(`one-time-fallback-${size}`, 'the weekly timetable still shows when the classes cannot be read', async (open) => {
      const page = await open(Object.assign(createBackend(), { classes: null }), MEMBER, viewport, async (p) => {
        await NYD_AT(p);
        await p.route('**/rpc/class_sessions_with_availability*', (route) => route.fulfill({ status: 500, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"message":"down"}' }));
      });
      await page.getByTestId('see-full-schedule').click();
      const day = page.getByTestId('calendar-cell-2027-01-01');
      await day.waitFor();
      const friday = await day.innerText();
      return { weekly: /Dawn Patrol[\s\S]*5:30 AM[\s\S]*Yawn Patrol[\s\S]*9:30 AM/.test(friday), _: friday };
    });

    check(`add-class-${size}`, 'Doc adds a one time class from CLASS ROSTER: mistakes are named, one confirm says it all, and it is on the roster and schedule right away', async (open) => {
      const db = Object.assign(createBackend(), { classes: newYearsDay() });
      const page = await open(db, DOC, viewport, NYD_AT);
      const alert = page.getByTestId('alert-backdrop');
      await page.getByTestId('open-sidebar').click();
      await page.getByTestId('sidebar-admin-roster').click();
      await page.getByTestId('add-class-open').click();
      const form = page.getByTestId('add-class-form');
      const submit = page.getByTestId('add-class-submit');
      const error = page.getByTestId('add-class-error');
      const capacity = await page.getByTestId('add-class-capacity').inputValue();
      const says = [];
      const tryIt = async () => { await submit.click(); await page.waitForTimeout(200); says.push(await error.innerText()); };
      await tryIt();
      await page.getByTestId('add-class-name').fill('Sunrise Swing Party');
      await page.getByTestId('add-class-date').fill('2/30/2027');
      await tryIt();
      await page.getByTestId('add-class-date').fill('1/4/2027');
      await page.getByTestId('add-class-time').fill('19:30');
      await tryIt();
      await page.getByTestId('add-class-time').fill('6:45 pm');
      await page.getByTestId('add-class-type-Hybrid').click();
      await form.evaluate((el) => el.scrollIntoView({ block: 'start' }));
      await page.waitForTimeout(300);
      const small = await form.evaluate((el) => [...el.querySelectorAll('input')].some((i) => parseFloat(getComputedStyle(i).fontSize) < 16));
      await shot(page, `add-class-form-${size}`);
      const words = await form.innerText();
      await submit.click();
      await alert.waitFor();
      await page.waitForTimeout(300);
      const asks = await alert.innerText();
      await shot(page, `add-class-confirm-${size}`);
      db.refuseAdd = 'BAD_TIME: Pick a date and time that are still ahead.';
      await alert.getByText('ADD CLASS', { exact: true }).click();
      await error.waitFor();
      const refused = await error.innerText();
      db.refuseAdd = null;
      await submit.click();
      await alert.getByText('ADD CLASS', { exact: true }).click();
      await page.getByTestId('add-class-done').waitFor();
      const done = await page.getByTestId('add-class-done').innerText();
      const roster = await page.getByTestId('roster-class-once-2').innerText();
      await shot(page, `add-class-done-${size}`);

      // Pilates has no spot limit to fill in.
      await page.getByTestId('add-class-open').click();
      await page.getByTestId('add-class-type-GroupMatPilates').click();
      const pilates = await page.getByTestId('add-class-pilates-note').count() === 1 && await page.getByTestId('add-class-capacity').count() === 0;
      const sent = db.added[1];
      return {
        mistakes: says.join('|') === 'Enter a class name.|Enter the date like 1/15/2027.|Enter the start time like 7:30 AM.',
        defaults: capacity === '50' && !small,
        asks: /Sunrise Swing Party\s+Hybrid\s+Monday, January 4, 2027 at 6:45 PM\s+50 spots/.test(asks),
        refused: refused === 'Pick a date and time that are still ahead.',
        sent: sent.p_date === '2027-01-04' && sent.p_start_time === '18:45:00' && sent.p_capacity === 50 && sent.p_class_type === 'Hybrid' && db.added.length === 2,
        done: done === 'Sunrise Swing Party is on the schedule for Monday, January 4, 2027 at 6:45 PM.' && /6:45 PM · Sunrise Swing Party/i.test(roster),
        plain: !/[-\u2013\u2014]/.test(words + asks + done),
        pilates,
        _: { says, asks, refused, done, roster, sent },
      };
    });

    check(`first-class-${size}`, 'the first class question is only for someone with no booking that counts, ever: not after a paid or cancelled drop in outside the window, still after backing out of checkout, and again after cancelling the free class', async (open) => {
      const start = async (bookings) => {
        const db = Object.assign(createBackend(), { classes: classSessions('2026-12-21T09:00:00'), subscription: { status: 'canceled' }, class_bookings: bookings });
        const page = await open(db, MEMBER, viewport, startClock('2026-12-22T09:00:00'));
        await page.route('**/functions/v1/create-checkout', (route) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ url: `${new URL(page.url()).origin}/docs-fitness-app/?checkout=cancel&plan=drop_in` }) }));
        return { db, page };
      };
      const alert = (page) => page.getByTestId('alert-backdrop');
      const tap = async (page) => {
        const button = page.getByTestId('sign-up-tth-930a');
        await button.scrollIntoViewIfNeeded();
        await button.click();
        await alert(page).waitFor();
        await page.waitForTimeout(300);
        return alert(page).innerText();
      };
      const asks = (t) => /Have You Trained/.test(t);
      const old = (payment_method, status) => [{ id: 'old', session_id: 'not-loaded', payment_method, status }];

      const paid = await start(old('drop_in_paid', 'booked'));
      const paidSays = await tap(paid.page);
      await shot(paid.page, `first-class-paid-before-${size}`);
      const counts = [];
      for (const b of [old('drop_in_paid', 'cancelled'), old('first_class_free', 'booked')]) counts.push(await tap((await start(b)).page));

      const { db, page } = await start([]);
      const first = await tap(page);
      await page.getByText("I'VE BEEN BEFORE", { exact: true }).click();
      await page.waitForTimeout(300);
      const price = await alert(page).innerText();
      const left = page.waitForEvent('load');
      await page.getByText('PAY $25 AND BOOK', { exact: true }).click();
      await left;
      await page.waitForTimeout(1500);
      const again = await tap(page);
      await shot(page, `first-class-left-checkout-${size}`);

      await page.getByText(/^FIRST TIME HERE/).click();
      await page.getByText('OK', { exact: true }).click();
      await page.waitForTimeout(400);
      if (await alert(page).isVisible()) await alert(page).click({ position: { x: 5, y: 5 } });
      await page.getByTestId('cancel-class-tth-930a').click();
      await page.getByText('YES, CANCEL', { exact: true }).click();
      await page.getByTestId('sign-up-tth-930a').waitFor();
      await page.waitForTimeout(400);
      const afterCancel = await tap(page);
      await page.getByText(/^FIRST TIME HERE/).click();
      await page.getByText('OK', { exact: true }).click();
      return {
        paid: /\$25/.test(paidSays) && !asks(paidSays),
        counts: counts.every((t) => /\$25/.test(t) && !asks(t)),
        first: asks(first) && /\$25/.test(price),
        leftCheckout: asks(again),
        backAfterCancel: asks(afterCancel) && db.class_bookings.filter((b) => b.status !== 'cancelled').length === 1,
        _: { paidSays, counts, first, price, again, afterCancel, b: db.class_bookings },
      };
    });

    // Chromium gets a real finger. WebKit cannot be given one, so it gets the
    // events a finger makes.
    const makeFinger = async (page) => {
      const cdp = IPHONE ? null : await page.context().newCDPSession(page);
      return (type, x, y) => cdp
        ? cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] })
        : page.evaluate(([type, x, y]) => {
          if (type === 'touchstart') window.__touched = document.elementFromPoint(x, y);
          const t = { identifier: 1, target: window.__touched, pageX: x, pageY: y, clientX: x, clientY: y };
          const down = type === 'touchend' ? [] : [t];
          window.__touched.dispatchEvent(Object.assign(new Event(type, { bubbles: true, cancelable: true }), { touches: down, targetTouches: down, changedTouches: [t] }));
        }, [type.toLowerCase(), x, y]);
    };

    check(`swipe-follow-${size}`, 'the week moves with the finger with the other week right beside it, glides or springs back when let go, is soft at both ends, and the arrows slide the same way', async (open) => {
      const { page, prev, next, head } = await openSchedule(open, '2026-12-22T09:00:00');
      // The strip the weeks slide in, a pixel in from the screen on each side.
      const strip = await page.getByTestId('schedule-weeks').boundingBox();
      const W = strip.width;
      const y = viewport.height * 0.6;
      const finger = await makeFinger(page);
      const lefts = () => page.evaluate(() => [0, 1].map((i) => Math.round(document.querySelector(`[data-testid="schedule-week-${i}"]`).getBoundingClientRect().left - document.querySelector('[data-testid="schedule-weeks"]').getBoundingClientRect().left)));
      const layout = () => page.evaluate(() => [0, 1].map((i) => { const n = document.querySelector(`[data-testid="schedule-week-${i}"]`); return [n.offsetLeft, n.offsetTop, n.offsetHeight].join(); }).join());
      const which = async () => (/NEXT/.test(await head()) ? 'next' : 'this');
      const drag = async (from, to) => {
        await finger('touchStart', from, y);
        const start = from + Math.sign(to - from) * 8;
        await finger('touchMove', start, y);
        const move = async (i) => { await finger('touchMove', start + ((to - start) * i) / 10, y); await page.waitForTimeout(i % 5 ? 0 : 100); };
        for (let i = 1; i <= 5; i++) await move(i);
        const half = (await lefts())[0];
        for (let i = 6; i <= 10; i++) await move(i);
        // How far the week went for each pixel the finger did, once under way.
        return ((await lefts())[0] - half) / ((to - start) / 2);
      };
      // Every frame of the first week's place until it has been still a while.
      const track = () => page.evaluate(() => { window.__track = []; const t0 = performance.now(); const f = () => { window.__track.push([Math.round(performance.now() - t0), Math.round(document.querySelector('[data-testid="schedule-week-0"]').getBoundingClientRect().left - document.querySelector('[data-testid="schedule-weeks"]').getBoundingClientRect().left), document.querySelector('[data-testid="schedule-week-label"]').textContent.slice(0, 4)]); if (performance.now() - t0 < 1100) requestAnimationFrame(f); }; f(); });
      const tracked = async () => { await page.waitForTimeout(1150); return page.evaluate(() => window.__track); };
      const near = (a, b, by = 3) => Math.abs(a - b) <= by;
      // Slides one way without jumping, and the words change only at the end.
      const smooth = (t, to) => {
        const places = t.map((p) => p[1]);
        const dir = Math.sign(to - places[0]);
        const landed = t.find((p) => near(p[1], to, 1));
        const left = t.findIndex((p) => p[1] !== places[0]);
        return new Set(places).size >= 5 && places.every((p, i) => !i || (p - places[i - 1]) * dir >= 0) && near(places.at(-1), to, 1) && t.every((p) => p[2] === t[0][2] || near(p[1], to, 1)) && landed[0] - t[left - 1][0] < 400;
      };
      const still = await layout();
      const out = {};

      const moved = await drag(W * 0.8, W * 0.3);
      const mid = await lefts();
      out.follows = near(moved, 1, 0.03) && mid[0] < -W * 0.35 && near(mid[1], mid[0] + W, 1) && (await which()) === 'this';
      out.nothingLit = (await page.locator('[data-testid^="calendar-cell-"]').evaluateAll((all) => all.every((n) => getComputedStyle(n).backgroundColor === 'rgb(255, 255, 255)')));
      out.noReflow = (await layout()) === still;
      await shot(page, `swipe-mid-drag-${size}`);
      await track();
      await finger('touchEnd', W * 0.3, y);
      const glide = await tracked();
      out.glides = smooth(glide, -W) && (await which()) === 'next';
      await shot(page, `swipe-settled-next-${size}`);

      const pull = await drag(W * 0.9, W * 0.2);
      const wall = await lefts();
      out.softEnd = near(pull, 1 / 3, 0.02) && wall[1] < -60 && (await which()) === 'next';
      await shot(page, `swipe-end-pull-${size}`);
      await track();
      await finger('touchEnd', W * 0.2, y);
      out.softEndBack = smooth(await tracked(), -W) && (await which()) === 'next';

      const short = await drag(W * 0.3, W * 0.55);
      await track();
      await finger('touchEnd', W * 0.55, y);
      const back = await tracked();
      out.springsBack = near(short, 1, 0.03) && back[0][1] > 40 - W && smooth(back, -W) && (await which()) === 'next';

      // A quick flick, well short of a third.
      await finger('touchStart', W * 0.4, y);
      for (let i = 1; i <= 4; i++) await finger('touchMove', W * 0.4 + i * 24, y);
      await finger('touchEnd', W * 0.4 + 96, y);
      await page.waitForTimeout(500);
      out.flick = (await which()) === 'this' && (await lefts())[0] === 0;

      const first = await drag(W * 0.2, W * 0.8);
      out.softStart = near(first, 1 / 3, 0.02) && (await lefts())[0] > 50;
      await finger('touchEnd', W * 0.8, y);
      await page.waitForTimeout(500);

      // Mostly down, then a long way sideways: still a scroll.
      await finger('touchStart', W * 0.8, y);
      await finger('touchMove', W * 0.8 - 12, y + 24);
      for (let i = 1; i <= 8; i++) await finger('touchMove', W * 0.8 - 12 - i * 25, y + 24);
      out.scrollStays = (await lefts())[0] === 0;
      await finger('touchEnd', W * 0.2, y + 24);
      await page.waitForTimeout(400);

      await track();
      await next.click({ timeout: 2000 }).catch(() => {});
      const there = await tracked();
      await track();
      await prev.click({ timeout: 2000 }).catch(() => {});
      const home = await tracked();
      out.arrows = smooth(there, -W) && smooth(home, 0) && (await which()) === 'this';
      return { ...out, _: { moved, mid, wall, pull, short, glide, back, there } };
    });

    check(`swipe-weeks-${size}`, 'a swipe left goes to next week and right comes back, nothing past either end, and neither scrolling nor a tap changes the week', async (open) => {
      const { page, head } = await openSchedule(open, '2026-12-22T09:00:00');
      const [x, y] = [viewport.width / 2, viewport.height * 0.6];
      const finger = await makeFinger(page);
      const swipe = async (dx, dy) => {
        const at = (i) => [x - dx / 2 + (dx * i) / 8, y - dy / 2 + (dy * i) / 8];
        await finger('touchStart', ...at(0));
        for (let i = 1; i <= 8; i++) await finger('touchMove', ...at(i));
        await finger('touchEnd', ...at(8));
        await page.waitForTimeout(450);
        return `${/NEXT/.test(await head()) ? 'next' : 'this'} ${await page.getByTestId('class-popup').count()}`;
      };
      const steps = [await swipe(180, 0), await swipe(0, -200), await swipe(90, 80), await swipe(-25, 0), await swipe(-180, 10)];
      await shot(page, `swipe-next-week-${size}`);
      steps.push(await swipe(-180, 0), await swipe(0, 200), await swipe(180, 10));
      await page.locator('[data-testid^="calendar-cell-"]').nth(4).getByTestId('calendar-class-mwf-930a').click();
      await page.waitForTimeout(300);
      const tap = await page.getByTestId('class-popup').count();
      return { steps: steps.join() === 'this 0,this 0,this 0,this 0,next 0,next 0,next 0,this 0', tap: tap === 1, _: steps };
    });

    check(`confirming-${size}`, 'after paying for one class the wait says CONFIRMING YOUR CLASS, and for a membership or a pack CONFIRMING YOUR MEMBERSHIP', async (open) => {
      const page = await open(Object.assign(createBackend(), { subscription: { status: 'canceled' } }), MEMBER, viewport);
      const wait = async (query) => {
        await page.goto(`${page.url().split('/docs-fitness-app')[0]}/docs-fitness-app/?checkout=success&session_id=cs_1${query}`);
        const text = page.getByText(/^CONFIRMING YOUR/);
        await text.waitFor();
        return text.innerText();
      };
      const dropIn = await wait('&plan=drop_in');
      await page.waitForTimeout(700);
      await shot(page, `confirming-class-${size}`);
      const [pilates, plan] = [await wait('&plan=pilates_guest'), await wait('')];
      return { dropIn: dropIn === 'CONFIRMING YOUR CLASS', pilates: pilates === 'CONFIRMING YOUR CLASS', plan: plan === 'CONFIRMING YOUR MEMBERSHIP', _: { dropIn, pilates, plan } };
    });

    check(`badge-celebrates-${size}`, 'two badges earned at once celebrate one after the other once nothing else is up, SHARE opens the badge card, and DONE means never again on any device', async (open) => {
      const db = Object.assign(createBackend(), { badge_celebrations: ['crew'] });
      const page = await open(db, MEMBER, viewport, startClock(TEST_MONDAY));
      const party = page.getByTestId('badge-celebration');
      await page.waitForTimeout(2500);
      const quietAtFirst = (await party.count()) === 0;
      await page.getByRole('tab', { name: /YOUR WORKOUTS/ }).click();
      await page.getByTestId('this-week-row-mon').filter({ visible: true }).click();
      const complete = page.getByTestId('complete-circle').filter({ visible: true });
      await complete.scrollIntoViewIfNeeded();
      await complete.click();
      await page.getByTestId('completion-share-card').waitFor();
      await page.waitForTimeout(2500);
      const waitsForShareCard = (await party.count()) === 0;
      await page.getByTestId('completion-share-card-close').click();
      await party.waitFor();
      await page.waitForTimeout(900);
      await shot(page, `badge-celebration-${size}`);
      const first = await page.getByTestId('badge-celebration-name').innerText();
      const line = await page.getByTestId('badge-celebration-line').innerText();
      const confetti = await page.getByTestId('confetti-burst').count();
      await page.getByTestId('badge-celebration-share').click();
      await page.getByTestId('completion-share-card-loading').waitFor({ state: 'hidden' });
      const card = JSON.parse(await page.getByTestId('completion-share-card-debug').textContent());
      await page.waitForTimeout(300);
      await shot(page, `badge-share-card-${size}`);
      await page.getByTestId('completion-share-card-close').click();
      const backToParty = await party.isVisible();
      const notYetSaved = db.badge_celebrations.length === 1;
      // The second one is earned while the first is still up.
      db.badge_grants.push({ user_id: MEMBER, badge_id: 'joker', period_key: '', granted_at: ago(0), profiles: { display_name: NAMES[MEMBER] } });
      await page.clock.fastForward(61000);
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      await page.waitForTimeout(1500);
      const oneAtATime = (await party.count()) === 1 && (await page.getByTestId('badge-celebration-name').innerText()) === first;
      await page.getByTestId('badge-celebration-done').click();
      await page.getByText('THE JOKER', { exact: true }).filter({ visible: true }).waitFor();
      await page.waitForTimeout(700);
      await shot(page, `badge-celebration-second-${size}`);
      // Celebrated on another device while it is up here: it goes away here.
      const other = await open(db, MEMBER, viewport, startClock(TEST_MONDAY));
      await other.getByTestId('badge-celebration').waitFor();
      await other.getByTestId('badge-celebration-done').click();
      await other.waitForTimeout(2500);
      const goneThere = (await other.getByTestId('badge-celebration').count()) === 0;
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      await page.waitForTimeout(1500);
      const goneHere = (await party.count()) === 0;
      await page.reload();
      await page.goto(`${base}/`);
      await page.getByTestId('open-sidebar').waitFor();
      await page.waitForTimeout(3000);
      return {
        quietAtFirst, waitsForShareCard, first: first === 'DAY ONE DOUG', line: line === 'You logged your first workout.', confetti: confetti === 1,
        card: card.variant === 'badge' && card.title === 'DAY ONE DOUG' && card.memberName === NAMES[MEMBER], backToParty, notYetSaved, oneAtATime, goneThere, goneHere,
        neverAgain: (await party.count()) === 0, saved: [...new Set(db.badge_celebrations)].join() === 'crew,day_one_doug,joker', _: { first, line, card, saved: db.badge_celebrations },
      };
    });

    check(`badge-og-${size}`, 'THE OG celebrates even when it lands just after the first read, shows earned in the Trophy Case, and after launch weekend only its holders still see it', async (open) => {
      const og = { user_id: MEMBER, badge_id: 'og', period_key: '', granted_at: '2027-01-02T15:00:00Z', profiles: { display_name: NAMES[MEMBER] } };
      const trophy = async (page) => {
        await page.getByTestId('open-sidebar').click();
        await page.getByTestId('sidebar-trophy-case').click();
        await page.getByTestId('trophy-case-badge-day_one_doug').waitFor();
        const card = page.getByTestId('trophy-case-badge-og');
        return (await card.count()) ? card.innerText() : 'not listed';
      };
      const db = Object.assign(createBackend(), { badge_celebrations: ['crew'], subscription: { plan: 'in_person_monthly', status: 'trialing' } });
      let reads = 0;
      Object.defineProperty(db, 'badge_grants', { get: () => (reads++ ? [og] : []) });
      const page = await open(db, MEMBER, viewport, startClock('2027-01-02T12:00:00'));
      await page.getByTestId('badge-celebration').waitFor();
      await page.waitForTimeout(900);
      await shot(page, `og-celebration-${size}`);
      const name = await page.getByTestId('badge-celebration-name').innerText();
      const line = await page.getByTestId('badge-celebration-line').innerText();
      await page.getByTestId('badge-celebration-share').click();
      await page.getByTestId('completion-share-card-loading').waitFor({ state: 'hidden' });
      await page.waitForTimeout(300);
      await shot(page, `og-share-card-${size}`);
      await page.getByTestId('completion-share-card-close').click();
      await page.getByTestId('badge-celebration-done').click();
      const held = await trophy(page);
      await shot(page, `og-trophy-case-${size}`);
      const seen = async (grants, at) =>
        trophy(await open(Object.assign(createBackend(), { badge_celebrations: [...ALL_BADGES], badge_grants: grants }), MEMBER, viewport, startClock(at)));
      const [before, after, afterHeld] = [await seen([], '2027-01-02T12:00:00'), await seen([], '2027-01-04T12:00:00'), await seen([og], '2027-01-04T12:00:00')];
      return {
        name: name === 'THE OG', line: line === "You are one of Doc's in person OG crew.",
        held: /EARNED JAN 2, 2027/i.test(held), saved: db.badge_celebrations.includes('og'),
        before: /NOT YET EARNED/.test(before), after: after === 'not listed', afterHeld: /EARNED JAN 2/i.test(afterHeld),
        _: { name, line, held, before, after },
      };
    });

    check(`badge-horizon-${size}`, 'THE HORIZON sits right after THE OG in the Trophy Case, celebrates, stays earned after the plan is gone, and has Doc\'s words', async (open) => {
      const row = { user_id: MEMBER, badge_id: 'horizon', period_key: '', granted_at: '2027-01-02T15:00:00Z', profiles: { display_name: NAMES[MEMBER] } };
      const trophy = async (page) => {
        await page.getByTestId('open-sidebar').click();
        await page.getByTestId('sidebar-trophy-case').click();
        const card = page.getByTestId('trophy-case-badge-horizon');
        await card.waitFor();
        await card.evaluate((n) => n.scrollIntoView({ block: 'center' }));
        await page.waitForTimeout(400);
        const order = await page.locator('[data-testid^="trophy-case-badge-"]').evaluateAll((ns) => ns.map((n) => n.dataset.testid.slice(18)));
        return { text: await card.innerText(), next: order[order.indexOf('og') + 1] };
      };
      const plain = await open(Object.assign(createBackend(), { badge_celebrations: [...ALL_BADGES] }), MEMBER, viewport, startClock('2027-01-02T12:00:00'));
      const unearned = await trophy(plain);
      await shot(plain, `horizon-unearned-${size}`);
      const db = Object.assign(createBackend(), { badge_celebrations: ALL_BADGES.filter((b) => b !== 'horizon'), subscription: { plan: 'annual', status: 'canceled' } });
      let reads = 0;
      Object.defineProperty(db, 'badge_grants', { get: () => (reads++ ? [row] : []) });
      const page = await open(db, MEMBER, viewport, startClock('2027-01-02T12:00:00'));
      await page.getByTestId('badge-celebration').waitFor();
      await page.waitForTimeout(900);
      await shot(page, `horizon-celebration-${size}`);
      const party = await page.getByTestId('badge-celebration').innerText();
      await page.getByTestId('badge-celebration-done').click();
      const earned = await trophy(page);
      await shot(page, `horizon-earned-${size}`);
      return {
        unearned: /NOT YET EARNED/.test(unearned.text) && unearned.next === 'horizon',
        words: unearned.text.includes('THE HORIZON') && unearned.text.includes("Earned by committing to a full year with Online Annual. Eyes on the horizon, committed to excellence, playing the long game. Once it's yours, it's yours for good."),
        party: party.includes('THE HORIZON') && party.includes('Eyes on the horizon, committed to excellence, playing the long game.'), earned: /EARNED JAN 2, 2027/i.test(earned.text), saved: db.badge_celebrations.includes('horizon'), _: { unearned, party, earned },
      };
    });

    check(`badge-share-lines-${size}`, 'every badge has its own line on the share card, and the LEGACY one has the real milestone', async (open) => {
      const monday = new Date();
      monday.setHours(0, 0, 0, 0);
      monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
      const key = { on_fire: String(monday.getTime()), cow_killer: String(monday.getTime()), the_regular: String(monday.getTime()), upstairs: String(monday.getTime()), legacy: '500' };
      const db = createBackend();
      db.badge_celebrations = [];
      db.badge_grants = ALL_BADGES.map((badge_id) => ({ user_id: MEMBER, badge_id, period_key: key[badge_id] || '', granted_at: ago(60), granted_by: DOC, profiles: { display_name: NAMES[MEMBER] } }));
      const page = await open(db, MEMBER, viewport);
      const lines = {};
      for (let i = 0; i < ALL_BADGES.length; i++) {
        await page.getByTestId('badge-celebration-share').click({ timeout: 15000 });
        await page.getByTestId('completion-share-card-loading').waitFor({ state: 'hidden' });
        const card = JSON.parse(await page.getByTestId('completion-share-card-debug').innerText());
        lines[card.title] = card.line;
        await page.waitForTimeout(200);
        await shot(page, `share-line-${card.title.toLowerCase().replace(/ /g, '-')}-${size}`);
        await page.getByTestId('completion-share-card-close').click();
        await page.getByTestId('badge-celebration-done').click();
        await page.waitForTimeout(300);
      }
      const want = {
        CREW: 'Part of the crew. On the boat and all in.',
        'THE FOUNDING 50': 'One of the first 50 through the door. This badge can never be earned again.',
        'THE OG': 'Showed up upstairs at the boathouse through scorching summers and freezing winters. The real day ones.',
        'THE JOKER': 'Owns the physical Deck of WODs. The only badge money can buy.',
        'COW CHAMP': "Number one on Doc's Challenge of the Week. Bow down.",
        'ON FIRE': 'All 4 workouts in one week. No days off, no excuses.',
        'COW KILLER': "Took on Doc's Challenge of the Week and put a score on the board.",
        'THE REGULAR': 'Posted 3 results this week. The crew runs on people like this.',
        'DAY ONE DOUG': 'Logged their very first workout. Everybody has a Day One. Doug knows.',
        'HUNDRED DOWN': "100 workouts down. Not a habit anymore. It's who they are.",
        UPSTAIRS: 'Climbed the boathouse stairs for 3 classes this week.',
        LEGACY: "500 classes and counting at Doc's Fitness. A boathouse legend.",
        'THE HORIZON': 'Eyes on the horizon, committed to excellence, playing the long game.',
      };
      const wrong = Object.keys(want).filter((k) => lines[k] !== want[k]);
      return { all: wrong.length === 0, _: { wrong, lines } };
    });

    check(`badge-trophy-share-${size}`, 'an earned badge opened from either Trophy Case has SHARE and opens the celebration\'s own card, an unearned one and another member\'s never do', async (open) => {
      const key = (iso) => String(new Date(iso).setHours(0, 0, 0, 0));
      const grant = (user_id, badge_id, granted_at, period_key = '') => ({ user_id, badge_id, period_key, granted_at, granted_by: DOC, profiles: { display_name: NAMES[user_id] } });
      const db = Object.assign(createBackend(), {
        badge_celebrations: [...ALL_BADGES],
        badge_grants: [
          grant(MEMBER, 'joker', '2026-12-20T17:00:00Z'),
          grant(MEMBER, 'on_fire', '2026-12-30T17:00:00Z', key('2026-12-28T12:00:00')),
          grant(MEMBER, 'on_fire', '2027-01-05T17:00:00Z', key('2027-01-04T12:00:00')),
          grant(MEMBER, 'the_regular', '2026-12-30T17:00:00Z', key('2026-12-28T12:00:00')),
          grant(MEMBER, 'cow_champ', '2026-12-05T17:00:00Z', 'a'), grant(MEMBER, 'cow_champ', '2026-12-12T17:00:00Z', 'b'), grant(MEMBER, 'cow_champ', '2026-12-19T17:00:00Z', 'c'),
          grant(MEMBER, 'legacy', '2026-12-10T17:00:00Z', '100'), grant(MEMBER, 'legacy', '2026-12-22T17:00:00Z', '250'),
          grant(OTHER, 'joker', '2026-12-01T17:00:00Z'),
        ],
      });
      const page = await open(db, MEMBER, viewport, startClock('2027-01-06T12:00:00'));
      const share = page.getByTestId('badge-detail-share');
      const tap = async (testID) => {
        const row = page.getByTestId(testID).last();
        await row.evaluate((n) => n.scrollIntoView({ block: 'center' }));
        await page.waitForTimeout(150);
        await row.click();
        await page.getByTestId('badge-detail-close').waitFor();
        await page.waitForTimeout(300);
      };
      const close = async () => {
        await page.getByTestId('badge-detail-close').click();
        await page.waitForTimeout(200);
      };
      const card = async (testID, name) => {
        await tap(testID);
        if (name) await shot(page, `trophy-share-detail-${name}-${size}`);
        const fits = await share.evaluate((n) => n.getBoundingClientRect().bottom <= innerHeight);
        await share.click();
        await page.getByTestId('completion-share-card-loading').waitFor({ state: 'hidden' });
        await page.waitForTimeout(300);
        if (name) await shot(page, `trophy-share-card-${name}-${size}`);
        const { date, line, memberName, cowChampCount } = JSON.parse(await page.getByTestId('completion-share-card-debug').innerText());
        await page.getByTestId('completion-share-card-close').click();
        await page.waitForTimeout(300);
        const back = await share.isVisible();
        await close();
        return { date, line, memberName, cowChampCount, ok: fits && back };
      };
      await page.getByTestId('open-sidebar').click();
      await page.getByTestId('sidebar-trophy-case').click();
      const got = {};
      for (const id of ['joker', 'on_fire', 'cow_champ', 'legacy', 'crew']) got[id] = await card(`trophy-case-open-${id}`, id);
      const gray = {};
      for (const id of ['the_regular', 'hundred_down']) {
        await tap(`trophy-case-open-${id}`);
        if (id === 'hundred_down') await shot(page, `trophy-share-unearned-${size}`);
        gray[id] = await share.count();
        await close();
      }
      await page.getByTestId('close-trophy-case').click();
      await page.getByTestId('sidebar-profile').click();
      const profile = await card('profile-badge-joker');
      await page.getByTestId('close-profile').click();
      await page.getByTestId('close-sidebar').click();
      const search = async (name, id) => {
        await page.getByTestId('open-search').click();
        await page.locator('#app-search-input').fill(name);
        await page.getByTestId(`search-result-member-${id}`).click();
        await page.getByTestId('member-profile-name').waitFor();
        await tap('profile-badge-joker');
      };
      await search('Other', OTHER);
      await shot(page, `trophy-share-other-member-${size}`);
      const others = { share: await share.count(), earned: (await page.getByText('THE JOKER').count()) > 0 };
      return {
        joker: got.joker.date === '2026-12-20' && got.joker.memberName === NAMES[MEMBER],
        weekly: got.on_fire.date === '2027-1-5',
        cowChamp: got.cow_champ.cowChampCount === 3 && got.cow_champ.date === '2026-12-5',
        legacy: got.legacy.line.startsWith('250 classes') && got.legacy.date === '2026-12-22',
        crewToday: got.crew.date === '2027-1-6',
        works: Object.values(got).every((g) => g.ok) && profile.ok && profile.date === '2026-12-20',
        unearned: gray.the_regular === 0 && gray.hundred_down === 0, other: others.share === 0 && others.earned, _: { got, gray, profile, others },
      };
    });

    check(`badge-old-stay-quiet-${size}`, 'badges held before the update never celebrate, and neither does anything while the migration has not run', async (open) => {
      const grant = (badge_id, period_key = '') => ({ user_id: MEMBER, badge_id, period_key, granted_at: ago(9999), profiles: { display_name: NAMES[MEMBER] } });
      const old = [grant('day_one_doug'), grant('joker'), grant('cow_champ', 'w1')];
      const seen = [];
      for (const badge_celebrations of [['crew', 'day_one_doug', 'joker', 'cow_champ'], 'missing']) {
        const page = await open(Object.assign(createBackend(), { badge_celebrations, badge_grants: [...old] }), MEMBER, viewport, startClock(TEST_MONDAY));
        await page.getByTestId('open-sidebar').waitFor();
        await page.waitForTimeout(3500);
        seen.push(await page.getByTestId('badge-celebration').count());
      }
      return { seeded: seen[0] === 0, notRunYet: seen[1] === 0 };
    });

    check(`menu-order-${size}`, 'Memberships is first in the menu, everything else keeps its order, and Close Friends is nowhere, not even at its old address', async (open) => {
      const read = async (user, name) => {
        const page = await open(createBackend(), user, viewport);
        await page.getByTestId('open-sidebar').click();
        await page.getByTestId('sidebar-memberships').waitFor();
        await page.waitForTimeout(400);
        await shot(page, `${name}-${size}`);
        return [page, (await page.locator('[data-testid^="sidebar-"]').evaluateAll((all) => all.map((n) => n.dataset.testid.slice(8)))).filter((k) => !['location', 'add-to-home-screen'].includes(k)).join()];
      };
      const [page, member] = await read(MEMBER, 'menu-order');
      const [, doc] = await read(DOC, 'menu-order-doc');
      await page.evaluate((b) => { history.replaceState(null, '', `${b}/menu/close-friends`); dispatchEvent(new PopStateEvent('popstate')); }, new URL(base).pathname);
      await page.waitForTimeout(800);
      return {
        member: member === 'memberships,profile,workouts,invite,trophy-case,movement-vault,schedule,merch,message,settings',
        doc: doc.startsWith('memberships,profile,workouts,docs-inbox,invite,trophy-case,movement-vault,schedule,merch,admin-roster,member-manager,') && doc.endsWith(',announcements,settings'),
        oldAddressShowsNothing: !(await page.getByTestId('close-close-friends').count()), _: { member, doc },
      };
    });

    check(`menu-schedule-${size}`, 'Members who train in person get the plain CLASS SCHEDULE row, with or without an online plan, online members keep TRAIN AT THE BOATHOUSE, and CLASS SCHEDULE opens the Boathouse Schedule', async (open) => {
      const pack = { class_packs: [{ id: 'p1', user_id: MEMBER, credits_remaining: 6, total_credits: 10, expires_at: ago(-300000) }] };
      const booked = (payment_method, status = 'booked') => ({ class_bookings: [{ id: 'b1', session_id: 'x', payment_method, status }] });
      const unlimited = { subscription: { plan: 'in_person_monthly' } };
      const noPlan = { subscription: { plan: 'monthly', status: 'canceled' } };
      const online = (subscription) => ({ profile: { how_train: 'online' }, subscription });
      const cases = {
        unlimited: [unlimited, true],
        switchover: [{ subscription: { plan: 'in_person_monthly', status: 'trialing' } }, true],
        pack: [{ ...online(noPlan.subscription), ...pack }, true],
        bookingOnly: [noPlan, true],
        freeClassNoPlan: [{ ...online(noPlan.subscription), ...booked('first_class_free') }, true],
        onlineAndPack: [{ ...ONLINE, ...pack }, true],
        onlineAndDropIn: [{ ...ONLINE, ...booked('drop_in_paid') }, true],
        monthly: [ONLINE, false],
        annual: [online({ plan: 'annual' }), false],
        trial: [online({ plan: 'monthly', status: 'trialing', trial_end: ago(-12 * 1440) }), false],
        founding: [online({ plan: 'founding' }), false],
        onlineNoPlan: [LOCKED, false],
        saidInPersonPaysOnline: [{ subscription: { plan: 'monthly' } }, false],
      };
      const seen = {};
      for (const [name, [over, inPerson]] of Object.entries(cases)) {
        const page = await open(Object.assign(createBackend(), { classes: classSessions(TEST_MONDAY) }, over), MEMBER, viewport, startClock(TEST_MONDAY));
        await page.getByTestId('open-sidebar').click();
        const row = page.getByTestId('sidebar-schedule');
        await row.waitFor();
        await page.waitForTimeout(400);
        const look = (id) => page.getByTestId(id).evaluate((n) => {
          const c = getComputedStyle(n);
          const all = [...n.querySelectorAll('div')].filter((d) => !d.children.length && d.textContent.trim().length);
          return { bg: c.backgroundColor, h: n.offsetHeight, words: all.filter((d) => d.textContent.length > 2).map((d) => d.textContent).join('|'), colors: all.map((d) => getComputedStyle(d).color).join() };
        });
        const got = await look('sidebar-schedule');
        const merch = await look('sidebar-merch');
        const plain = got.bg === merch.bg && got.h === merch.h && got.colors === merch.colors;
        seen[name] = inPerson
          ? (got.words === 'CLASS SCHEDULE' && plain) || got
          : (got.words === "TRAIN AT THE BOATHOUSE|In Ventnor? See this week's classes" && got.bg === 'rgb(249, 233, 168)') || got;
        if (['unlimited', 'monthly'].includes(name)) { await row.scrollIntoViewIfNeeded(); await shot(page, `menu-schedule-${name}-${size}`); }
        if (name === 'unlimited') {
          await row.click();
          await page.getByTestId('close-full-schedule').waitFor();
          await page.waitForTimeout(900);
          seen.opens = (await page.locator('body').innerText()).includes('BOATHOUSE SCHEDULE');
          await page.getByTestId('close-full-schedule').click();
          await page.waitForTimeout(400);
          seen.backToMenu = await row.isVisible();
        }
        await page.context().close();
      }
      return Object.fromEntries(Object.entries(seen).map(([k, v]) => [k, v === true]).concat([['_', seen]]));
    });

    const lineRects = (locator) => locator.evaluate((n) => {
      const range = document.createRange();
      range.selectNodeContents(n);
      return [...new Set([...range.getClientRects()].map((r) => Math.round(r.top)))].length;
    });

    check(`fixes-faq-${size}`, 'the About page has WHY DO PEOPLE SHOW UP AT DOC\'S? and the two split price questions, in order', async (open) => {
      const page = await open(createBackend(), null, viewport);
      const keys = await page.locator('[data-testid^="about-faq-"]').evaluateAll((all) => all.map((n) => n.dataset.testid));
      const q = async (text) => page.getByText(text, { exact: true });
      const y = [];
      for (const text of ["WHAT IS THE DOC'S FITNESS APP?", "WHY DO PEOPLE SHOW UP AT DOC'S?", 'HOW MUCH IS ONLINE TRAINING?', 'HOW MUCH ARE IN PERSON CLASSES?', 'HOW LONG ARE THE WORKOUTS?']) y.push((await (await q(text)).boundingBox()).y);
      const answers = {};
      for (const [name, text, answer] of [
        ['why', "WHY DO PEOPLE SHOW UP AT DOC'S?", 'They come for the workouts and stay for the crew. Doc\'s specialized variety programming keeps every week fresh while pushing you to become a stronger version of you. It\'s simple: do more with less, turn your brain off, and just show up. And you train alongside people who hold each other accountable and share in Doc\'s "healthy suffering."'],
        ['online', 'HOW MUCH IS ONLINE TRAINING?', 'Online Monthly is $27 a month and starts with 2 weeks free. Online Annual is $243 a year, which works out to 3 months free.'],
        ['in-person', 'HOW MUCH ARE IN PERSON CLASSES?', 'Monthly Unlimited (in person) is $120 a month and includes the full app. A 10 Class Pack is $200 and a Drop In is $25. Those two book classes at the Boathouse but do not include the workouts in the app. Downbeach Pilates with Marina is $20 a class for everyone.'],
      ]) {
        const row = await q(text);
        await row.click();
        await page.waitForTimeout(250);
        await row.evaluate((n) => n.scrollIntoView({ block: 'center' }));
        answers[name] = await page.getByText(answer, { exact: true }).isVisible();
        await shot(page, `fixes-faq-${name}-${size}`);
      }
      return { inOrder: y.every((v, i) => !i || v > y[i - 1]), oldGone: !(await page.getByText('HOW MUCH IS THE APP?').count()) && !(await page.getByText("WHY DO PEOPLE LOVE DOC'S?").count()), ...answers, _: { keys, y } };
    });

    check(`founding-faq-${size}`, 'with the Founding 50 on, both answers match it; with it off, the Founding question is gone and the trial answer is the usual one', async (open) => {
      const read = async (enabled) => {
        const page = await open(createBackend(), null, viewport, (p, json) => p.route('**/rpc/founding_fifty_public_status*', (route) =>
          json(route, { starts_at: ago(1440), ends_at: ago(-14400), claimed_count: 4, enabled })));
        const answer = async (key) => {
          const row = page.getByTestId(`about-faq-${key}`);
          if (!(await row.count())) return null;
          await row.click();
          await page.waitForTimeout(250);
          await row.evaluate((n) => n.scrollIntoView({ block: 'center' }));
          await shot(page, `founding-faq-${enabled ? 'on' : 'off'}-${key}-${size}`);
          return page.getByTestId(`about-faq-${key}-answer`).innerText();
        };
        return { trial: await answer('free-trial'), founding: await answer('founding-50') };
      };
      const on = await read(true);
      const off = await read(false);
      return {
        onTrial: on.trial === 'Not during the Founding 50. Right now the first 50 online members get $17 a month locked in instead. Once the Founding 50 is over, Online Monthly starts with 2 weeks free.',
        onFounding: on.founding === "The first 50 Online Monthly members lock in $17 a month for as long as they stay a member. It's for online members only, not in person plans. There is no free trial with this rate: you're charged $17 when you join, then monthly after that. 50 spots, ever. A canceled spot never reopens.",
        offTrial: off.trial === 'Yes. Online Monthly starts with 2 weeks free. Your card goes in up front and you will not be charged until the trial ends. Cancel anytime before then and you pay nothing. One free trial per account.',
        offFounding: off.founding === null, _: { on, off },
      };
    });

    const GUIDE = 'https://docsfitnessnj.github.io/docs-fitness-app/kb';
    const LINK_BODY = `Hey @Jordan, start with the [Kettlebell Size Guide](${GUIDE}). Also (http://example.com/a). Not [this](javascript:alert(1)).`;
    check(`links-shown-${size}`, 'links in Doc\'s posts are taps that open a new tab and never the post, mentions still show, and a member\'s post is plain text', async (open) => {
      const post = (id, min, author_id, name, is_admin) => makePost(id, 0, { created_at: ago(min), author_id, profiles: { display_name: name, avatar_url: null, is_admin }, title: `From ${name}`, body: LINK_BODY });
      const db = Object.assign(createBackend(), { posts: [post('doc', 5, DOC, 'Doc', true), post('member', 9, OTHER, NAMES[OTHER], false)] });
      db.posts[0].community_comments = [{ id: 'c1', body: LINK_BODY, created_at: ago(1), author_id: DOC, media_url: null, edited_at: null, parent_comment_id: null, profiles: { display_name: 'Doc', avatar_url: null }, community_comment_reactions: [] }];
      const page = await open(db, MEMBER, viewport);
      await page.context().route(/github\.io|example\.com/, (r) => r.fulfill({ contentType: 'text/html', body: 'ok' }));
      const [doc, member] = [page.getByTestId('post-card-doc'), page.getByTestId('post-card-member')];
      await doc.getByTestId('mention').waitFor();
      const links = (el) => el.getByTestId('post-link').evaluateAll((all) => all.map((a) => [a.tagName, a.textContent, a.href, a.target, a.rel, getComputedStyle(a).color, getComputedStyle(a).textDecorationLine].join(' ')));
      const want = [`A Kettlebell Size Guide ${GUIDE}`, 'A http://example.com/a http://example.com/a'].map((x) => `${x} _blank noopener noreferrer rgb(7, 102, 82) underline`).join();
      const inFeed = await links(doc);
      const memberPlain = (await member.innerText()).includes(LINK_BODY) && !(await member.locator('a').count()) && await member.getByTestId('mention').count() === 1;
      const [comment] = [page.locator('#post-detail-comment-input-field')];
      await doc.scrollIntoViewIfNeeded();
      await shot(page, `links-doc-post-${size}`);
      await member.scrollIntoViewIfNeeded();
      await shot(page, `links-member-post-${size}`);
      const tap = async (el) => {
        const [tab] = await Promise.all([page.waitForEvent('popup', { timeout: 8000 }), el.tap()]);
        const url = tab.url() === 'about:blank' ? await tab.waitForURL(/http/).then(() => tab.url()) : tab.url();
        await tab.close();
        return url;
      };
      const opened = [await tap(doc.getByTestId('post-link').nth(0)), await tap(doc.getByTestId('post-link').nth(1))];
      await page.waitForTimeout(500);
      const postStayedShut = !(await comment.count());
      await doc.getByText('From Doc').tap();
      await comment.waitFor();
      const detail = page.getByTestId('post-link');
      await page.waitForTimeout(500);
      const inDetail = await links(page.locator('[data-testid="post-link"] >> xpath=ancestor::*[not(self::span)][1]').last());
      const detailCount = await detail.count();
      const fromDetail = await tap(detail.last());
      await shot(page, `links-doc-detail-${size}`);
      return {
        inFeed: inFeed.join() === want, memberPlain, opens: opened.join() === `${GUIDE},http://example.com/a`, postStayedShut,
        // Two in the card, two in the opened post, none in the comment.
        inDetail: inDetail.join() === want && detailCount === 4, fromDetail: fromDetail === 'http://example.com/a', _: { inFeed, inDetail, detailCount, opened, fromDetail },
      };
    });

    check(`drafts-${size}`, 'Doc can save a post as a draft, open it later, change it, post it and delete one, and a member sees none of it', async (open) => {
      const body = 'Hey @Jordan Smith, start with the [Size Guide](https://a.example/kb).\nSee you Monday.';
      const other = { id: 'd-old', title: 'Holiday hours', body: 'Closed Friday.', category: 'General', mentions: [], updated_at: '2026-12-27T15:00:00Z' };
      const db = Object.assign(createBackend(), { posts: [makePost('p1', 0, { created_at: ago(9) })], post_drafts: [other] });
      const [page, member] = await Promise.all([open(db, DOC, viewport), open(db, MEMBER, viewport)]);
      const el = (id) => page.getByTestId(id);
      const [title, box] = [page.locator('#compose-post-title-input'), page.locator('#compose-post-body-input')];
      const compose = async () => { await el('composer-bar').tap(); await box.waitFor(); };
      const closed = () => box.waitFor({ state: 'detached', timeout: 5000 });
      const list = async () => { await el('compose-my-drafts').tap(); await page.locator('[data-testid^="draft-d"], [data-testid="my-drafts-note"]').first().waitFor(); };
      const rows = async () => (await el('my-drafts-sheet').innerText()).replace(/[\uE000-\uF8FF]/g, '');
      const fits = () => page.evaluate(() => [...document.querySelectorAll('[data-testid="compose-close"],[data-testid="compose-save-draft"],[data-testid="compose-submit"]')].map((n) => n.getBoundingClientRect()).every((r, i, all) => r.left >= 0 && r.right <= innerWidth && (!i || r.left >= all[i - 1].right)));
      await member.getByTestId('composer-bar').tap();
      await member.locator('#compose-post-body-input').fill('hi');
      const memberHasNone = !(await member.locator('[data-testid*="draft"]').count());
      await shot(member, `drafts-member-${size}`);

      await compose();
      const offWhenEmpty = await el('compose-save-draft').getAttribute('aria-disabled') === 'true' && db.draftReads === undefined;
      await title.fill('Kickoff week');
      await box.tap();
      await page.keyboard.type('Hey @Jor');
      await page.getByText('Jordan Smith').last().tap();
      const picked = await box.inputValue() === 'Hey @Jordan Smith ';
      await box.fill(body);
      await shot(page, `drafts-save-${size}`);
      const saveFits = await fits();
      db.refuseDrafts = true;
      await el('compose-save-draft').tap();
      await page.getByText("COULDN'T SAVE DRAFT", { exact: false }).or(page.getByText("Couldn't Save Draft")).first().waitFor();
      const keptOnFail = await box.inputValue() === body;
      await el('alert-close').tap();
      db.refuseDrafts = false;
      await el('compose-save-draft').tap();
      await page.getByText('SAVED AS DRAFT').waitFor();
      await shot(page, `drafts-saved-${size}`);
      const savedFits = await fits();
      await closed();
      const saved = db.post_drafts.length === 2 && db.post_drafts[1].body === body && db.inserts.length === 0 && db.post_drafts[1].mentions[0]?.id === JORDAN_SMITH;
      const id = db.post_drafts[1].id;

      await compose();
      await el('compose-my-drafts').tap();
      await el(`draft-${id}`).waitFor();
      await shot(page, `drafts-list-${size}`);
      const newestFirst = /Kickoff week\s+Saved \w+ \d+, \d{4}\s+Holiday hours\s+Saved Dec 27, 2026/.test(await rows());
      await el(`draft-${id}`).tap();
      await el('my-drafts-sheet').waitFor({ state: 'detached' });
      await page.waitForTimeout(300);
      const loaded = await title.inputValue() === 'Kickoff week' && await box.inputValue() === body;
      await shot(page, `drafts-loaded-${size}`);
      await title.fill('Kickoff week is here');
      await el('compose-save-draft').tap();
      await closed();
      const sameDraft = db.post_drafts.length === 2 && db.post_drafts.find((d) => d.id === id).title === 'Kickoff week is here';

      // Opening a draft over typed words asks first; delete asks first too.
      await compose();
      await title.fill('Something else');
      await el('compose-my-drafts').tap();
      await el(`draft-${id}`).tap();
      await tapMenu(page, 'Cancel');
      const keptWords = await title.inputValue() === 'Something else';
      await el(`draft-delete-${other.id}`).tap();
      await shot(page, `drafts-delete-${size}`);
      await tapMenu(page, 'Cancel');
      const keptDraft = db.post_drafts.length === 2;
      await el(`draft-delete-${other.id}`).tap();
      await tapMenu(page, 'Delete');
      await el(`draft-${other.id}`).waitFor({ state: 'detached' });
      const deleted = db.post_drafts.length === 1 && db.post_drafts[0].id === id;
      await el(`draft-${id}`).tap();
      await tapMenu(page, 'Open Draft');
      await page.waitForTimeout(300);

      db.refusePosts = true;
      await el('compose-submit').tap();
      await page.getByText("Couldn't Post").waitFor();
      const draftSafe = db.post_drafts.length === 1 && await box.inputValue() === body;
      await el('alert-close').tap();
      db.refusePosts = false;
      await el('compose-submit').tap();
      await closed();
      const post = db.inserts.at(-1);
      const posted = db.inserts.length === 1 && post.title === 'Kickoff week is here' && post.body === body && post.category === 'General' && post.mentioned_user_ids?.join() === JORDAN_SMITH && db.post_drafts.length === 0;
      await compose();
      const startsEmpty = await title.inputValue() === '' && await box.inputValue() === '';
      await list();
      const none = /No drafts yet/.test(await rows());
      return { memberHasNone, offWhenEmpty, picked, saveFits, keptOnFail, savedFits, saved, newestFirst, loaded, sameDraft, keptWords, keptDraft, deleted, draftSafe, posted, startsEmpty, none, _: { post } };
    });

    check(`links-add-${size}`, 'ADD LINK is Doc\'s only, puts the link at the cursor or the end, and X and the backdrop change nothing', async (open) => {
      const db = Object.assign(createBackend(), { posts: [
        makePost('mine', 0, { created_at: ago(5), author_id: DOC, profiles: { display_name: 'Doc', avatar_url: null, is_admin: true }, title: 'Welcome', body: 'Read this' }),
        makePost('theirs', 0, { created_at: ago(9), title: 'Theirs' }),
      ] });
      const [page, member] = await Promise.all([open(db, DOC, viewport), open(db, MEMBER, viewport)]);
      const body = page.locator('#compose-post-body-input');
      await member.getByTestId('composer-bar').tap();
      await member.locator('#compose-post-body-input').waitFor();
      const memberHasNone = !(await member.getByTestId('compose-add-link').count());

      await page.getByTestId('composer-bar').tap();
      await page.locator('#compose-post-title-input').fill('Guide');
      await body.fill('Start  today');
      await body.evaluate((n) => n.setSelectionRange(6, 6));
      const sheet = page.getByTestId('add-link-sheet');
      const openSheet = async () => { await page.getByTestId('compose-add-link').tap(); await sheet.waitFor(); };
      await openSheet();
      const wordsFocused = await page.getByTestId('add-link-words').evaluate((n) => n === document.activeElement);
      await page.getByTestId('add-link-words').fill('Size Guide');
      const offUntilBoth = await page.getByTestId('add-link-add').getAttribute('aria-disabled') === 'true';
      await page.getByTestId('add-link-url').fill('docsfitness.example/kb_(1)');
      const fonts16 = await sheet.locator('input').evaluateAll((all) => all.length === 2 && all.every((n) => parseFloat(getComputedStyle(n).fontSize) >= 16));
      await shot(page, `links-sheet-${size}`);
      await setKeyboard(page, 300);
      await page.waitForTimeout(400);
      const clearOfKeyboard = await page.evaluate(() => { const r = document.querySelector('[data-testid="add-link-sheet"]').getBoundingClientRect(); return r.top >= 0 && r.bottom <= window.visualViewport.height; });
      await shot(page, `links-sheet-keyboard-${size}`);
      await setKeyboard(page, 0);
      await page.getByTestId('add-link-close').tap();
      const xClosed = !(await sheet.count()) && await body.inputValue() === 'Start  today';
      await openSheet();
      const cleared = await page.getByTestId('add-link-words').inputValue() === '';
      await page.getByTestId('add-link-words').fill('Nope');
      await page.touchscreen.tap(20, 60);
      await page.waitForTimeout(300);
      const backdropClosed = !(await sheet.count()) && await body.inputValue() === 'Start  today';
      await body.evaluate((n) => n.setSelectionRange(6, 6));
      await openSheet();
      await page.getByTestId('add-link-words').fill('Size Guide');
      await page.getByTestId('add-link-url').fill('docsfitness.example/kb_(1)');
      await page.getByTestId('add-link-add').tap();
      await page.keyboard.type(',');
      const atCursor = await body.inputValue();
      await page.getByTestId('compose-submit').tap();
      await page.waitForTimeout(1500);
      const saved = db.inserts.find((x) => x.title === 'Guide')?.body;

      const edit = async (id) => {
        await page.getByTestId(`post-menu-${id}`).tap();
        await tapMenu(page, 'Edit');
        await body.waitFor();
      };
      await edit('theirs');
      const notOnMembersPost = !(await page.getByTestId('compose-add-link').count());
      await page.getByTestId('compose-close').tap();
      await edit('mine');
      await openSheet();
      await page.getByTestId('add-link-words').fill('here');
      await page.getByTestId('add-link-url').fill('http://a.example');
      await page.getByTestId('add-link-url').press('Enter');
      await page.waitForTimeout(200);
      const atEnd = await body.inputValue();
      return {
        memberHasNone, wordsFocused, offUntilBoth, fonts16, clearOfKeyboard, xClosed, cleared, backdropClosed,
        atCursor: atCursor === 'Start [Size Guide](https://docsfitness.example/kb_%281%29), today', saved: saved === atCursor,
        notOnMembersPost, atEnd: atEnd === 'Read this[here](http://a.example)', _: { atCursor, saved, atEnd },
      };
    });

    const pinnedDb = () => {
      const post = (id, min, over) => makePost(id, 0, { created_at: ago(min), ...over });
      const byDoc = { author_id: DOC, profiles: { display_name: 'Doc', avatar_url: null }, pinned: true };
      return Object.assign(createBackend(), { posts: [
        post('week', 600, { ...byDoc, title: '', is_weekly_release: true, body: 'YOUR NEW WEEK OF WORKOUTS IS HERE\n\nMONDAY 1/4/27: [[Full Body Basics]]|wod:2027-01-04\nWEDNESDAY 1/6/27: DOC\'S COW · [[Opening Bell]] (THE CHALLENGE OF THE WEEK)|cow\n\nNever miss a Monday.' }),
        post('rules', 900, { ...byDoc, title: 'Welcome to the crew, read this one first please', body: 'Say hey.\nPost your results.\nCheer somebody on.', media_url: 'https://qooezwnskaqvmquydijg.supabase.co/storage/v1/object/public/community-media/a.jpg', media_type: 'image' }),
        post('mine', 1, { author_id: MEMBER, profiles: { display_name: 'Test Member', avatar_url: null }, title: 'Swing Ladder', body: 'That one was tough. Went up to the 20.' }),
        post('other', 30),
      ] });
    };
    const openPins = (page) => page.locator('[data-testid^="post-pin-close-"]').count();
    const closedPins = (page) => page.locator('[data-testid^="post-pin-open-"]').count();
    const again = async (page) => {
      await page.goto(`${base}/`, { waitUntil: 'networkidle' });
      await page.getByTestId('post-card-mine').waitFor();
      await page.waitForTimeout(700);
    };

    check(`pinned-${size}`, 'pinned posts are slim rows on the very first visit and every visit after it, each opens and closes, and only the open one opens the post', async (open) => {
      const page = await open(pinnedDb(), MEMBER, viewport);
      await page.getByTestId('post-card-mine').waitFor();
      const first = [await openPins(page), await closedPins(page)].join();
      await shot(page, `pinned-first-visit-${size}`);
      await again(page);
      const later = [await openPins(page), await closedPins(page)].join();
      const rows = await page.evaluate(() => ['week', 'rules', 'mine'].map((id) => {
        const n = document.querySelector(`[data-testid="post-card-${id}"]`);
        const r = n.getBoundingClientRect();
        return { top: r.top, height: r.height, text: n.innerText.replace(/[^\x20-\x7e]+/g, '|') };
      }));
      // The release title is long: the slim row must show all of it.
      const weekTitleFits = await page.getByTestId('post-card-week').getByText('YOUR NEW WEEK OF WORKOUTS IS HERE').evaluate((n) => n.scrollWidth <= n.clientWidth);
      await shot(page, `pinned-closed-${size}`);
      const rules = page.getByTestId('post-card-rules');
      await rules.click({ position: { x: 90, y: 20 } });
      await page.waitForTimeout(500);
      const opened = [await openPins(page), await closedPins(page), await rules.getByText('PINNED').count(), await rules.getByText('Doc', { exact: true }).count(), await page.locator('#post-detail-comment-input-field').count()].join();
      await shot(page, `pinned-one-open-${size}`);
      await rules.getByText(/Say hey/).click();
      await page.locator('#post-detail-comment-input-field').waitFor();
      await page.getByTestId('close-post-detail').click();
      const stillOpen = await openPins(page) === 1;
      await page.getByTestId('post-pin-close-rules').click();
      await page.waitForTimeout(300);
      const closedAgain = await openPins(page) === 0 && await page.locator('#post-detail-comment-input-field').count() === 0;
      await page.getByTestId('post-pin-open-week').click();
      const plusOpens = await page.getByTestId('post-pin-close-week').isVisible();
      await shot(page, `pinned-release-open-${size}`);
      return {
        first: first === '0,2', later: later === '0,2', slim: rows[0].height < 66 && rows[1].height < 66,
        memberPostInView: rows[2].top < viewport.height - 120, titles: /YOUR NEW WEEK OF WORKOUTS IS HERE/.test(rows[0].text) && /Welcome to the crew/.test(rows[1].text),
        weekTitleFits, noRest: !/Doc|comment|Say hey/.test(rows[0].text + rows[1].text), opened: opened === '1,1,1,1,0', stillOpen, closedAgain, plusOpens, _: { first, later, rows, opened },
      };
    });

    check(`pinned-release-formats-${size}`, 'the weekly release post shows its title, workouts and closer with working links, with or without the old YOUR WORKOUTS line', async (open) => {
      const out = {};
      for (const kind of ['new', 'old']) {
        const db = pinnedDb();
        const week = db.posts.find((p) => p.id === 'week');
        if (kind === 'old') week.body = week.body.replace('HERE\n\n', 'HERE\n\nYOUR WORKOUTS\n\n');
        const page = await open(db, MEMBER, viewport);
        await page.getByTestId('post-card-mine').waitFor();
        await again(page);
        const row = page.getByTestId('post-card-week');
        const slim = await row.getByText('YOUR NEW WEEK OF WORKOUTS IS HERE').evaluate((n) => n.scrollWidth <= n.clientWidth);
        await page.getByTestId('post-pin-open-week').click();
        await row.getByText('YOUR NEW WEEK OF WORKOUTS IS HERE').first().click();
        await page.locator('#post-detail-comment-input-field').waitFor();
        await page.waitForTimeout(500);
        const text = await page.getByText('Never miss a Monday.').last().evaluate((n) => (n.closest('[dir="auto"]') || n).parentElement.innerText);
        await shot(page, `pinned-release-post-${kind}-${size}`);
        const heading = kind === 'old' ? 'YOUR WORKOUTS\n\n' : '';
        out[kind] = slim && text.includes(`YOUR NEW WEEK OF WORKOUTS IS HERE\n\n${heading}MONDAY 1/4/27: Full Body Basics\nWEDNESDAY 1/6/27: DOC'S COW · Opening Bell (THE CHALLENGE OF THE WEEK)\n\nNever miss a Monday.`);
        await page.getByTestId('weekly-release-link-cow-' + (kind === 'old' ? 5 : 3)).last().click();
        await page.waitForTimeout(700);
        out[`${kind}Link`] = await page.getByRole('tab', { name: "DOC'S COWS" }).getAttribute('aria-selected') === 'true';
        out._ = { ...out._, [kind]: text };
      }
      return out;
    });

    check(`pinned-admin-${size}`, 'Doc still pins and unpins from the menu', async (open) => {
      const page = await open(pinnedDb(), DOC, viewport);
      await page.getByTestId('post-pin-open-rules').click();
      await page.getByTestId('post-menu-rules').click();
      await page.getByText('Unpin', { exact: true }).click();
      await page.waitForTimeout(700);
      const unpinned = await closedPins(page) === 1 && await page.getByTestId('post-menu-rules').count() === 1;
      return { unpinned };
    });

    check(`fixes-screens-${size}`, 'WEDNESDAY · COW, PROFILE from Settings and back, one line per bell, the menu quote on two lines, a centered top bar, and the Memberships jump buttons', async (open) => {
      const week = scheduledWeek();
      week.scheduled_cows.kettlebells = 'Dudes: 24kg Rx / 20kg Scaled / 16kg Modified. Females: 16kg Rx / 14kg Scaled / 12kg Modified';
      const page = await open(Object.assign(createBackend(), { scheduled_weeks: [week], posts: [makePost('p1', 0)] }, ONLINE), MEMBER, viewport, startClock(TEST_MONDAY));
      const offCenter = {};
      const topBar = async (tab) => {
        offCenter[tab] = await page.getByTestId('app-wordmark').evaluate((n) => [n, n.nextElementSibling].map((el) => {
          const text = [...el.querySelectorAll('*'), el].filter((d) => !d.children.length && d.textContent.trim().length > 3)[0];
          const range = document.createRange();
          range.selectNodeContents(text);
          const r = range.getBoundingClientRect();
          return Math.round((r.left + (r.width - parseFloat(getComputedStyle(text).letterSpacing)) / 2 - innerWidth / 2) * 100) / 100;
        }));
      };
      await topBar('community');
      await shot(page, `fixes-topbar-community-${size}`);
      await page.getByRole('tab', { name: 'YOUR WORKOUTS' }).click();
      await page.waitForTimeout(500);
      await topBar('workouts');
      const wed = page.getByTestId('this-week-row-wed');
      const label = wed.getByText('WEDNESDAY · COW', { exact: true });
      const wednesday = (await label.isVisible()) && (await label.evaluate((n) => getComputedStyle(n).color)) === 'rgb(229, 184, 11)';
      await shot(page, `fixes-week-${size}`);
      await page.getByRole('tab', { name: 'THE DECK' }).click();
      await page.waitForTimeout(500);
      await topBar('deck');
      await page.getByRole('tab', { name: "DOC'S COWS" }).click();
      await page.waitForTimeout(700);
      await topBar('cows');
      const lines = page.getByTestId('cow-prescribed-line').filter({ visible: true });
      await lines.first().evaluate((n) => n.scrollIntoView({ block: 'center' }));
      await page.waitForTimeout(300);
      const bells = [];
      for (let i = 0; i < (await lines.count()); i++) bells.push({ rows: await lineRects(lines.nth(i)), ...(await lines.nth(i).evaluate((n) => ({ text: n.textContent, size: getComputedStyle(n).fontSize, fits: n.scrollWidth <= n.clientWidth }))) });
      await shot(page, `fixes-cow-${size}`);

      await page.getByTestId('open-sidebar').click();
      await page.waitForTimeout(400);
      const quote = page.getByText('Look and feel better than you did 10 years ago');
      const menuQuote = quote.filter({ visible: true }).last();
      await menuQuote.scrollIntoViewIfNeeded();
      const quoteText = await menuQuote.evaluate((n) => n.textContent);
      const quoteRows = await lineRects(menuQuote);
      await shot(page, `fixes-menu-${size}`);

      await page.getByTestId('sidebar-settings').click();
      await page.getByTestId('settings-profile').waitFor();
      await page.waitForTimeout(400);
      await shot(page, `fixes-settings-${size}`);
      await page.getByTestId('settings-profile').click();
      await page.waitForTimeout(500);
      const onTop = (id) => page.getByTestId(id).evaluate((n) => { const r = n.getBoundingClientRect(); return n.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); });
      const profileOpened = (await onTop('close-profile')) && page.url().endsWith('/menu/profile');
      await shot(page, `fixes-settings-profile-${size}`);
      await page.getByTestId('close-profile').click();
      await page.waitForTimeout(400);
      const backToSettings = (await onTop('settings-profile')) && page.url().endsWith('/menu/settings');
      await page.getByTestId('close-settings').click();

      await page.getByTestId('sidebar-memberships').click();
      await page.getByTestId('jump-train-in-person').waitFor();
      await page.waitForTimeout(400);
      await shot(page, `fixes-memberships-top-${size}`);
      const top = (id) => page.getByTestId(id).evaluate((n) => { let p = n.parentElement; while (!/auto|scroll/.test(getComputedStyle(p).overflowY)) p = p.parentElement; return Math.round(n.getBoundingClientRect().top - p.getBoundingClientRect().top); });
      await page.getByTestId('jump-train-in-person').click();
      await page.waitForTimeout(1500);
      const inPerson = await top('in-person-section');
      await shot(page, `fixes-memberships-in-person-${size}`);
      await page.getByTestId('jump-train-in-person').evaluate((n) => { let p = n.parentElement; while (!/auto|scroll/.test(getComputedStyle(p).overflowY)) p = p.parentElement; p.scrollTop = 0; });
      await page.waitForTimeout(300);
      await page.getByTestId('jump-train-online').click();
      await page.waitForTimeout(1200);
      const online = await top('online-section');
      return {
        wednesday, profileOpened, backToSettings,
        bellsOneLine: bells.length === 2 && bells.every((b) => b.rows === 1 && b.fits),
        menuQuote: quoteRows === 2 && quoteText === 'Look and feel better than you did 10 years ago\nwith just 2 hours of kettlebell training a week.',
        topBarCentered: Object.values(offCenter).flat().every((v) => Math.abs(v) <= 0.6),
        jumped: Math.abs(inPerson) <= 1 && Math.abs(online) <= 1,
        _: { offCenter, bells, quoteText, quoteRows, inPerson, online },
      };
    });

    check(`menu-boathouse-${size}`, 'TRAIN AT THE BOATHOUSE has its second line and a rounded gold background with nothing cut off, no other row changed, and a tap opens the Boathouse Schedule', async (open) => {
      const page = await open(Object.assign(createBackend(), { classes: classSessions(TEST_MONDAY) }, ONLINE), MEMBER, viewport, startClock(TEST_MONDAY));
      await page.getByTestId('open-sidebar').click();
      const row = page.getByTestId('sidebar-schedule');
      await row.waitFor();
      await page.waitForTimeout(400);
      const look = (id) => page.getByTestId(id).evaluate((n) => {
        const c = getComputedStyle(n);
        const texts = [...n.querySelectorAll('div')].filter((d) => !d.children.length && d.textContent.length > 1);
        return { bg: c.backgroundColor, round: parseFloat(c.borderTopLeftRadius), left: texts[0].getBoundingClientRect().left, fits: texts.every((t) => t.scrollWidth <= t.clientWidth + 1), lines: texts.map((t) => t.textContent), heights: texts.map((t) => t.clientHeight), h: n.offsetHeight };
      });
      const gold = await look('sidebar-schedule');
      const plain = await look('sidebar-merch');
      await row.scrollIntoViewIfNeeded();
      await shot(page, `menu-boathouse-${size}`);
      await row.click();
      await page.getByTestId('close-full-schedule').waitFor();
      await page.waitForTimeout(900);
      const opened = (await page.locator('body').innerText()).includes('BOATHOUSE SCHEDULE');
      await shot(page, `menu-boathouse-opened-${size}`);
      await page.getByTestId('close-full-schedule').click();
      await page.waitForTimeout(400);
      return {
        words: gold.lines.join('|') === "TRAIN AT THE BOATHOUSE|In Ventnor? See this week's classes",
        gold: gold.bg === 'rgb(249, 233, 168)' && gold.round >= 8 && plain.bg === 'rgba(0, 0, 0, 0)',
        oneLineEach: gold.fits && gold.heights.every((h) => h < 26), linedUp: Math.abs(gold.left - plain.left) < 1,
        opened, backToMenu: await row.isVisible(), _: { gold, plain },
      };
    });

    check(`share-post-${size}`, 'Share on my own workout posts opens the same share card from the feed and from POST, for old weekly and deck posts, and never on text posts or anyone else\'s', async (open) => {
      const mine = (id, minutesAgo, over) => makePost(id, minutesAgo, { kind: 'wod', category: 'Workout', author_id: MEMBER, profiles: { display_name: NAMES[MEMBER], avatar_url: null }, body: '', workout_notes: 'Felt strong', ...over });
      const day = new Date('2026-11-24T00:00:00');
      const db = Object.assign(createBackend(), {
        wod_completions: [wodRow('w1', 'tue', day, { workout_title: 'Swing Ladder' })],
        posts: [
          mine('saved', 30 * 24 * 60, { title: 'My best one yet', workout_title: 'My best one yet', linked_workout_day_key: 'attempt:w1@tue:2026-11-23' }),
          mine('oldest', 40 * 24 * 60, { title: 'IRON GRIP · NOV 17, 2026', workout_title: 'IRON GRIP · NOV 17, 2026', linked_workout_day_key: null }),
          mine('deck', 50 * 24 * 60, { title: 'Jen Loves Counting · NOV 7, 2026', workout_title: 'Jen Loves Counting', linked_workout_day_key: 'deck:A-spade:2026-11-7' }),
          mine('plain', 60 * 24 * 60, { kind: 'text', title: 'Hello', body: 'Hi all' }),
          makePost('theirs', 70 * 24 * 60, { kind: 'wod', title: 'Swing Ladder', workout_title: 'Swing Ladder', body: '' }),
        ],
      });
      const page = await open(db, MEMBER, viewport, startClock(TEST_MONDAY));
      const card = page.getByTestId('completion-share-card');
      const info = async () => { await card.waitFor(); await page.getByTestId('completion-share-card-loading').waitFor({ state: 'hidden' }); return JSON.parse(await page.getByTestId('completion-share-card-debug').textContent()); };
      const menuText = async (id) => { await page.getByTestId(id).click(); return page.getByTestId('alert-backdrop').innerText(); };
      const got = {};
      for (const id of ['saved', 'oldest', 'deck']) {
        const menu = await menuText(`post-menu-${id}`);
        if (id === 'saved') await shot(page, `share-menu-${size}`);
        if (!/Share/.test(menu) || !/Edit/.test(menu)) return { menu: false, _: menu };
        await page.getByTestId('alert-backdrop').getByText('Share', { exact: true }).click();
        got[id] = await info();
        await shot(page, `share-card-${id}-${size}`);
        // BACK has the top of the screen to itself, and the whole card still fits.
        got[id].clear = await page.evaluate(() => {
          const box = (id) => document.querySelector(`[data-testid="${id}"]`).getBoundingClientRect();
          const back = box('completion-share-card-close');
          const card = document.querySelector('#completion-share-card-canvas-host canvas').getBoundingClientRect();
          const hit = document.elementFromPoint(back.x + back.width / 2, back.y + back.height / 2);
          return document.querySelector('[data-testid="completion-share-card-close"]').contains(hit) && back.top >= 0 && back.bottom <= card.top && card.bottom <= box('share-to-story').top && box('share-to-story').bottom <= innerHeight;
        });
        await page.getByTestId('completion-share-card-close').click();
      }
      const plain = await menuText('post-menu-plain');
      await page.getByTestId('alert-backdrop').getByText('Cancel', { exact: true }).click();
      const theirs = await page.getByTestId('post-menu-theirs').count();
      await page.getByTestId('post-card-saved').click();
      await page.getByTestId('post-detail-menu').waitFor();
      await shot(page, `share-post-screen-${size}`);
      await page.getByTestId('post-detail-menu').click();
      await page.getByTestId('alert-backdrop').getByText('Share', { exact: true }).click();
      const again = await info();
      const onTop = await page.getByTestId('share-to-story').evaluate((n) => { const r = n.getBoundingClientRect(); return n.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); });
      await page.getByTestId('completion-share-card-close').click();
      const backOnPost = await page.getByTestId('post-detail-menu').isVisible();
      return {
        backClear: ['saved', 'oldest', 'deck'].every((id) => got[id].clear),
        saved: got.saved.title === 'Swing Ladder' && got.saved.date === '2026-11-24', oldest: got.oldest.title === 'IRON GRIP' && got.oldest.date === '2026-11-17',
        deck: got.deck.variant === 'deck' && got.deck.title === 'Jen Loves Counting' && got.deck.date === '2026-11-7' && got.deck.noLineText === 'CARD 1 OF 52',
        notOnText: !/Share/.test(plain), notOnTheirs: theirs === 0, sameFromPost: JSON.stringify({ ...again, clear: got.saved.clear }) === JSON.stringify(got.saved), onTop, backOnPost, _: got,
      };
    });

    check(`home-results-${size}`, 'a day in the list opens its workout with every result posted for it this week under it, newest first, and posting one adds it there', async (open) => {
      const db = {
        posts: [
          wodPost('new', 10 - 2 * DAY, 'My own title', 'attempt:a@tue:2026-12-28'),
          wodPost('titled', 30 - 2 * DAY, 'SWING LADDER · DEC 29, 2026', 'attempt:b'),
          wodPost('dated', 60 - 2 * DAY, 'Swing Ladder', 'wod:tue:2026-12-29', { pinned: true }),
          // Not this workout: last week's, a late log of last week's, another day, a deck card, and a plain post.
          wodPost('last', 8 * DAY - 2 * DAY, 'SWING LADDER · DEC 22, 2026', 'attempt:c'),
          wodPost('late', 40 - 2 * DAY, 'SWING LADDER · DEC 29, 2026', 'attempt:d@tue:2026-12-21'),
          wodPost('mon', 50 - 2 * DAY, 'KETTLEBELL STRENGTH · DEC 28, 2026', 'attempt:e'),
          wodPost('deck', 55 - 2 * DAY, 'Swing Ladder', 'deck:A-spade:2026-12-29'),
          makePost('chat', 56 - 2 * DAY, { title: 'Swing Ladder' }),
        ],
      };
      const { page, results, cell, wod, back } = await openHome(open, db);
      const heading = (await page.getByTestId('this-week-card').innerText()).startsWith('THIS WEEK OF WORKOUTS');
      await shot(page, `home-list-${size}`);
      await page.getByTestId('this-week-row-tue').click();
      const first = await results();
      const title = await wod.innerText();
      await page.getByTestId('crew-results').scrollIntoViewIfNeeded();
      await page.getByTestId('crew-results').getByTestId('post-card-new').scrollIntoViewIfNeeded();
      await shot(page, `home-results-${size}`);
      await page.getByTestId('crew-results').getByTestId('post-card-new').click();
      await page.locator('#post-detail-comment-input-field').waitFor();
      const opens = await page.locator('#post-detail-comment-input-field').isVisible();
      await page.getByTestId('close-post-detail').click();
      await cell(0).click();
      const monday = await results();
      await cell(3).click();
      await page.getByTestId('crew-results').waitFor();
      const empty = await page.getByTestId('crew-results-empty').innerText();
      await page.getByTestId('week-day-detail-log').click();
      await page.locator('#log-results-notes-input').fill('Strong today');
      await page.getByTestId('post-to-community').click();
      await page.waitForTimeout(300);
      await page.getByTestId('alert-backdrop').getByText('POST IT', { exact: true }).click();
      await page.waitForTimeout(1500);
      await page.getByTestId('close-log-results').click();
      const posted = await results();
      await back.click();
      await page.getByTestId('this-week-card').waitFor();
      return { heading, title: title === 'Swing Ladder', first: first === 'new,titled,dated', opens, monday: monday === 'mon', empty: empty === 'Be the first to log this one.', posted: posted === 'post8', _: { first, monday, posted } };
    });

    check(`home-how-to-${size}`, 'HOW TO DO IT starts closed on an open workout, opens and closes on a tap with its arrow, and the format and movements never leave', async (open) => {
      const weeks = [-1, 0].map(scheduledWeek);
      for (const week of weeks) for (const w of week.scheduled_wods) w.notes = "Doc's WOD: 12/29\nRest as needed and go up in weight as you move through the workout.";
      const { page, cell } = await openHome(open, { scheduled_weeks: weeks });
      const toggle = page.getByTestId('week-day-detail-how-to-toggle');
      const state = async () => {
        await toggle.waitFor();
        const text = page.getByTestId('week-day-detail-how-to-text');
        return {
          text: (await text.count()) ? await text.innerText() : null,
          arrow: (await toggle.innerText()).replace('HOW TO DO IT', '').trim(),
          always: (await page.getByText('30 Minute AMQRAP', { exact: true }).isVisible()) && (await page.getByTestId('move-line-2').isVisible()),
        };
      };
      const openTuesday = async () => {
        await cell(1).click();
        await page.getByTestId('this-week-row-tue').click();
      };
      await openTuesday();
      const first = await state();
      const tall = (await toggle.boundingBox()).height >= 44;
      await shot(page, `home-how-to-closed-${size}`);
      await toggle.click();
      const opened = await state();
      await shot(page, `home-how-to-open-${size}`);
      await toggle.click();
      const again = await state();
      await toggle.click();
      await cell(3).click();
      await page.getByText('Full Body Basics', { exact: true }).first().waitFor();
      const nextDay = await state();
      await page.getByTestId('docs-cows-back').click();
      await page.getByTestId('past-week-2026-12-21').click();
      await page.getByTestId('past-week-row-2026-12-21-tue').click();
      const past = await state();
      return {
        closed: first.text === null, tall, words: opened.text === 'As Many Quality Rounds As Possible\n\nRest as needed and go up in weight as you move through the workout.',
        arrowFlips: opened.arrow !== first.arrow && again.arrow === first.arrow, closesAgain: again.text === null,
        nextDayClosed: nextDay.text === null, pastClosed: past.text === null, always: [first, opened, again, past].every((x) => x.always), _: { first, opened },
      };
    });

    check(`home-highlight-${size}`, 'a day on the strip only marks its row in the list, that row or any other opens in one tap, BACK keeps the mark, and with a workout open the strip swaps days', async (open) => {
      const { page, results, cell, wod, back } = await openHome(open, { posts: [wodPost('tue', 10 - 2 * DAY, 'SWING LADDER · DEC 29, 2026', 'attempt:a@tue:2026-12-28')] });
      // The rows wearing the gold edge, and whether they can be seen.
      const marked = async () => {
        await page.waitForTimeout(500);
        return page.evaluate(() => [...document.querySelectorAll('[data-testid^="this-week-row-"]')].filter((n) => getComputedStyle(n).borderLeftWidth === '3px').map((n) => {
          const r = n.getBoundingClientRect();
          return n.dataset.testid.slice(14) + (n.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) ? '' : ' hidden');
        }).join());
      };
      const onList = async () => (await page.getByTestId('this-week-card').count()) === 1 && (await wod.count()) === 0;
      const today = await marked();
      const seen = {};
      for (const [i, key] of [[1, 'tue'], [2, 'wed'], [4, 'fri'], [1, 'tue']]) {
        await cell(i).click();
        seen[key] = `${await marked()} ${await onList()}`;
      }
      await shot(page, `home-highlight-${size}`);
      await page.getByTestId('this-week-row-tue').click();
      const crew = await results();
      const title = await wod.innerText();
      await back.click();
      const kept = await marked();
      await page.getByTestId('this-week-row-thu').click();
      await wod.waitFor();
      const direct = await wod.innerText();
      await cell(0).click();
      await page.getByText('Kettlebell Strength', { exact: true }).first().waitFor();
      const swapped = await wod.innerText();
      await cell(5).click();
      return {
        today: today === 'wed', marks: ['tue', 'wed', 'fri'].every((k) => seen[k] === `${k} true`), crew: crew === 'tue', title: title === 'Swing Ladder',
        kept: kept === 'tue', direct: direct === 'Full Body Basics', swapped: swapped === 'Kettlebell Strength', weekend: await onList(), _: { today, seen, crew, kept },
      };
    });

    check(`home-past-weeks-${size}`, 'past weeks run newest first, open to their five workouts, and each opens its workout, results and final COW leaderboard; BACK returns to the same place', async (open) => {
      const score = (id, title, at, over) => ({ id, user_id: OTHER, challenge_title: title, kettlebell_kg: '24', rounds: '12', reps: '3', time_taken: '', tag: 'Online', level: 'Rx', team: null, is_pb: false, edited_at: null, created_at: at.toISOString(), profiles: { display_name: NAMES[OTHER] }, ...over });
      const { page, results, wod, back } = await openHome(open, {
        posts: [wodPost('then', 7 * DAY, 'SWING LADDER · DEC 22, 2026', 'attempt:x'), wodPost('now', 10 - 2 * DAY, 'SWING LADDER · DEC 29, 2026', 'attempt:y')],
        challenge_entries: [score('s1', 'Closing Bell 1', weekday(-1, 2)), score('s2', 'Closing Bell 1', weekday(0, 2)), score('s3', 'Opening Bell', weekday(0, 2))],
      });
      const order = await page.locator('[data-testid^="past-week-2"]').evaluateAll((n) => n.map((x) => x.dataset.testid.slice(10)).join());
      await page.getByTestId('past-week-2026-12-21').click();
      const rows = await page.locator('[data-testid^="past-week-row-"][tabindex]').count();
      await page.getByTestId('past-week-row-2026-12-21-fri').scrollIntoViewIfNeeded();
      await shot(page, `home-past-weeks-${size}`);
      const top = () => page.getByTestId('past-week-row-2026-12-21-tue').evaluate((n) => Math.round(n.getBoundingClientRect().top));
      const before = await top();
      await page.getByTestId('past-week-row-2026-12-21-tue').click();
      const crew = await results();
      const title = await wod.innerText();
      const address = (await page.evaluate(() => location.pathname)).endsWith('/your-workouts/2026-12-21-tue');
      const atTop = await page.getByTestId('date-strip').isVisible() && (await page.getByTestId('date-strip').boundingBox()).y > 0;
      await shot(page, `home-past-workout-${size}`);
      await back.click();
      await page.waitForTimeout(500);
      const after = await top();
      await page.getByTestId('past-week-row-2026-12-21-wed').click();
      await page.getByTestId('past-cow').waitFor();
      await page.waitForTimeout(300);
      const cow = (await page.getByTestId('past-cow').innerText()).toUpperCase();
      await shot(page, `home-past-cow-${size}`);
      return {
        order: order === '2026-12-21,2026-12-14', rows: rows === 5, title: title === 'Swing Ladder', crew: crew === 'then', address, atTop, samePlace: before === after,
        cow: cow.includes('CLOSING BELL 1') && cow.includes('FINAL · 1 SCORE') && !cow.includes('SCORES CLOSE'),
        _: { order, rows, crew, before, after, cow },
      };
    });

    check(`home-date-${size}`, 'the day on a workout card is big, green and in the headline font, clear of the video, on open and locked days alike', async (open) => {
      const week = scheduledWeek(0);
      week.scheduled_wods[3].video_url = 'https://youtube.com/shorts/Cn5hq_s52QM';
      const style = (locator) => locator.evaluate((n) => {
        const css = getComputedStyle(n);
        return [css.fontSize, css.fontFamily, css.color].join();
      });
      const { page, wod } = await openHome(open, { scheduled_weeks: [week] });
      await stubYoutube(page);
      await page.getByTestId('this-week-row-fri').click();
      await wod.waitFor();
      await page.waitForTimeout(900);
      const date = page.getByTestId('week-day-detail-date');
      const text = await date.innerText();
      const rect = (locator) => locator.evaluate((n) => n.getBoundingClientRect().toJSON());
      const [d, v] = [await rect(date), await rect(page.getByTestId('watch-video-breakdown'))];
      const openStyle = await style(date);
      const movesBelow = (await rect(page.getByTestId('move-line-1'))).bottom < (await rect(page.getByRole('tab').first())).top;
      const titleSize = await wod.evaluate((n) => parseFloat(getComputedStyle(n).fontSize));
      await shot(page, `home-date-${size}`);
      const { page: locked } = await openHome(open, Object.assign({ scheduled_weeks: [week] }, LOCKED));
      await locked.goto(`${base}/?/your-workouts/fri`, { waitUntil: 'networkidle' });
      const line = locked.getByTestId('week-day-detail-locked-line');
      await line.waitFor();
      await shot(locked, `home-date-locked-${size}`);
      const ratio = parseFloat(openStyle) / titleSize;
      return { text: text === 'FRIDAY, JANUARY 1', ratio: ratio >= 0.6 && ratio <= 0.7, oneLine: d.height < 30, clear: v.top - d.bottom >= 8, movesBelow, green: openStyle.endsWith('rgb(7, 102, 82)'), same: openStyle === await style(line), _: { text, openStyle, gap: v.top - d.bottom } };
    });

    check(`home-locked-${size}`, 'without full access there is this week only, the strip marks a locked day and its row gives the join card, and a past week address gives the join card too', async (open) => {
      const { page, cell, wod } = await openHome(open, LOCKED);
      const noPast = (await page.getByTestId('past-weeks').count()) === 0;
      await cell(1).click();
      await page.waitForTimeout(400);
      const marksOnly = !(await page.locator('body').innerText()).includes('TUESDAY · Swing Ladder');
      await page.getByTestId('this-week-row-tue').click();
      await page.waitForTimeout(400);
      await shot(page, `home-locked-${size}`);
      const joinCard = (await page.locator('body').innerText()).includes('TUESDAY · Swing Ladder') && (await wod.count()) === 0;
      await page.goto(`${base}/?/your-workouts/2026-12-21-tue`, { waitUntil: 'networkidle' });
      await page.getByTestId('week-day-detail-locked-card').waitFor();
      const pastLocked = (await wod.count()) === 0 && (await page.getByTestId('docs-cows-back').count()) === 1;
      return { noPast, marksOnly, joinCard, pastLocked };
    });

    // Launch week, see launchWeek.ts: its COW is hidden, and so is every week
    // before it.
    check(`launch-week-${size}`, 'DOC\'S COWS says when the first COW drops, with no COW or leaderboard, and no week before launch can be browsed, opened or searched', async (open) => {
      const { page, wod } = await openHome(open, ONLINE);
      const body = () => page.locator('body').innerText();
      const list = await body();
      const noPast = (await page.locator('[data-testid^="past-week-"]').count()) === 0;
      await page.getByTestId('this-week-row-fri').scrollIntoViewIfNeeded();
      await shot(page, `launch-week-workouts-${size}`);
      await page.getByTestId('this-week-row-tue').click();
      const opens = (await wod.innerText()) === 'Swing Ladder';
      await page.getByTestId('docs-cows-back').click();
      await page.getByTestId('this-week-row-wed').click();
      const rowCard = await page.getByTestId('first-cow-card').first().isVisible();
      await page.getByTestId('docs-cows-back').click();
      await page.goto(`${base}/?/your-workouts/2026-12-21-tue`, { waitUntil: 'networkidle' });
      await page.getByTestId('this-week-card').waitFor();
      const noOldAddress = (await wod.count()) === 0;
      await page.getByRole('tab', { name: /DOC'S COWS/ }).click();
      await page.getByTestId('first-cow-card').filter({ visible: true }).waitFor();
      await page.waitForTimeout(500);
      const cows = await page.evaluate(() => document.querySelector('[data-testid="first-cow-card"]').closest('#root').innerText);
      await shot(page, `launch-week-cows-${size}`);
      await page.getByTestId('open-search').click();
      const find = async (q) => {
        await page.locator('#app-search-input').fill(q);
        await page.waitForTimeout(300);
        return (await page.locator('[data-testid^="search-result-wod"], [data-testid^="search-result-cow"]').allInnerTexts()).map((t) => t.split('\n')[0]).join();
      };
      const bell = await find('bell');
      const swing = await find('swing');
      return {
        noPast, opens, rowCard, noOldAddress, noName: !/opening bell/i.test(list + cows), noBoard: !/this week's leaderboard|scores? posted|post your score/i.test(cows),
        says: cows.includes('YOUR FIRST COW OF 2027 DROPS NEXT WEEK') && cows.includes('The first one drops Sunday 1/3 at 6 PM ET.'),
        bell: bell === '', swing: swing === 'Swing Ladder · TUE DEC 29', _: { bell, swing },
      };
    });

    check(`launch-after-${size}`, 'from the week of January 4 the COW is back as usual, and launch week is the oldest past week, without its COW', async (open) => {
      const page = await open(Object.assign(createBackend(), { scheduled_weeks: [-1, 0, 1, 2].map(scheduledWeek) }, ONLINE), MEMBER, viewport, startClock('2027-01-12T09:00:00'));
      await page.getByRole('tab', { name: 'YOUR WORKOUTS' }).click();
      const past = page.locator('[data-testid^="past-week-2"]');
      await past.first().waitFor();
      const order = await past.evaluateAll((n) => n.map((x) => x.dataset.testid.slice(10)).join());
      await page.getByTestId('past-week-2026-12-28').click();
      const row = await page.getByTestId('past-week-row-2026-12-28-wed').innerText();
      await page.getByTestId('past-week-row-2026-12-28-fri').scrollIntoViewIfNeeded();
      await shot(page, `launch-after-oldest-week-${size}`);
      await page.getByTestId('past-week-row-2026-12-28-tue').click();
      const opens = await page.getByTestId('week-day-detail-wod-title').innerText();
      await page.getByRole('tab', { name: /DOC'S COWS/ }).click();
      await page.getByTestId('cow-hero').filter({ visible: true }).waitFor();
      const card = await page.getByTestId('first-cow-card').count();
      const cow = await page.locator('body').innerText();
      return { order: order === '2027-01-04,2026-12-28', row: !/bell/i.test(row), opens: opens === 'Swing Ladder', cow: card === 0 && /closing bell -2/i.test(cow), _: { order, row } };
    });

    check(`home-old-address-${size}`, 'an address saved when workouts were on Community opens the same workout here', async (open) => {
      const { page, wod } = await openHome(open, {});
      await page.goto(`${base}/?/community/tue`, { waitUntil: 'networkidle' });
      await wod.waitFor();
      return { opened: (await wod.innerText()) === 'Swing Ladder', tab: await page.getByTestId('date-strip').isVisible() };
    });

    // Word for word: title, body, the tab it opens, and what each ring holds.
    const TOUR = [
      ['THE FOUR ROOMS', "The app has four rooms, right down here: Community, Your Workouts, Doc's COWS and The Deck. Here's a quick walk through each one.", 0, 'all'],
      ['COMMUNITY', 'This is where the crew lives. Tap LOG IT. POST IT. to share your workouts, PRs and wins, and cheer everyone else on.', 0, 'composer-bar'],
      ['YOUR WORKOUTS', "Your week of Doc's workouts lives here. Tap a day to see the workout, the video breakdown, and how the crew did. A new week drops every Sunday at 6 PM ET.", 1, 'date-strip'],
      ["DOC'S COWS", "Doc's Challenge of the Week. Take on the COW, post your score, and see where you land on the leaderboard.", 2, 'tab'],
      ['THE DECK', "Doc's Digital Deck of WODs. 54 workouts, one bell, about 30 minutes each. Tap THE DECK, then shuffle for a random card or browse them all. Finish a card to collect it.", 3, 'tab'],
    ];
    const walkTour = async (page, prefix, locked) => {
      const card = page.getByTestId('tour-card');
      const bad = [];
      for (const [i, [title, body, tab, target]] of TOUR.entries()) {
        await card.waitFor();
        await page.waitForTimeout(900);
        const text = (await card.innerText()).split('\n').map((l) => l.trim()).filter(Boolean);
        const says = locked && i > 1 ? `${body} Unlocks with a membership.` : body;
        const tabs = await page.getByRole('tab').evaluateAll((all) => all.map((n) => {
          const words = document.createRange();
          words.selectNodeContents(n);
          const [r, w] = [n.getBoundingClientRect(), words.getBoundingClientRect()];
          return { x: r.x, width: r.width, selected: n.getAttribute('aria-selected') === 'true', words: { x: w.x, y: w.y, width: w.width, height: w.height } };
        }));
        const boxes = { c: await card.boundingBox(), ring: await page.getByTestId('tour-spotlight').boundingBox() };
        const second = page.getByTestId('tour-spotlight-tab');
        const tabRing = target === 'tab' ? boxes.ring : target === 'all' ? null : await second.boundingBox();
        const inside = (o, b) => b.x >= o.x - 0.6 && b.y >= o.y - 0.6 && b.x + b.width <= o.x + o.width + 0.6 && b.y + b.height <= o.y + o.height + 0.6;
        const facts = {
          text: text[0] === `${i + 1} OF 5` && text.includes(title) && text.includes(says),
          noEmoji: !/[\p{Extended_Pictographic}\u2660-\u2667]/u.test(text.join(' ')),
          dots: (await page.getByTestId('tour-dots').locator('> *').count()) === 5,
          tab: tabs[tab].selected,
          ring: target === 'all' ? tabs.every((t) => inside(boxes.ring, t.words)) : target === 'tab' || inside(boxes.ring, await page.getByTestId(target).boundingBox()),
          // Around its own tab's icon and words, and never onto the next tab.
          tabRing: !tabRing ? (await second.count()) === 0 : inside(tabRing, tabs[tab].words) && inside({ ...tabRing, x: tabs[tab].x, width: tabs[tab].width }, tabRing),
          onScreen: boxes.c.y >= 0 && boxes.c.y + boxes.c.height <= viewport.height,
          clear: [boxes.ring, tabRing].every((r) => !r || boxes.c.y >= r.y + r.height || boxes.c.y + boxes.c.height <= r.y),
          // A new account's feed can be too short to make room for it.
          picture: (await page.getByTestId('tour-picture').count()) === (i === 1 ? 1 : 0) || (i === 1 && prefix.startsWith('visit')),
        };
        Object.entries(facts).forEach(([k, ok]) => ok || bad.push(`${i + 1} ${k}`));
        if (Object.values(facts).includes(false)) bad.push({ text, tabs, boxes, tabRing });
        await shot(page, `${prefix}-${i + 1}-${size}`);
        await page.getByTestId('tour-next').click();
      }
      await page.waitForTimeout(600);
      const ended = (await card.count()) === 0 && (await page.getByRole('tab').first().getAttribute('aria-selected')) === 'true';
      return { stops: bad.length === 0, ended, _: { bad } };
    };
    const tourDb = (over) => Object.assign(createBackend(), { posts: ['a', 'b', 'c'].map((id, i) => makePost(id, 10 * (i + 1))), scheduled_weeks: [scheduledWeek()], stories_feed: STORY }, over, { profile: { ...over.profile, tour_completed_at: null } });
    for (const [kind, over, locked] of [['online', ONLINE, false], ['in-person', { profile: {} }, false], ['locked', LOCKED, true]]) {
      check(`tour-${kind}-${size}`, 'five stops walk the rooms in order, each on its own tab with its rings on the right things, and it ends on Community', async (open) =>
        walkTour(await open(tourDb(over), MEMBER, viewport, startClock(TEST_MONDAY)), `tour-${kind}`, locked)
      );
    }

    check(`tour-skips-${size}`, 'a stop whose place is missing is left out of the dots and the count, and SKIP partway ends on Community', async (open) => {
      const page = await open(tourDb(ONLINE), MEMBER, viewport, async (page) => {
        await startClock(TEST_MONDAY)(page);
        await page.addInitScript(() => { window.__tourTestForceMissing = ['cows-tab']; });
      });
      const card = page.getByTestId('tour-card');
      const titles = [];
      for (let i = 0; i < 4; i++) {
        await card.waitFor();
        await page.waitForTimeout(700);
        const text = (await card.innerText()).split('\n').map((l) => l.trim());
        titles.push(text[0], TOUR.find((t) => text.includes(t[0]))[0]);
        if (i < 3) await page.getByTestId('tour-next').click();
      }
      const dots = await page.getByTestId('tour-dots').locator('> *').count();
      await page.getByTestId('tour-skip').click();
      await page.waitForTimeout(600);
      return { dots: dots === 4, order: titles.join() === '1 OF 4,THE FOUR ROOMS,2 OF 4,COMMUNITY,3 OF 4,YOUR WORKOUTS,4 OF 4,THE DECK', ended: (await card.count()) === 0 && (await page.getByRole('tab').first().getAttribute('aria-selected')) === 'true', _: { titles } };
    });

    // A real sign up in a Safari tab, on a phone where an earlier account had
    // tapped REMIND ME LATER.
    const signUp = async (open, over, at = TEST_MONDAY, extra = []) => {
      const db = Object.assign(createBackend(), { tab: true, posts: [makePost('p1', 0)], scheduled_weeks: [scheduledWeek()], stories_feed: STORY, classes: [...classSessions(TEST_MONDAY), ...extra] }, over, { profile: { ...over.profile, tour_completed_at: null } });
      const page = await open(db, null, viewport, async (page, json) => {
        await startClock(at)(page);
        await page.addInitScript((t) => localStorage.setItem('docsfitness.addToHomeScreenRemindAt.v1', String(t)), new Date(at).getTime() + 86400000);
        await page.route('**/auth/v1/signup**', (route) => json(route, {
          access_token: 't', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(new Date(at) / 1000) + 90 * 86400, refresh_token: 'r',
          user: { id: MEMBER, email: 'member@example.com', aud: 'authenticated', role: 'authenticated' },
        }));
      });
      await page.getByTestId('about-book-class').click();
      await page.getByTestId('welcome-email').fill('member@example.com');
      await page.getByTestId('welcome-password').fill('kettlebell1');
      await page.getByText('CONTINUE', { exact: true }).click();
      await page.getByTestId('add-to-home-screen-guide').waitFor({ timeout: 15000 });
      await page.waitForTimeout(700);
      return page;
    };

    // A reset link always opens a browser, never the installed app.
    check(`reset-link-${size}`, 'the password reset email asks for the full app address, its link shows SET NEW PASSWORD in Safari and in an app\'s own browser, even when the screen is late, and saving lands signed in on Community', async (open) => {
      const jwt = (id) => ['{"alg":"HS256","typ":"JWT"}', JSON.stringify({ sub: id, exp: Math.floor(Date.now() / 1000) + 3600, session_id: id }), 'x'].map((p) => Buffer.from(p).toString('base64url')).join('.');
      const visit = async ({ hash, signedInAs = null, userAgent, late, ask }) => {
        const seen = { sent: null, saved: null };
        const page = await open(Object.assign(createBackend(), { tab: true, posts: [makePost('p1', 0)], userAgent }), signedInAs, viewport, async (page, json) => {
          await page.route('**/auth/v1/**', (route) => {
            const req = route.request();
            const url = new URL(req.url());
            const user = { id: MEMBER, email: 'member@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: ago(9000) };
            if (url.pathname.endsWith('/recover')) seen.sent = url.searchParams.get('redirect_to');
            if (req.method() === 'PUT') seen.saved = JSON.parse(req.postData()).password;
            return json(route, url.pathname.endsWith('/recover') ? {} : user);
          });
        });
        const home = page.url().split(/[?#]/)[0].replace(/(docs-fitness-app\/).*/, '$1');
        if (ask) {
          await page.getByText('Sign in', { exact: false }).last().click();
          await page.getByTestId('sign-in-forgot-password').click();
          await page.getByTestId('forgot-password-email').fill('member@example.com');
          await page.getByTestId('forgot-password-send').click();
          await page.getByTestId('forgot-password-sent').waitFor();
          return { askedFor: seen.sent, right: seen.sent === home && home.endsWith('/docs-fitness-app/') };
        }
        // The fonts hold the whole app back, long after Supabase is done.
        if (late) await page.route('**/*.ttf', async (route) => { await new Promise((r) => setTimeout(r, 1500)); await route.continue(); });
        await page.goto('about:blank');
        await page.goto(`${home}#${hash}`);
        const field = page.getByTestId('new-password');
        const shown = await field.waitFor({ timeout: 9000 }).then(() => true, () => false);
        if (!shown || hash.startsWith('error')) return { shown };
        await page.locator('#docs-fitness-splash').waitFor({ state: 'detached', timeout: 15000 });
        if (!late && !userAgent) await shot(page, `reset-link-${size}`);
        await field.fill('kettlebell2');
        await page.getByTestId('confirm-password').fill('kettlebell2');
        await page.getByTestId('new-password-save').click();
        await page.getByTestId('open-sidebar').waitFor({ timeout: 15000 });
        // The usual panel in a Safari tab, over Community.
        await page.getByTestId('add-to-home-screen-remind-later').click({ timeout: 4000 }).catch(() => {});
        await page.waitForTimeout(700);
        if (!late && !userAgent) await shot(page, `reset-link-saved-${size}`);
        return {
          shown, saved: seen.saved, gone: (await field.count()) === 0,
          home: (await page.evaluate(() => document.querySelector('[role="tab"]')?.getAttribute('aria-selected'))) === 'true',
          tokenLeft: page.url().includes('access_token'), url: page.url(),
        };
      };
      const link = `access_token=${jwt(MEMBER)}&expires_in=3600&expires_at=${Math.floor(Date.now() / 1000) + 3600}&refresh_token=r2&token_type=bearer&type=recovery`;
      const inApp = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
      const works = (r) => r.shown && r.saved === 'kettlebell2' && r.gone && r.home && !r.tokenLeft;
      const [asked, safari, gmail, late, signedIn, used] = await Promise.all([
        visit({ ask: true }),
        visit({ hash: link }),
        visit({ hash: link, userAgent: inApp }),
        visit({ hash: link, late: true }),
        visit({ hash: link, signedInAs: MEMBER, late: true }),
        visit({ hash: 'error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired' }),
      ]);
      return {
        fullAddress: asked.right, safari: works(safari), gmail: works(gmail), late: works(late), alreadySignedIn: works(signedIn), usedLink: !used.shown,
        _: { asked, safari, gmail, late, signedIn, used },
      };
    });

    // The count is put on the profile by the database at sign up (migration_076).
    check(`legacy-first-load-${size}`, 'a new account that starts with 120 classes and has booked nothing gets LEGACY and its celebration on the very first load, and 49 gets nothing', async (open) => {
      const first = async (count, name) => {
        const over = { badge_grants: [], badge_celebrations: [], subscription: { plan: 'in_person_monthly', status: 'trialing' }, profile: { legacy_starting_count: count } };
        const page = await signUp(open, over);
        const party = page.getByTestId('badge-celebration');
        const waits = (await party.count()) === 0;
        await page.getByTestId('add-to-home-screen-remind-later').click();
        await page.getByTestId('tour-skip').click();
        const names = [];
        let line = '';
        for (let i = 0; i < 6; i++) {
          const up = await party.waitFor({ timeout: 6000 }).then(() => true, () => false);
          if (!up) break;
          await page.waitForTimeout(900);
          names.push(await page.getByTestId('badge-celebration-name').innerText());
          if (names[i] === 'LEGACY') {
            line = await page.getByTestId('badge-celebration-line').innerText();
            await shot(page, name);
          }
          await page.getByTestId('badge-celebration-done').click();
          await page.waitForTimeout(400);
        }
        return { waits, names, line, legacy: over.badge_grants.filter((g) => g.badge_id === 'legacy').map((g) => g.period_key).join(), saved: over.badge_celebrations.includes('legacy') };
      };
      const [at120, at49] = [await first(120, `legacy-first-load-${size}`), await first(49)];
      return {
        waits: at120.waits, once: at120.names.filter((n) => n === 'LEGACY').length === 1, line: at120.line === "You reached 100 classes at Doc's Fitness.",
        granted: at120.legacy === '100', saved: at120.saved, notBefore50: !at49.names.includes('LEGACY') && at49.legacy === '', _: { at120, at49 },
      };
    });

    const NO_PLAN = { subscription: { plan: null, status: null } };
    const PACK = { ...NO_PLAN, class_packs: [{ credits_remaining: 10, expires_at: '2027-12-01T00:00:00Z' }] };
    for (const [kind, over, locked] of [['pack', PACK, true], ['guest', NO_PLAN, true], ['full', {}, false]]) {
      check(`visit-${kind}-${size}`, 'a new account gets the home screen guide and then the tour, and Community has one schedule button', async (open) => {
        const page = await signUp(open, over);
        const waits = (await page.getByTestId('tour-card').count()) === 0;
        await shot(page, `visit-${kind}-guide-${size}`);
        await page.getByTestId('add-to-home-screen-remind-later').click();
        const tour = await walkTour(page, `visit-${kind}-tour`, locked);
        await shot(page, `visit-${kind}-community-${size}`);
        const oneButton = (await page.getByText(/SEE (FULL WEEKLY )?SCHEDULE/).count()) === 1;
        let joins = true;
        if (locked) {
          await page.getByTestId('status-banner-join-crew').click();
          joins = await page.getByText('UNLOCK EVERYTHING').first().waitFor().then(() => true);
        }
        return { waits, ...tour, oneButton, joins };
      });
    }

    // One phone and browser each: only its own steps, never a second way.
    const IOS = (os, rest) => `Mozilla/5.0 (iPhone; CPU iPhone OS ${os} like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) ${rest}`;
    const ANDROID = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36';
    const ADD_STEPS = ['Scroll down, tap Add to Home Screen', 'Tap Add'];
    const ANDROID_STEPS = ['Tap the three dots at the top right', 'Tap Add to Home screen or Install app', 'Tap Install'];
    const openGuide = async (open, userAgent, before) => {
      const db = Object.assign(createBackend(), { tab: true, userAgent, posts: [makePost('p1', 0)], scheduled_weeks: [scheduledWeek()], stories_feed: STORY }, { profile: { tour_completed_at: null } });
      const page = await open(db, MEMBER, viewport, async (page) => { await startClock(TEST_MONDAY)(page); if (before) await page.addInitScript(before); });
      await page.getByTestId('add-to-home-screen-guide').waitFor({ timeout: 15000 });
      await page.waitForTimeout(600);
      return page;
    };
    const guideLayout = async (page) => {
      const text = await page.getByTestId('add-to-home-screen-guide').innerText();
      const [icon, small, later, title] = await Promise.all([page.getByTestId('add-to-home-screen-icon').boundingBox(), page.getByTestId('add-to-home-screen-icon-small').boundingBox(), page.getByTestId('add-to-home-screen-remind-later').boundingBox(), page.getByText("PUT DOC'S ON YOUR HOME SCREEN").boundingBox()]);
      return {
        words: ['ONE LAST STEP', 'So it opens full screen like a real app, and reminders reach your phone.', 'Look for this icon on your home screen.', 'REMIND ME LATER'].every((t) => text.includes(t)) && !/[-\u2013\u2014]/.test(text),
        icons: icon.width === 60 && small.width < 60 && icon.x + icon.width <= title.x && (await page.getByTestId('add-to-home-screen-guide').locator('img').evaluateAll((all) => all.length === 2 && all.every((n) => n.naturalWidth > 0 && n.src === document.querySelector('link[rel="apple-touch-icon"]').href))),
        fits: later.y + later.height <= viewport.height,
        tourWaits: (await page.getByTestId('tour-card').count()) === 0,
      };
    };
    const stepsShown = (page) => page.locator('[data-testid^="add-to-home-screen-step-"]').evaluateAll((all) => all.map((n) => n.innerText.split('\n').filter((t) => /^Tap |^Scroll /.test(t.trim())).join()));
    for (const [kind, userAgent, steps] of [
      ['safari26', IOS('18_6', 'Version/26.1 Mobile/15E148 Safari/604.1'), ['Tap the three dots at the bottom right', 'Tap Share', 'Tap Add to Home Screen, then Add']],
      ['safari', IOS('18_5', 'Version/18.5 Mobile/15E148 Safari/604.1'), ['Tap the Share square at the bottom', ...ADD_STEPS]],
      ['chrome', IOS('26_1', 'CriOS/143.0.0.0 Mobile/15E148 Safari/604.1'), ['Tap Share at the top right, next to the address bar', ...ADD_STEPS]],
      ...(IPHONE ? [] : [['android-steps', ANDROID, ANDROID_STEPS]]),
      ['instagram', IOS('26_1', 'Mobile/23B85 Instagram 400.0.0.0'), []],
    ]) {
      check(`guide-${kind}-${size}`, 'the home screen guide shows only the steps for this phone and browser', async (open) => {
        const page = await openGuide(open, userAgent);
        const layout = await guideLayout(page);
        const shown = await stepsShown(page);
        await shot(page, `guide-${kind}-${size}`);
        const copy = (await page.getByTestId('add-to-home-screen-copy-link').count()) === (steps.length ? 0 : 1);
        const install = (await page.getByTestId('add-to-home-screen-install').count()) === 0;
        await page.getByTestId('add-to-home-screen-remind-later').click();
        await page.getByTestId('tour-card').waitFor();
        return { ...layout, steps: shown.join('|') === steps.join('|'), copy, install, closed: (await page.getByTestId('add-to-home-screen-guide').count()) === 0, _: { shown } };
      });
    }

    if (!IPHONE) check(`guide-install-${size}`, 'INSTALL THE APP opens the install prompt; a no leaves the steps, a yes says all set', async (open) => {
      const offer = (outcome) => `window.asked = 0; addEventListener('load', () => setTimeout(() => { const e = new Event('beforeinstallprompt', { cancelable: true }); e.prompt = async () => { window.asked++; }; e.userChoice = Promise.resolve({ outcome: '${outcome}' }); dispatchEvent(e); }, 300));`;
      const page = await openGuide(open, ANDROID, offer('dismissed'));
      const button = page.getByTestId('add-to-home-screen-install');
      await button.waitFor();
      const layout = await guideLayout(page);
      const only = (await button.innerText()) === 'INSTALL THE APP' && (await stepsShown(page)).length === 0;
      await shot(page, `guide-install-${size}`);
      await button.click();
      await page.getByTestId('add-to-home-screen-steps').waitFor();
      const no = (await stepsShown(page)).join('|') === ANDROID_STEPS.join('|') && (await page.evaluate(() => window.asked)) === 1;
      const second = await openGuide(open, ANDROID, offer('accepted'));
      await second.getByTestId('add-to-home-screen-install').click();
      await second.getByTestId('add-to-home-screen-all-set').click();
      await second.waitForTimeout(600);
      return { ...layout, only, no, yes: (await second.getByTestId('add-to-home-screen-guide').count()) === 0 && (await second.getByTestId('tour-card').count()) === 0 };
    });

    check(`guide-menu-${size}`, 'the menu row opens the same guide and BACK returns to the menu; an installed app has neither', async (open) => {
      const db = () => Object.assign(createBackend(), { userAgent: IOS('18_6', 'Version/26.1 Mobile/15E148 Safari/604.1'), posts: [makePost('p1', 0)] });
      const page = await open(Object.assign(db(), { tab: true }), MEMBER, viewport, startClock(TEST_MONDAY));
      await page.getByTestId('add-to-home-screen-remind-later').click();
      await page.getByTestId('open-sidebar').click();
      await page.getByTestId('sidebar-add-to-home-screen').click();
      await page.getByTestId('add-to-home-screen-guide').waitFor();
      await page.waitForTimeout(400);
      const { fits } = await guideLayout(page);
      await shot(page, `guide-menu-${size}`);
      await page.getByTestId('add-to-home-screen-back').click();
      const back = await page.getByTestId('sidebar-add-to-home-screen').waitFor().then(() => true);
      const app = await open(db(), MEMBER, viewport, startClock(TEST_MONDAY));
      await app.waitForTimeout(800);
      const never = (await app.getByTestId('add-to-home-screen-guide').count()) === 0;
      await app.getByTestId('open-sidebar').click();
      await app.waitForTimeout(400);
      return { fits, back, never, noRow: (await app.getByTestId('sidebar-add-to-home-screen').count()) === 0 };
    });

    check(`deck-browse-${size}`, 'browse mode shows all 54 cards face up with name and format, spades then hearts then clubs then diamonds then the Jokers, and one tap opens a card', async (open) => {
      const db = Object.assign(createBackend(), ONLINE, { deck_completions: [{ id: 'd1', user_id: MEMBER, card_id: '2-spade', completed_at: TEST_MONDAY, notes: '', movement_weights: {} }] });
      const page = await open(db, MEMBER, viewport, startClock(TEST_MONDAY));
      await page.getByRole('tab', { name: /THE DECK/ }).click();
      const shuffle = await page.getByTestId('shuffle-deck-button').isVisible();
      await page.getByText('BROWSE DECK', { exact: true }).click();
      await page.getByTestId('browse-card-joker-red').waitFor();
      const cards = await page.locator('[data-testid^="browse-card-"]').evaluateAll((all) => all.map((n) => {
        const texts = [...n.querySelectorAll('div')].filter((d) => !d.children.length && d.textContent);
        const box = n.getBoundingClientRect();
        // Where the letters themselves are, one box per printed line.
        const ink = (d) => { const r = document.createRange(); r.selectNodeContents(d); return [...r.getClientRects()]; };
        const touch = (x, y) => x.left < y.right - 1 && y.left < x.right - 1 && x.top < y.bottom - 2 && y.top < x.bottom - 2;
        const [corner, turned, ...rest] = texts;
        const ladder = rest.find((d) => /^\d+(-\d+)+$/.test(d.textContent));
        const done = rest.find((d) => d.textContent.includes('DONE'));
        const words = rest.filter((d) => d !== done);
        const edges = [corner, turned, ...(done ? [done] : [])].map((d) => d.getBoundingClientRect());
        return {
          id: n.dataset.testid.slice(12), shape: Math.round((box.height / box.width) * 100) / 100, row: Math.round(box.top),
          cut: rest.some((d) => d.scrollHeight > d.clientHeight + 1), lines: texts.map((d) => d.textContent),
          fits: texts.every((d) => ink(d).every((r) => r.left >= box.left && r.right <= box.right && r.top >= box.top && r.bottom <= box.bottom)),
          overlaps: words.filter((d) => ink(d).some((r) => edges.some((e) => touch(r, e)))).map((d) => d.textContent),
          corners: corner.textContent === turned.textContent && getComputedStyle(turned).transform.startsWith('matrix(-1') && getComputedStyle(corner).color === getComputedStyle(turned).color,
          color: getComputedStyle(corner).color, art: n.querySelectorAll('svg path').length === ({ A: 1, J: 1, Q: 1, K: 1 }[corner.textContent] || Number(corner.textContent) || 1),
          format: (() => { const f = words.find((d, i) => i > 0 && d !== ladder); const c = f && getComputedStyle(f); return f && { font: c.fontFamily, color: c.color, align: c.textAlign }; })(),
          ladder: ladder ? { text: ladder.textContent, oneLine: ladder.getBoundingClientRect().height < 25 && ink(ladder).length === 1, size: getComputedStyle(ladder).fontSize } : null,
        };
      }));
      const ranks = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
      const wanted = [...['spade', 'heart', 'club', 'diamond'].flatMap((s) => ranks.map((r) => `${r}-${s}`)), 'joker-black', 'joker-red'];
      await shot(page, `deck-browse-${size}`);
      await page.getByTestId('browse-card-joker-red').scrollIntoViewIfNeeded();
      await page.waitForTimeout(300);
      await shot(page, `deck-browse-end-${size}`);
      await page.getByTestId('browse-card-3-diamond').scrollIntoViewIfNeeded();
      await shot(page, `deck-browse-diamonds-${size}`);
      await page.getByTestId('browse-card-J-club').scrollIntoViewIfNeeded();
      await page.waitForTimeout(200);
      await shot(page, `deck-browse-clubs-${size}`);
      await page.getByTestId('browse-card-K-spade').click();
      await page.getByTestId('deck-card-log-results').waitFor();
      return {
        shuffle, order: cards.map((c) => c.id).join() === wanted.join(), fits: cards.every((c) => c.fits),
        faceUp: cards.every((c) => c.lines.length >= 4 && c.art && c.corners),
        cardShape: cards.every((c) => Math.abs(c.shape - 1.4) < 0.02),
        boldFormat: cards.every((c) => !c.format || (c.format.font.includes('700') && c.format.color === 'rgb(54, 67, 62)' && c.format.align === 'center')) && cards.filter((c) => c.format).length > 40,
        threeAcross: cards.filter((c) => c.row === cards[0].row).length === 3,
        red: cards.every((c) => (c.color === 'rgb(200, 16, 46)') === /heart|diamond|red/.test(c.id)),
        jokers: cards.slice(-2).every((c) => c.lines[0].replace(/\n/g, '') === 'JOKER'),
        ladders: cards.filter((c) => c.ladder).length === 12 && cards.every((c) => !c.ladder || c.ladder.oneLine) && cards.find((c) => c.id === 'J-club').ladder.text === '10-8-6-4-2-2-4-6-8-10',
        nothingCovered: cards.every((c) => !c.overlaps.length && !c.cut),
        completed: cards.filter((c) => c.lines.includes('\u2713 DONE')).map((c) => c.id).join() === '2-spade',
        _: { first: cards[0], ladders: cards.filter((c) => c.ladder).map((c) => [c.id, c.ladder]), misfits: cards.filter((c) => !c.fits).map((c) => c.id), overlaps: cards.filter((c) => c.overlaps.length).map((c) => [c.id, c.overlaps]), cut: cards.filter((c) => c.cut).map((c) => c.lines) },
      };
    });

    check(`deck-shuffle-${size}`, 'the card Shuffle deals opens, and once it is closed the pile shows the black card back again', async (open) => {
      const db = Object.assign(createBackend(), ONLINE);
      const page = await open(db, MEMBER, viewport, startClock(TEST_MONDAY));
      await page.getByRole('tab', { name: /THE DECK/ }).click();
      const back = page.getByTestId('shuffle-card-back');
      const close = page.getByTestId('deck-card-close');
      const look = async () => {
        await page.waitForTimeout(400);
        const box = await back.boundingBox();
        return { size: `${Math.round(box.width)}x${Math.round(box.height)}`, art: await back.locator('img').getAttribute('src'), text: await back.innerText() };
      };
      const before = await look();
      const after = [];
      for (let i = 0; i < 2; i++) {
        await page.getByTestId('shuffle-deck-button').click();
        await close.waitFor();
        await close.click();
        await close.waitFor({ state: 'detached' });
        after.push(await look());
      }
      await shot(page, `deck-shuffle-${size}`);
      const same = after.every((a) => JSON.stringify(a) === JSON.stringify(before));
      return { same, isTheBack: before.size === '180x257' && /deck-card-back/.test(before.art) && !before.text, nothingLogged: db.logWrites.length === 0, _: { before, after } };
    });

    check(`deck-collected-${size}`, 'completing a card for the first time shows CARD COLLECTED once, from MARK COMPLETE and from LOG RESULTS, never again on another device, with a story sized image to share', async (open) => {
      const done = ['A', '2', '3', '4', '6', '7', '8', '9', '10', 'J', 'Q', 'K'].map((r) => `${r}-spade`).concat('A-heart', '2-heart', '3-heart', '4-heart');
      const db = Object.assign(createBackend(), ONLINE, { badge_celebrations: [...ALL_BADGES], deck_completions: done.map((c, i) => deckRow(c, c, weekday(-1 - i))) });
      const start = async (p) => {
        await startClock(TEST_MONDAY)(p);
        await p.addInitScript(() => {
          navigator.canShare = () => true;
          navigator.share = async ({ files }) => {
            const url = await new Promise((resolve) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.readAsDataURL(files[0]); });
            const img = new Image();
            await new Promise((resolve) => { img.onload = resolve; img.src = url; });
            window.shared = { url, name: files[0].name, size: `${img.width}x${img.height}` };
          };
        });
      };
      const page = await open(db, MEMBER, viewport, start);
      const party = page.getByTestId('card-collected');
      const browse = async (p) => {
        await p.getByRole('tab', { name: /THE DECK/ }).click();
        await p.getByText('BROWSE DECK', { exact: true }).click();
        await p.getByTestId('browse-card-joker-red').waitFor();
        await p.waitForTimeout(600);
      };
      const openCard = async (p, id) => { await p.getByTestId(`browse-card-${id}`).click(); await p.getByTestId('deck-card-log-results').waitFor(); };
      const markDone = async (p, id) => { await openCard(p, id); await p.getByTestId('deck-card-complete-toggle').click(); };
      const look = async () => {
        await party.waitFor();
        await page.waitForTimeout(500);
        return page.evaluate(() => {
          const box = (id) => document.querySelector(`[data-testid="${id}"]`).getBoundingClientRect();
          const text = (id) => document.querySelector(`[data-testid="${id}"]`).innerText;
          const [panel, card, count, falling, share] = ['card-collected', 'card-collected-card', 'card-collected-count', 'card-collected-confetti', 'card-collected-share'].map(box);
          return {
            title: text('card-collected-title'), count: text('card-collected-count'), done: text('card-collected-card').includes('DONE'),
            onScreen: panel.top >= 0 && panel.bottom <= innerHeight && panel.left >= 0 && panel.right <= innerWidth,
            clear: falling.top >= count.bottom && card.top >= count.bottom && card.bottom <= share.top, card: Math.round(card.width),
            pieces: document.querySelectorAll('.card-confetti i').length,
          };
        });
      };
      const share = async (name) => {
        await page.evaluate(() => { window.shared = null; });
        await page.getByTestId('card-collected-share').click();
        await page.waitForFunction(() => window.shared);
        const { url, ...rest } = await page.evaluate(() => window.shared);
        if (screenshotDir) require('fs').writeFileSync(path.join(screenshotDir, `uxround25-card-collected-image-${name}-${size}.png`), Buffer.from(url.split(',')[1], 'base64'));
        return rest;
      };
      const gone = () => party.waitFor({ state: 'detached' });

      await browse(page);
      await markDone(page, '5-spade');
      const number = await look();
      await shot(page, `card-collected-${size}`);
      const image = await share('number');
      await page.getByTestId('card-collected-done').click();
      await gone();
      const noShareCard = (await page.getByTestId('completion-share-card').count()) === 0;
      const upsell = page.getByText('NOT YET', { exact: true });
      if (await upsell.count()) await upsell.click();
      await page.waitForTimeout(300);
      await page.getByTestId('deck-card-close').click();

      await markDone(page, 'Q-diamond');
      const queen = await look();
      await shot(page, `card-collected-long-${size}`);
      await share('queen');
      await page.getByTestId('card-collected-close').click();
      await gone();
      await page.getByTestId('deck-card-close').click();

      await openCard(page, 'joker-black');
      await page.getByTestId('deck-card-log-results').click();
      await page.locator('#log-results-notes-input').fill('Got the joker');
      await page.getByTestId('save-results').click();
      const joker = await look();
      await shot(page, `card-collected-joker-${size}`);
      await share('joker');
      await page.mouse.click(4, 4);
      await gone();
      const stillLogging = await page.locator('#log-results-notes-input').isVisible();

      // The 5 of spades is taken off again, and completed once more elsewhere.
      db.deck_completions = db.deck_completions.filter((r) => r.card_id !== '5-spade');
      const other = await open(db, MEMBER, viewport, start);
      await browse(other);
      await markDone(other, '5-spade');
      await other.getByTestId('completion-share-card').waitFor();
      const notTwice = (await other.getByTestId('card-collected').count()) === 0;
      const good = (l, title, count) => l.title === title && l.count === `${count} OF 54 IN YOUR DECK` && l.done && l.onScreen && l.clear && l.pieces > 30;
      return {
        number: good(number, '5 OF SPADES', 17), queen: good(queen, 'QUEEN OF DIAMONDS', 18), joker: good(joker, 'BLACK JOKER', 19),
        image: image.size === '1080x1920', noShareCard, stillLogging, notTwice,
        remembered: ['5-spade', 'Q-diamond', 'joker-black', 'A-spade'].every((c) => db.badge_celebrations.includes(`card:${c}`)),
        _: { number, queen, joker, image, saved: db.badge_celebrations.length },
      };
    });

    check(`deck-video-${size}`, 'every card shows the same video cover, the one the weekly workouts use, at the same size and shape, on suits and Jokers', async (open) => {
      const db = Object.assign(createBackend(), ONLINE);
      const page = await open(db, MEMBER, viewport, startClock(TEST_MONDAY));
      const cover = page.getByTestId('deck-watch-video-breakdown');
      const look = async () => {
        await cover.waitFor();
        await page.waitForTimeout(500);
        return cover.evaluate((n) => {
          const r = n.getBoundingClientRect();
          const s = getComputedStyle(n);
          const play = n.querySelector('[data-testid="watch-video-breakdown-play"]').getBoundingClientRect();
          return [r.width, r.height, r.width / r.height, play.width].map((v) => Math.round(v * 100) / 100).concat(s.backgroundImage, s.borderRadius).join('|');
        });
      };
      await page.getByRole('tab', { name: /THE DECK/ }).click();
      await page.getByText('BROWSE DECK', { exact: true }).click();
      await page.getByTestId('browse-card-joker-red').waitFor();
      const looks = {};
      for (const id of ['A-spade', '10-heart', 'K-club', '3-diamond', 'joker-black']) {
        await page.getByTestId(`browse-card-${id}`).click();
        looks[id] = await look();
        if (id === 'A-spade' || id === 'joker-black') await shot(page, `deck-video-${id}-${size}`);
        await page.getByTestId('deck-card-close').click();
        await page.waitForTimeout(300);
      }
      await page.getByTestId('browse-card-A-spade').click();
      await cover.click();
      await page.waitForTimeout(400);
      const plays = (await page.locator('iframe[src*="youtube"]').count()) === 1;
      return { same: new Set(Object.values(looks)).size === 1, wide: looks['A-spade'].split('|')[2] === '1.78', plays, _: looks };
    });

    check(`dots-${size}`, 'the landing page dot always matches the testimonial on screen, for a swipe and for a tap', async (open) => {
      const page = await open(createBackend(), null, viewport);
      const dots = page.getByTestId('about-testimonial-dots');
      await dots.scrollIntoViewIfNeeded();
      const state = () => page.evaluate(() => {
        const mid = innerWidth / 2;
        const all = [0, 1, 2, 3, 4, 5];
        const on = (id) => document.querySelector(`[data-testid="about-testimonial-${id}"]`);
        const shown = all.filter((i) => { const r = on(i).getBoundingClientRect(); return r.left < mid && r.right > mid; });
        const lit = all.filter((i) => getComputedStyle(on(`dot-${i}`)).backgroundColor === 'rgb(255, 213, 32)');
        return { shown: shown.join(), lit: lit.join() };
      });
      const first = await state();
      const seen = [];
      // A finger drag cannot be scripted in WebKit, so this moves the row the way one does.
      for (const i of [1, 2, 3, 4, 5, 3]) {
        await page.evaluate((n) => { const el = document.querySelector('[data-testid="about-testimonial-0"]'); let p = el.parentElement; while (!/auto|scroll/.test(getComputedStyle(p).overflowX)) p = p.parentElement; p.scrollLeft = n * el.offsetWidth; }, i);
        let s;
        for (let n = 0; n < 10; n++) {
          await page.waitForTimeout(100);
          s = await state();
          if (s.shown === String(i) && s.lit === s.shown) break;
        }
        seen.push(s);
      }
      await shot(page, `dots-swiped-${size}`);
      const swipe = seen.every((s, k) => s.shown === s.lit && s.lit === String([1, 2, 3, 4, 5, 3][k]));
      const taps = [];
      for (const i of [5, 0, 2]) {
        await page.getByTestId(`about-testimonial-dot-${i}`).click();
        await page.waitForTimeout(1200);
        const s = await state();
        taps.push(s.shown === s.lit && s.lit === String(i));
      }
      const button = await page.getByTestId('about-start-free').innerText();
      await page.getByTestId('about-start-free').scrollIntoViewIfNeeded();
      await shot(page, `dots-buttons-${size}`);
      return { startsRight: first.shown === '0' && first.lit === '0', swipe, taps: taps.every(Boolean), button: button === 'START TRAINING ONLINE', _: { seen, taps } };
    });

    check(`again-deck-${size}`, 'a done card says COMPLETED, tapping it deletes nothing, and DO THIS ONE AGAIN adds a second attempt', async (open) => {
      const db = createBackend();
      db.deck_completions = [deckRow('first', 'A-spade', weekday(-2))];
      const before = JSON.stringify(db.deck_completions[0]);
      const page = await open(db, MEMBER, viewport, startClock(TEST_MONDAY));
      const menuBefore = await menuNumber(page);
      await openDeckLog(page);
      await page.getByTestId('close-log-results').click();
      await page.waitForTimeout(400);
      const status = page.getByTestId('deck-card-complete-toggle');
      await status.scrollIntoViewIfNeeded();
      const says = (await status.innerText()).trim();
      for (let i = 0; i < 3; i++) await status.click({ force: true });
      await page.waitForTimeout(400);
      const nothingWritten = db.logWrites.length === 0 && (await status.innerText()).trim().endsWith('COMPLETED');
      const [top, under] = [await status.boundingBox(), await page.getByTestId('do-this-one-again').boundingBox()];
      await shot(page, `again-deck-card-${size}`);
      await page.getByTestId('do-this-one-again').click();
      await page.locator('#log-results-notes-input').waitFor();
      await page.waitForTimeout(500);
      const last = await page.getByTestId('log-results-last-time').innerText();
      await shot(page, `again-deck-last-time-${size}`);
      await page.locator('#log-results-notes-input').fill('Went up to the 24');
      await page.getByTestId('save-results').click();
      await page.waitForTimeout(700);
      await page.getByTestId('close-log-results').click();
      await page.getByTestId('deck-card-close').last().click();
      await page.waitForTimeout(400);
      const menuAfter = await menuNumber(page);
      await openMyWorkouts(page, 'deck');
      const attempts = await page.locator('[data-testid^="my-workout-attempt-"]').allInnerTexts();
      await shot(page, `again-deck-history-${size}`);
      await page.locator('[data-testid^="my-workout-attempt-"]').first().click();
      await page.waitForTimeout(500);
      const panelWeek = await page.getByTestId('detail-panel-week').innerText();
      return {
        says: says.endsWith('COMPLETED'),
        nothingWritten,
        directlyUnder: under.y > top.y + top.height && under.y - top.y - top.height < 24 && under.width < top.width,
        lastTime: last.includes('MON, DEC 14, 2026') && last.includes('WEEK OF DEC 14') && last.includes('No notes'),
        firstUntouched: JSON.stringify(db.deck_completions[0]) === before,
        twoRows: db.deck_completions.length === 2 && db.deck_completions[1].notes === 'Went up to the 24',
        onlyAdded: db.logWrites.every((w) => w.method === 'POST'),
        cardCountsOnce: menuBefore === 1 && menuAfter === 1,
        twoAttempts: attempts.length === 2 && attempts[0].includes('WEEK OF DEC 28') && attempts[1].includes('WEEK OF DEC 14'),
        panelWeek: panelWeek === 'WEEK OF DEC 28',
        _: { last, attempts, menuBefore, menuAfter },
      };
    });

    check(`search-words-${size}`, 'everything matches from the start of any word, never the middle of one, each group in order', async (open) => {
      const db = createBackend();
      db.extraMembers = [['x1', 'AJ Holland'], ['x2', 'Charlie Dunn'], ['x3', 'Bo Oakley']];
      db.deck_completions = ['A-spade', '3-club', '4-spade', '5-spade', 'Q-heart', '2-club', 'J-heart', '6-diamond', '3-heart', '9-heart'].map((c, i) => deckRow(c, c, weekday(-1 - i)));
      db.posts = [['Odd Man Out · DEC 3, 2026', ''], ['Cold plunge club', ''], ['', 'Held on for ten rounds'], ['Morning crew', 'Check this out'], ['Big chimney climb', ''], ['', '“One more round” she said']].map(([title, body], i) => ({
        id: `s${i}`, author_id: OTHER, kind: 'text', category: 'general', title, body, workout_title: null, workout_notes: null,
        workout_results_line: null, is_pb: false, pinned: false, is_weekly_release: false, media_type: null, media_url: null, created_at: ago(i + 1), edited_at: null,
        community_comments: [], community_reactions: [], profiles: { display_name: NAMES[OTHER], avatar_url: null },
      }));
      const page = await open(db, MEMBER, viewport);
      await page.getByTestId('open-search').click();
      const box = page.locator('#app-search-input');
      const find = async (q) => {
        await box.fill(q);
        await page.waitForTimeout(400);
        const text = await page.locator('[data-testid^="search-result-"]').allInnerTexts();
        return text.map((t) => t.split('\n')[0].replace(/^([AJQK]|\d+|JOKER) · /, ''));
      };
      const found = {};
      for (const q of ['o', 'c', 'h', 'a', 'man', 'holl', 'aj h', 'olland']) {
        found[q] = await find(q);
        if (q.length === 1) await shot(page, `search-${q}-${size}`);
      }
      const ids = async (kind) => page.locator(`[data-testid^="search-result-${kind}-"]`).allInnerTexts();
      await find('c');
      const [deck, posts, people] = [await ids('deck'), await ids('post'), await ids('member')];
      const inOrder = (list) => list.join() === [...list].sort((x, y) => x.localeCompare(y, 'en', { numeric: true })).join();
      const starts = (list, q) => list.length > 0 && list.every((t) => t.toLowerCase().split(/[^a-z0-9']+/).some((w) => w.startsWith(q)));
      return {
        oFindsOddManOut: found.o.includes('Odd Man Out') && found.o.includes('“One more round” she said') && found.o.includes('Bo Oakley'),
        laterWord: found.man.includes('Odd Man Out') && found.c.includes('Big chimney climb'), notInside: found.olland.length === 0,
        noPlaceholder: !found.c.includes('IRON GRIP'),
        holland: ['a', 'h', 'holl', 'aj h'].every((q) => found[q].includes('AJ Holland')),
        postFirstWords: found.h.includes('Held on for ten rounds') && found.o.includes('Check this out') && found.c.includes('Morning crew'),
        onlyBeginnings: starts(found.c, 'c') && starts(found.h, 'h'),
        order: inOrder(deck.map((t) => t.split('\n')[0].split(' · ').pop())) && inOrder(posts) && inOrder(people) && deck.length >= 4,
        _: found,
      };
    });

    // This week, one before it, and one that is not out yet.
    const searchBackend = () => {
      const named = (n, wods, over) => {
        const w = scheduledWeek(n);
        w.scheduled_wods.forEach((row) => { row.name = wods[row.day_of_week] ?? row.name; });
        return Object.assign(w, over);
      };
      return Object.assign(createBackend(), {
        extraMembers: [['x1', 'AJ Holland']],
        deck_completions: ['A-spade', '3-club', '3-heart', '6-diamond', '5-heart'].map((c, i) => deckRow(c, c, weekday(-1 - i))),
        scheduled_weeks: [
          named(0, { mon: 'The Long Way Home', fri: 'BOATHOUSE 100' }),
          named(-1, { tue: 'THE GRINDER', thu: 'THE REAL GAUNTLET' }),
          named(1, { mon: 'THE GRINDER RETURNS', tue: 'BOATHOUSE 200' }, { release_at: weekday(1, -1).toISOString(), released_at: null }),
        ],
      });
    };
    for (const access of ['crew', 'locked']) check(`search-schedule-${access}-${size}`, 'workouts and COWs in search are the released ones with their dates, and each opens its own day, or its join card without access', async (open) => {
      const page = await open(Object.assign(searchBackend(), access === 'locked' ? LOCKED : ONLINE), MEMBER, viewport, startClock(TEST_MONDAY));
      const box = page.locator('#app-search-input');
      const find = async (q) => {
        if (!(await box.count())) await page.getByTestId('open-search').click();
        await box.fill(q);
        await page.waitForTimeout(400);
        await shot(page, `search-${access}-${q.replace(/ /g, '-')}-${size}`);
        return (await page.locator('[data-testid^="search-result-"]').allInnerTexts()).map((t) => t.split('\n')[0]);
      };
      const the = await find('the');
      const all = { the, grinder: await find('grinder'), aunt: await find('aunt'), boathouse: await find('boathouse'), bell: await find('bell'), holland: await find('holland') };
      const member = await page.locator('[data-testid^="search-result-member-"]').count();
      const goes = {};
      const tap = async (q, id, look) => {
        await find(q);
        await page.getByTestId(`search-result-${id}`).tap();
        await page.waitForTimeout(700);
        await shot(page, `search-${access}-open-${id}-${size}`);
        goes[id] = look ? await look() : (await page.locator('body').innerText());
      };
      await tap('grinder', 'wod-tue-1');
      await tap('boathouse', 'wod-fri0');
      await tap('closing', 'cow-c-1');
      const cowTab = async () => `${await page.getByRole('tab', { name: /DOC'S COWS/ }).getAttribute('aria-selected')} ${await page.locator('body').innerText()}`;
      await tap('opening', 'cow-c0', cowTab);
      const crew = access === 'crew';
      const shows = (id, open, locked) => { const t = goes[id].toUpperCase(); return crew ? t.includes(open) : t.includes('JOIN THE CREW') && t.includes(locked) && !t.includes('GOBLET SQUATS') && !t.includes('COUNT EVERY ROUND'); };
      return {
        the: the.filter((t) => / · (MON|TUE|WED|THU|FRI) /.test(t)).join() === 'The Long Way Home · MON DEC 28,THE GRINDER · TUE DEC 22,THE REAL GAUNTLET · THU DEC 24'.split(',').sort((a, b) => a.localeCompare(b, 'en')).join(),
        grinder: all.grinder.join() === 'THE GRINDER · TUE DEC 22', aunt: all.aunt.length === 0, boathouse: all.boathouse.join() === 'BOATHOUSE 100 · FRI JAN 1',
        cows: all.bell.filter((t) => / · WED /.test(t)).join() === 'Closing Bell 1 · WED DEC 23,Opening Bell · WED DEC 30', member: member === 1 && all.holland.includes('AJ Holland'),
        past: shows('wod-tue-1', 'TUESDAY, DECEMBER 22', 'TUESDAY · THE GRINDER'), now: shows('wod-fri0', 'FRIDAY, JANUARY 1', 'FRIDAY · BOATHOUSE 100'),
        pastCow: shows('cow-c-1', 'CLOSING BELL 1', "WEDNESDAY · DOC'S COW"), cow: goes['cow-c0'].startsWith('true') && shows('cow-c0', 'OPENING BELL', "WEDNESDAY · DOC'S COW"),
        _: all,
      };
    });

    check(`search-suits-${size}`, 'Deck cards in search draw their suit, with no typed suit or emoji', async (open) => {
      const page = await open(searchBackend(), MEMBER, viewport, startClock(TEST_MONDAY));
      await page.getByTestId('open-search').click();
      const rows = [];
      for (const q of ['jen', 'the', 'odd', 'one', 'green']) {
        await page.locator('#app-search-input').fill(q);
        await page.waitForTimeout(400);
        rows.push(...(await page.locator('[data-testid^="search-result-deck-"]').evaluateAll((n) => n.map((x) => ({ text: x.innerText, drawn: [...x.querySelectorAll('div,span')].filter((d) => (d.style.backgroundImage || getComputedStyle(d).backgroundImage).includes('svg')).map((d) => Math.round(d.getBoundingClientRect().width)).join() })))));
        await shot(page, `search-suits-${q}-${size}`);
      }
      return { found: rows.length >= 5, drawn: rows.every((x) => x.drawn === '14'), noEmoji: rows.every((x) => !/[♠♥♦♣]|\p{Extended_Pictographic}/u.test(x.text)), _: rows };
    });

    check(`attempts-old-local-import-${size}`, 'logs still on the phone from before accounts are added as rows, never over one already saved, and never twice', async (open) => {
      const db = createBackend();
      const when = Date.now() - 40 * 86400000;
      const saved = { id: 'server-tue', user_id: MEMBER, day_key: 'tue', workout_title: 'Kept', date_label: 'X', workout_timestamp: when, rounds: '', time_taken: '', notes: 'On the server', media_url: null, media_type: null, is_pb: false, edited_at: null, completed_at: new Date(when).toISOString() };
      db.wod_completions = [{ ...saved }];
      const done = (n) => ({ dayKey: n, workoutTitle: `Old ${n}`, dateLabel: 'X', timestamp: when, completedAt: when });
      const page = await open(db, MEMBER, viewport, (p) => p.addInitScript(([mon, tue, at]) => {
        localStorage.setItem('docsfitness.workoutCompleted.v1', JSON.stringify({ mon, tue }));
        localStorage.setItem('docsfitness.deckProgress.v1', JSON.stringify({ 'A-spade': true, '2-spade': true }));
        localStorage.setItem('docsfitness.deckProgressCompletedAt.v1', JSON.stringify({ 'A-spade': at }));
        localStorage.removeItem('docsfitness.localImportDone.v1');
      }, [done('mon'), done('tue'), when]));
      await page.goto(`${base}/`, { waitUntil: 'networkidle' });
      await page.waitForTimeout(1000);
      return {
        savedKept: JSON.stringify(db.wod_completions[0]) === JSON.stringify(saved),
        onlyMissingAdded: db.wod_completions.map((r) => r.day_key).join() === 'tue,mon',
        cardsOnce: db.deck_completions.map((r) => r.card_id).sort().join() === '2-spade,A-spade',
        _: db,
      };
    });

    check(`post-media-small-${size}`, 'a photo, GIF and video show on the opened post at the same size as on the feed card, and a tap still opens the full size viewer', async (open) => {
      const db = createBackend();
      const made = { photo: ['image', `https://${PROJECT_REF}.supabase.co/storage/v1/object/public/community-media/a.jpg`], gif: ['gif', GIF_URL], video: ['video', `https://${PROJECT_REF}.supabase.co/storage/v1/object/public/community-media/a.mp4`] };
      // The WebKit build used for these checks crashes on any video element.
      if (IPHONE) delete made.video;
      db.posts = Object.entries(made).map(([id, [media_type, media_url]], i) => ({
        id, author_id: OTHER, kind: i ? 'text' : 'wod', category: 'general', title: `A ${id} post`, body: 'Look at this', workout_title: 'THE GAUNTLET', workout_notes: 'Strong finish',
        workout_results_line: null, is_pb: false, pinned: false, is_weekly_release: false, media_type, media_url, created_at: ago(i + 1), edited_at: null,
        community_comments: [], community_reactions: [], profiles: { display_name: NAMES[OTHER], avatar_url: null },
      }));
      const page = await open(db, MEMBER, viewport);
      const out = {};
      const seen = {};
      for (const id of Object.keys(made)) {
        const thumb = page.getByTestId(`post-media-${id}`).first();
        await thumb.scrollIntoViewIfNeeded();
        await page.waitForTimeout(700);
        const card = await thumb.boundingBox();
        await page.getByTestId(`post-card-${id}`).click({ position: { x: 100, y: 60 } });
        const box = page.getByTestId('post-detail-media').locator('[data-testid^="post-detail-media-"]').first();
        await box.waitFor();
        const first = await box.boundingBox();
        await page.waitForTimeout(700);
        const opened = await box.boundingBox();
        if (id !== 'video') await shot(page, `post-media-${id}-${size}`);
        await page.getByTestId('post-detail-media').click();
        await page.waitForTimeout(500);
        const viewer = await page.getByTestId('media-viewer-close').isVisible();
        await page.getByTestId('media-viewer-close').click();
        await page.waitForTimeout(300);
        await page.getByTestId('close-post-detail').click();
        await page.waitForTimeout(400);
        out[`${id}SameSize`] = Math.abs(card.width - opened.width) <= 1 && Math.abs(card.height - opened.height) <= 1;
        out[`${id}WidthSteady`] = Math.abs(first.width - opened.width) <= 1;
        out[`${id}TapOpensViewer`] = viewer;
        seen[id] = { card, opened };
      }
      return { ...out, _: seen };
    });

    check(`mention-caret-${size}`, 'after picking a name the caret sits right after it, even with text following, and the next letter lands there in every box', async (open) => {
      const db = createBackend();
      const page = await open(db, MEMBER, viewport);
      const seen = {};
      await page.getByTestId('composer-bar').click();
      await page.locator('#compose-post-title-input').fill('Monday');
      seen.post = await pickMidText(page, 'compose-post-body-input');
      await page.getByTestId('compose-submit').click();
      await page.getByTestId('compose-submit').waitFor({ state: 'hidden' });
      await page.getByTestId('post-card-post0').click();
      seen.comment = await pickMidText(page, 'post-detail-comment-input-field');
      await page.getByTestId('close-post-detail').click();
      await page.waitForTimeout(300);
      await openWorkoutLog(page);
      seen.logNotes = await pickMidText(page, 'log-results-notes-input');
      await page.getByTestId('close-log-results').click();
      await page.getByRole('tab', { name: /COMMUNITY/ }).click();
      await page.waitForTimeout(300);
      await openScreen(page, 'chat');
      seen.chat = await pickMidText(page, 'group-chat-input-field');
      return {
        ...Object.fromEntries(Object.entries(seen).map(([k, v]) => [k, v.caretAfterName && v.typedThere])),
        sentTextRight: db.inserts[0]?.body === 'Hey @Jordan Smith greatand thanks' && db.inserts[0]?.mentioned_user_ids?.join() === JORDAN_SMITH,
        _: seen,
      };
    });

    check(`logs-cow-entry-unchanged-${size}`, 'the COW score entry still asks for its numbers and none of the new LOG RESULTS pieces show there', async (open) => {
      const week = scheduledWeek();
      week.scheduled_cows.scoring_type = 'time';
      const page = await open(Object.assign(createBackend(), { scheduled_weeks: [week] }), MEMBER, viewport, startClock('2026-12-30T09:00:00'));
      await page.getByRole('tab', { name: /DOC'?S COWS/ }).click();
      await page.getByTestId('cow-post-score-button').click();
      await page.waitForTimeout(400);
      await page.getByTestId('cow-submit-score').scrollIntoViewIfNeeded();
      const text = await bodyText(page);
      await shot(page, `logs-cow-entry-${size}`);
      return {
        asksForNumbers: /TIME/.test(text) && /KETTLEBELL/.test(text),
        noNewPieces: (await page.getByTestId('media-add-gif').count()) === 0 && (await page.locator('#log-results-notes-input').count()) === 0,
      };
    });

    check(`item6-log-results-notes-${size}`, 'a member picked in the LOG RESULTS notes is recorded when the result is posted', async (open) => {
      const db = createBackend();
      const page = await open(db, MEMBER, viewport);
      await openWorkoutLog(page);
      const notes = await pickJordanSmith(page, 'log-results-notes-input', () => shot(page, `mention-log-results-${size}`));
      // Tapped with the keyboard still up, on purpose: this tap used to be lost.
      await page.getByTestId('post-to-community').click();
      // The dialog settles within 50ms of the keyboard closing; no thumb is faster.
      await page.waitForTimeout(300);
      await page.getByTestId('alert-backdrop').getByText('POST IT', { exact: true }).click();
      await page.waitForTimeout(700);
      return {
        picker: Object.values(notes).every(Boolean),
        recordsExactId: (db.inserts[0]?.mentioned_user_ids || []).join() === JORDAN_SMITH,
        _: { notes, insert: db.inserts[0] },
      };
    });

    check(`item6-mention-picker-two-accounts-${size}`, 'picking a member in a post, a comment, a reply and the group chat notifies exactly that member, never the other one with the same first name', async (open) => {
      const db = createBackend();
      db.group_chat_messages = [chatMessage('g1', OTHER, 'Morning crew', 9)];
      const page = await open(db, MEMBER, viewport);

      await page.getByTestId('composer-bar').click();
      await page.locator('#compose-post-title-input').fill('Monday');
      const post = await pickJordanSmith(page, 'compose-post-body-input', () => shot(page, `mention-post-${size}`));
      await page.getByTestId('compose-submit').click();
      await page.getByTestId('compose-submit').waitFor({ state: 'hidden' });
      await setKeyboard(page, 0);

      await page.getByTestId('post-card-post0').click();
      const comment = await pickJordanSmith(page, 'post-detail-comment-input-field', () => shot(page, `mention-comment-${size}`));
      await page.getByTestId('post-detail-send-comment').click();
      await page.locator('[data-testid^="comment-reply-"]').first().click();
      const reply = await pickJordanSmith(page, 'post-detail-comment-input-field', () => shot(page, `mention-reply-${size}`));
      await page.getByTestId('post-detail-send-comment').click();
      await page.waitForTimeout(500);
      await setKeyboard(page, 0);
      await page.waitForTimeout(400);
      await shot(page, `mention-posted-${size}`);
      const styles = await page.locator('[data-testid="mention"]').evaluateAll((els) => els.map((el) => {
        const s = getComputedStyle(el);
        return [el.textContent, s.color, s.fontFamily].join('|');
      }));
      await page.getByTestId('close-post-detail').click();

      await openScreen(page, 'chat');
      const chat = await pickJordanSmith(page, 'group-chat-input-field', () => shot(page, `mention-chat-${size}`));
      await page.getByTestId('group-chat-send').click();
      await page.waitForTimeout(400);
      await shot(page, `mention-chat-sent-${size}`);
      const picked = db.inserts.map((i) => (i.mentioned_user_ids || []).join());
      const replyParent = db.inserts[2].parent_comment_id;

      // By hand, without the list: nothing is recorded, so the server's own
      // name matching still decides, exactly as before.
      await page.locator('#group-chat-input-field').click();
      await page.keyboard.type('@test @other thanks');
      const selfListed = (await optionNames(page)).includes('Test Member');
      await page.getByTestId('group-chat-send').click();
      await page.waitForTimeout(400);

      const smith = await open(db, JORDAN_SMITH, viewport);
      await smith.getByTestId('open-notifications').click();
      await smith.waitForTimeout(600);
      const smithRows = await smith.locator('[data-testid^="notification-row-"]').allInnerTexts();
      await shot(smith, `mention-notification-${size}`);
      const stone = await open(db, JORDAN_STONE, viewport);
      await stone.getByTestId('open-notifications').click();
      await stone.waitForTimeout(600);

      const surfaces = { post, comment, reply, chat };
      return {
        everySurface: Object.values(surfaces).every((x) => Object.values(x).every(Boolean)),
        recordsExactId: picked.length === 4 && picked.every((x) => x === JORDAN_SMITH),
        replyIsAReply: !!replyParent && db.posts.some((p) => p.community_comments[0]?.id === replyParent),
        boldGreen: styles.length >= 3 && styles.every((x) => x.startsWith('@Jordan Smith|rgb(7, 102, 82)|') && x.includes('PublicSans_700Bold')),
        pickedMemberNotified: smithRows.length === 4 && smithRows.every((t) => t.includes('You Were Mentioned')),
        otherJordanNotNotified: await stone.getByTestId('notifications-empty-state').isVisible(),
        byHandUnchanged: !('mentioned_user_ids' in db.inserts[4]) && db.notifications.filter((n) => n.user_id === OTHER).length === 1,
        neverSelf: !selfListed && !db.notifications.some((n) => n.user_id === MEMBER),
        _: { surfaces, picked, styles, smithRows },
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
          sentMessageInView: await landed(page, `[data-testid^="${prefix}live-"]`, screen === 'chat' ? '#group-chat-composer-keyboard-rise' : '#doc-thread-composer-keyboard-rise', `${screen}-sent-${size}`),
          _: { newest, oldest },
        };
      });
    }
  }

  // Doc's spreadsheet: one block a week. The first week has only a Friday.
  const LADDER = 'Goblet Squats 20-16-12-8-4';
  const sheetFile = () => {
    const XLSX = require('xlsx');
    const rows = [
      ['WEEK OF MONDAY DECEMBER 28 · LAUNCH WEEK'],
      ['', 'MONDAY 12/28', 'TUESDAY 12/29', 'WEDNESDAY 12/30 · COW DAY', 'THURSDAY 12/31', 'FRIDAY 1/1'],
      ['WORKOUT NAME / CHALLENGE NAME', '', '', '', '', 'New Year Ladder'],
      ['FORMAT / SCORING TYPE', '', '', '', '', 'For Time'],
      ['FORMAT DESCRIPTION / PRESCRIBED BELLS', '', '', '', '', 'Rest when you need it'],
      ['MOVEMENTS / THE WORK', '', '', '', '', `${LADDER}\nSwings 4-8-12-16-20\nRun 400m`],
      ['THE CATCH (COW only)'],
      ['FINISH NOTE (COW only)'],
      ['VIDEO URL', '', '', '', '', 'https://youtu.be/uYRgU5aM4MU'],
      ['NOTES (optional)'],
      [],
      ['WEEK OF MONDAY JANUARY 4'],
      ['', 'MONDAY 1/4', 'TUESDAY 1/5', 'WEDNESDAY 1/6 · COW DAY', 'THURSDAY 1/7', 'FRIDAY 1/8'],
      ['WORKOUT NAME / CHALLENGE NAME', 'Iron Monday', 'Swing City', 'The Long Haul', 'Press Day', 'Friday Grind'],
      ['FORMAT / SCORING TYPE', '30 Minute AMQRAP', 'EMOM', 'FOR TIME', '5 Rounds', 'For Time'],
      ['FORMAT DESCRIPTION / PRESCRIBED BELLS', 'As Many Quality Rounds As Possible', '', 'Dudes: 24kg Rx / 20kg Scaled. Girls: 16kg Rx / 12kg Scaled', '', ''],
      ['MOVEMENTS / THE WORK', `${LADDER}\n5 Heavy Deads\n15 Swings`, '10 Swings\n5 Burpees', '100 Swings\n\nEvery 2 minutes: 5 Burpees', '8 Presses', '20 Lunges\n10 Rows'],
      ['THE CATCH (COW only)', '', '', 'Drop the bell and you owe 10 Burpees.', '', ''],
      ['FINISH NOTE (COW only)', '', '', 'Your time stops on the last swing.', '', ''],
      ['VIDEO URL', '', '', 'https://youtu.be/uYRgU5aM4MU', '', ''],
      ['NOTES (optional)', 'Go up in weight as you move.', '', '', '', ''],
      ['WARM UP', 'Jump rope', '', '', '', ''],
    ];
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), 'January');
    return { name: 'January Programming.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) };
  };
  const openLibrary = async (page) => {
    await page.getByTestId('open-sidebar').click();
    await page.getByTestId('sidebar-content-library').click();
    await page.getByTestId('content-archive').waitFor();
    await page.waitForTimeout(500);
  };
  for (const [size, viewport] of [...SIZES, ['1440x900', { width: 1440, height: 900 }]]) {
    check(`results-${size}`, 'the About page shows REAL RESULTS between the testimonials and the FAQ, whole images, stacked on a phone and side by side on desktop, with no sideways scroll', async (open) => {
      const page = await open(createBackend(), null, viewport);
      const section = page.getByTestId('about-results');
      await section.evaluate((n) => n.scrollIntoView({ block: 'start' }));
      await page.waitForTimeout(500);
      const top = (locator) => locator.evaluate((n) => n.getBoundingClientRect().top + window.scrollY);
      const heading = page.getByText('REAL RESULTS', { exact: true });
      const order = [await top(page.getByText('FROM THE CREW', { exact: true })), await top(heading), await top(section), await top(page.getByText('FREQUENTLY ASKED QUESTIONS', { exact: true }))];
      const images = [];
      for (const key of ['jill', 'jimbo']) images.push(await page.getByTestId(`about-results-${key}`).evaluate((n) => {
        const r = n.getBoundingClientRect();
        const img = n.querySelector('img');
        return { x: r.x, y: r.y, w: r.width, h: r.height, real: img.naturalWidth / img.naturalHeight, label: n.getAttribute('aria-label') || img.alt, tappable: !!n.closest('[role="button"],a,button,[tabindex="0"]') };
      }));
      const wrap = await section.evaluate((n) => n.getBoundingClientRect().width);
      const [a, b] = images;
      await heading.evaluate((n) => window.scrollTo(0, n.getBoundingClientRect().top + window.scrollY - 60));
      await page.waitForTimeout(300);
      await shot(page, `results-top-${size}`);
      if (viewport.width < 1000) {
        await page.getByTestId('about-results-jimbo').evaluate((n) => n.scrollIntoView({ block: 'end' }));
        await page.evaluate(() => window.scrollBy(0, 90));
        await page.waitForTimeout(300);
        await shot(page, `results-end-${size}`);
      }
      return {
        inOrder: order.every((v, i) => !i || v > order[i - 1]),
        wholeImage: images.every((i) => Math.abs(i.w / i.h - i.real) < 0.01),
        placed: viewport.width > 1000 ? a.y === b.y && b.x > a.x + a.w : a.x === b.x && b.y > a.y + a.h && Math.abs(a.w - wrap) < 1,
        labels: images.every((i) => i.label === "Before and after with a quote from a Doc's Fitness member"),
        notTappable: images.every((i) => !i.tappable),
        noSideways: await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) <= window.innerWidth),
        _: { order, images, wrap },
      };
    });

    check(`import-weeks-${size}`, 'Doc\'s spreadsheet is previewed, saved to the schedule, and reaches a member', async (open) => {
      const db = Object.assign(createBackend(), { posts: [makePost('p1', 0)], scheduled_weeks: [scheduledWeek(-1), scheduledWeek(1)] });
      const page = await open(db, DOC, viewport, startClock(TEST_MONDAY));
      await openLibrary(page);
      await page.getByTestId('content-tab-weekly-releases').click();
      const button = (await page.getByTestId('scheduled-weeks-open-import').innerText()).trim();
      const pick = async () => {
        const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByTestId('scheduled-import-choose-file').click()]);
        await chooser.setFiles(sheetFile());
        await page.getByTestId('scheduled-import-summary').waitFor();
        await page.waitForTimeout(300);
      };
      await page.getByTestId('scheduled-weeks-open-import').click();
      await pick();
      const cards = page.locator('[data-testid^="scheduled-import-week-"]');
      const [friday, full] = await cards.allInnerTexts();
      await shot(page, `import-preview-${size}`);
      await page.getByTestId('scheduled-import-confirm').scrollIntoViewIfNeeded();
      await page.waitForTimeout(200);
      await shot(page, `import-preview-end-${size}`);
      // CANCEL saves nothing.
      const before = JSON.stringify(db.scheduled_weeks);
      await page.getByTestId('scheduled-import-cancel').click();
      await page.getByTestId('scheduled-weeks-open-import').waitFor();
      const cancelled = JSON.stringify(db.scheduled_weeks) === before;
      await page.getByTestId('scheduled-weeks-open-import').click();
      await pick();
      await page.getByTestId('scheduled-import-confirm').click();
      await page.getByTestId('scheduled-week-new-2026-12-28').waitFor();
      const weekOrder = await page.locator('[data-testid^="scheduled-week-toggle-"]').evaluateAll((all) => all.map((n) => n.dataset.testid.replace('scheduled-week-toggle-', '')));
      await page.getByTestId('scheduled-week-toggle-w1').click();
      await page.getByTestId('scheduled-week-toggle-new-2026-12-28').click();
      await page.waitForTimeout(400);
      const schedule = [await page.getByTestId('scheduled-week-new-2026-12-28').innerText(), await page.getByTestId('scheduled-week-w1').innerText()];
      await page.getByTestId('scheduled-week-new-2026-12-28').evaluate((n) => n.scrollIntoView({ block: 'start' }));
      await shot(page, `import-schedule-${size}`);
      const [w0, w1] = [db.scheduled_weeks.find((w) => w.week_start_date === '2026-12-28'), db.scheduled_weeks.find((w) => w.id === 'w1')];

      // A member on the first week, then on the second.
      const member = async (day, name) => {
        const at = await open(Object.assign(db, { ...ONLINE }), MEMBER, viewport, startClock(day));
        await at.getByRole('tab', { name: 'YOUR WORKOUTS' }).click();
        await at.getByTestId('this-week-card').waitFor();
        await at.waitForTimeout(400);
        await shot(at, `import-member-${name}-${size}`);
        return at;
      };
      const one = await member('2026-12-28T09:00:00', 'friday-only');
      const oneCard = await one.getByTestId('this-week-card').innerText();
      const oneRests = await one.locator('[data-testid^="date-strip-cell-"]').evaluateAll((all) => all.filter((n) => /REST/.test(n.textContent)).length);
      const two = await member('2027-01-04T09:00:00', 'full');
      const twoCard = await two.getByTestId('this-week-card').innerText();
      await two.getByTestId('this-week-row-mon').click();
      await two.getByTestId('week-day-detail-wod-title').waitFor();
      const workout = await two.getByTestId('move-line-0').innerText();
      await shot(two, `import-member-open-${size}`);
      return {
        button: button.endsWith('IMPORT WEEKS'),
        fridayPreview: /MONDAY, DECEMBER 28, 2026/.test(friday) && friday.includes('New Year Ladder') && friday.includes(LADDER) && friday.includes('and 1 more') && !friday.includes('TUESDAY') && !friday.includes('WILL REPLACE'),
        fullPreview: full.includes('WILL REPLACE') && ['Iron Monday', 'Swing City', 'The Long Haul', 'Press Day', 'Friday Grind', 'FOR TIME', '30 Minute AMQRAP'].every((t) => full.includes(t)),
        unreadableShown: full.includes('Row 22 (WARM UP) could not be read and was left out.'),
        cancelled,
        fridaySaved: w0.scheduled_wods.length === 1 && w0.scheduled_wods[0].day_of_week === 'fri' && w0.scheduled_cows === null && w0.scheduled_wods[0].movements.join('|') === `${LADDER}|Swings 4-8-12-16-20|Run 400m`,
        replaced: w1.scheduled_wods.map((w) => w.name).join() === 'Iron Monday,Swing City,Press Day,Friday Grind' && db.scheduled_weeks.length === 3,
        cowSaved: w1.scheduled_cows.name === 'The Long Haul' && w1.scheduled_cows.scoring_type === 'time' && w1.scheduled_cows.the_work === '100 Swings\n\nEvery 2 minutes: 5 Burpees' && /^Dudes/.test(w1.scheduled_cows.kettlebells) && /^Drop/.test(w1.scheduled_cows.the_catch) && /^Your time/.test(w1.scheduled_cows.finish_note),
        onSchedule: schedule[0].includes('New Year Ladder') && schedule[1].includes('Iron Monday') && !schedule[1].includes('Kettlebell Strength'),
        insertedInPlace: weekOrder.length === 3 && weekOrder.map((id) => db.scheduled_weeks.find((w) => w.id === id).week_start_date).every((d, i, all) => !i || all[i - 1] > d),
        memberFriday: oneCard.includes('New Year Ladder') && !/GAUNTLET|IRON GRIP/i.test(oneCard) && oneRests === 4,
        memberFull: ['Iron Monday', 'Swing City', 'The Long Haul', 'Press Day', 'Friday Grind'].every((t) => twoCard.includes(t)),
        ladderExact: workout.includes(LADDER),
        _: { weekOrder, friday, full, oneCard, oneRests, twoCard, workout },
      };
    });
    if (size !== '1440x900') check(`release-weeks-${size}`, 'A scheduled week lists its workouts in calendar order and shows which videos are in', async (open) => {
      const URL_ = 'https://youtu.be/uYRgU5aM4MU';
      const shuffled = (n, videos) => {
        const week = scheduledWeek(n);
        const [mon, tue, thu, fri] = week.scheduled_wods;
        week.scheduled_wods = [fri, mon, thu, tue];
        for (const w of week.scheduled_wods) if (videos.includes(w.day_of_week)) w.video_url = URL_;
        if (videos.includes('cow')) week.scheduled_cows.video_url = URL_;
        return week;
      };
      const short = shuffled(2, []);
      short.scheduled_wods = short.scheduled_wods.filter((w) => ['fri', 'tue'].includes(w.day_of_week));
      short.scheduled_cows = null;
      short.released_at = null;
      const db = Object.assign(createBackend(), { posts: [makePost('p1', 0)], scheduled_weeks: [shuffled(-1, ['mon', 'tue', 'cow', 'thu', 'fri']), shuffled(0, ['tue']), shuffled(1, ['mon', 'cow']), short] });
      const page = await open(db, DOC, viewport, startClock(TEST_MONDAY));
      await openLibrary(page);
      await page.getByTestId('content-tab-weekly-releases').click();
      await page.getByTestId('scheduled-week-toggle-w0').waitFor();
      const line = (id) => page.getByTestId(`scheduled-week-videos-${id}`);
      const lines = await Promise.all(['w-1', 'w0', 'w1', 'w2'].map((id) => line(id).innerText()));
      const weekOrder = await page.locator('[data-testid^="scheduled-week-toggle-"]').evaluateAll((all) => all.map((n) => n.dataset.testid.replace('scheduled-week-toggle-', '')));
      const greens = await Promise.all(['w-1', 'w0'].map((id) => line(id).evaluate((n) => getComputedStyle(n).color)));
      const top = (id) => page.getByTestId(`scheduled-week-${id}`).evaluate((n) => n.scrollIntoView({ block: 'start' }));
      await page.getByTestId('scheduled-weeks-open-import').evaluate((n) => n.scrollIntoView({ block: 'start' }));
      await page.waitForTimeout(300);
      await shot(page, `release-weeks-collapsed-${size}`);
      const rowsOf = (id) => page.getByTestId(`scheduled-week-${id}`).locator('[data-testid^="scheduled-wod-row-"], [data-testid="scheduled-cow-row"], [data-testid^="scheduled-add-day-"]').evaluateAll((all) => all.map((n) => {
        const mark = n.querySelector('[data-testid^="scheduled-video-"]');
        const label = n.firstElementChild;
        const oneLine = label.getBoundingClientRect().height < 20;
        const beside = !mark || mark.getBoundingClientRect().right <= n.lastElementChild.getBoundingClientRect().left;
        return `${n.children[/ADD/.test(n.textContent) ? 1 : 0].textContent}${mark ? `:${mark.dataset.testid.split('-').pop()}` : ''}${oneLine && beside ? '' : ' BAD'}`;
      }));
      await page.getByTestId('scheduled-week-toggle-w0').click();
      await top('w0');
      await page.waitForTimeout(300);
      await shot(page, `release-weeks-open-${size}`);
      const full = await rowsOf('w0');
      // Saving a video link fills that row's check and moves the count.
      await page.getByTestId('scheduled-wod-row-mon0').click();
      await page.getByTestId('scheduled-wod-editor-mon0').locator('input').nth(3).fill(URL_);
      await page.getByTestId('scheduled-wod-save').click();
      await page.getByTestId('scheduled-video-mon-yes').waitFor();
      const after = await line('w0').innerText();
      await page.getByTestId('scheduled-week-toggle-w0').click();
      await page.getByTestId('scheduled-week-toggle-w2').click();
      const partial = await rowsOf('w2');
      // A first COW takes its place on Wednesday with its editor still open.
      await page.getByTestId('scheduled-cow-row').click();
      await page.getByTestId('scheduled-cow-name').fill('New COW');
      await page.getByTestId('scheduled-cow-save').click();
      await page.getByTestId('scheduled-video-cow-no').waitFor();
      const withCow = await rowsOf('w2');
      const stillOpen = await page.getByTestId('scheduled-cow-name').inputValue() === 'New COW';
      return {
        lines: lines.join() === 'VIDEOS 5 OF 5,VIDEOS 1 OF 5,VIDEOS 2 OF 5,VIDEOS 0 OF 2',
        newestFirst: weekOrder.join() === 'w2,w1,w0,w-1',
        green: greens[0] === 'rgb(7, 102, 82)' && greens[1] !== greens[0],
        order: full.join() === 'MONDAY:no,TUESDAY:yes,WEDNESDAY · COW:no,THURSDAY:no,FRIDAY:no',
        counted: after === 'VIDEOS 2 OF 5',
        partial: partial.join() === 'TUESDAY:no,FRIDAY:no,ADD MONDAY WORKOUT,ADD THURSDAY WORKOUT,WEDNESDAY · COW',
        withCow: withCow.join() === 'TUESDAY:no,WEDNESDAY · COW:no,FRIDAY:no,ADD MONDAY WORKOUT,ADD THURSDAY WORKOUT' && stillOpen,
        _: { lines, weekOrder, greens, full, after, partial, withCow },
      };
    });
    if (size !== '1440x900') check(`week-ring-${size}`, "A week's day bubbles are Doc's own checklist, and ticking the last one plays once", async (open) => {
      const launch = scheduledWeek(0);
      launch.scheduled_wods = launch.scheduled_wods.filter((w) => ['thu', 'fri'].includes(w.day_of_week));
      launch.scheduled_cows = null;
      const filmed = scheduledWeek(1);
      for (const w of [...filmed.scheduled_wods, filmed.scheduled_cows]) w.video_url = 'https://youtu.be/uYRgU5aM4MU';
      const next = scheduledWeek(2);
      next.scheduled_wods[0].video_url = filmed.scheduled_cows.video_url;
      const db = Object.assign(createBackend(), { posts: [makePost('p1', 0)], scheduled_weeks: [scheduledWeek(-1), launch, filmed, next], week_ticks: ['mon', 'tue', 'cow', 'thu', 'fri'].map((d) => `w-1 ${d}`) });
      const page = await open(db, DOC, viewport, startClock(TEST_MONDAY));
      await openLibrary(page);
      const list = async () => {
        await page.getByTestId('content-tab-weekly-releases').click();
        await page.locator('[data-testid="scheduled-week-w-1"] [data-testid="scheduled-ring-w-1-done"]').waitFor();
      };
      await list();
      const note = page.getByTestId('scheduled-week-done-note');
      const bubble = (id, day) => page.getByTestId(`scheduled-week-${id}`).getByTestId(`scheduled-slot-${day}`);
      const row = (id) => page.getByTestId(`scheduled-week-toggle-${id}`).evaluate((n) => {
        const slots = [...n.querySelectorAll('[data-testid^="scheduled-slot-"]')];
        const boxes = slots.map((x) => x.getBoundingClientRect());
        const box = n.getBoundingClientRect();
        return {
          ring: n.querySelector('[data-testid^="scheduled-ring-"]').innerText.trim(),
          lines: [...n.querySelectorAll('[data-testid^="scheduled-week-done-"], [data-testid^="scheduled-week-videos-"]')].map((x) => x.textContent.trim()).join(' '),
          slots: slots.map((x) => `${x.innerText.trim().split('\n').pop()}:${x.getAttribute('aria-checked') === 'true' ? 'yes' : 'no'}`).join(),
          fills: slots.map((x) => getComputedStyle(x.firstElementChild).backgroundColor).join(),
          big: boxes.every((b, i) => b.width >= 44 && b.height >= 44 && b.right <= box.right && (!i || b.left >= boxes[i - 1].right)),
        };
      });
      let opened = 0;
      for (let i = 0; i < 6; i++) { opened += await note.count(); await page.waitForTimeout(200); }
      const start = await Promise.all(['w2', 'w1', 'w0', 'w-1'].map(row));

      // Three ticks, one on a day with a video and two without; the week stays closed.
      for (const day of ['mon', 'cow', 'fri']) await bubble('w2', day).click();
      await page.waitForTimeout(900);
      const three = await row('w2');
      const closed = await page.getByTestId('scheduled-week-delete-w2').count() === 0;
      const quiet = await note.count() === 0;
      await page.getByTestId('scheduled-weeks-open-import').evaluate((n) => n.scrollIntoView({ block: 'start' }));
      await page.waitForTimeout(300);
      await shot(page, `week-ring-three-${size}`);

      // The last bubble plays the moment, then leaves a finished week.
      await bubble('w0', 'thu').click();
      await page.waitForTimeout(800);
      const half = await row('w0');
      await bubble('w0', 'fri').click();
      await note.waitFor({ state: 'attached' });
      await page.waitForTimeout(1200);
      const noteOn = await note.evaluate((n) => Number(getComputedStyle(n).opacity));
      await shot(page, `week-ring-celebrate-${size}`);
      await note.waitFor({ state: 'detached', timeout: 6000 });
      const done = await row('w0');
      await page.getByTestId('scheduled-week-w-1').evaluate((n) => n.scrollIntoView({ block: 'end' }));
      await page.waitForTimeout(300);
      await shot(page, `week-ring-done-${size}`);
      await bubble('w0', 'thu').click();
      const undone = await row('w0');

      // The rest of the row, the space beside the bubbles too, still opens the week.
      const toggle = page.getByTestId('scheduled-week-toggle-w2');
      const open_ = async () => await page.getByTestId('scheduled-week-delete-w2').count() === 1;
      const { height, width } = await toggle.boundingBox();
      const opens = [];
      for (const position of [{ x: 40, y: 24 }, { x: width - 12, y: height - 20 }]) { await toggle.click({ position }); opens.push(await open_()); }
      await toggle.click({ position: { x: 40, y: 24 } });
      await page.getByTestId('scheduled-week-w2').evaluate((n) => n.scrollIntoView({ block: 'start' }));
      await page.waitForTimeout(300);
      await shot(page, `week-ring-open-${size}`);
      const checks = await page.getByTestId('scheduled-week-w2').locator('[data-testid^="scheduled-video-"]').evaluateAll((all) => all.map((n) => n.dataset.testid.replace('scheduled-video-', '')).join());

      // A save that fails goes back.
      db.refuseTicks = true;
      await bubble('w2', 'tue').click();
      await page.getByText("Couldn't Save That").waitFor();
      const back = await row('w2');
      db.refuseTicks = false;
      await page.getByText('OK', { exact: true }).click();

      // Coming back to the list, and a fresh load, both keep the ticks quietly.
      await page.getByTestId('content-tab-wod').click();
      await list();
      const returned = await row('w2');
      const other = await open(db, DOC, viewport, startClock(TEST_MONDAY));
      await openLibrary(other);
      await other.getByTestId('content-tab-weekly-releases').click();
      await other.getByTestId('scheduled-ring-w2-3-5').waitFor();
      let again = 0;
      for (let i = 0; i < 6; i++) { await page.waitForTimeout(200); again += await note.count(); }
      return {
        start: start[0].ring === '0/5' && start[0].slots === 'MON:no,TUE:no,COW:no,THU:no,FRI:no' && start[2].ring === '0/2' && start[2].slots === 'THU:no,FRI:no',
        videosDoNotTick: start[1].ring === '0/5' && start[1].lines === 'VIDEOS 5 OF 5' && start[3].lines === 'WEEK DONE · VIDEOS 0 OF 5',
        big: start.every((x) => x.big),
        three: three.ring === '3/5' && three.slots === 'MON:yes,TUE:no,COW:yes,THU:no,FRI:yes' && three.lines === 'VIDEOS 1 OF 5' && three.fills.split('rgb(7, 102, 82)').length === 4,
        closed, quiet, quietOnOpen: opened === 0,
        half: half.ring === '1/2',
        played: noteOn === 1 && done.lines === 'WEEK DONE · VIDEOS 0 OF 2' && !/\d/.test(done.ring),
        undone: undone.ring === '1/2' && undone.lines === 'VIDEOS 0 OF 2',
        opens: opens.join() === 'true,false',
        checks: checks === 'mon-yes,tue-no,cow-no,thu-no,fri-no',
        wentBack: back.slots === three.slots,
        kept: returned.slots === three.slots,
        once: again === 0,
        _: { start, three, half, noteOn, done, undone, opens, checks, back, returned, again },
      };
    });
    if (size !== '1440x900') check(`library-schedule-${size}`, 'Content Library opens to the release schedule, newest first, with video checks, and its editor is the WEEKLY RELEASES one', async (open) => {
      const URL_ = 'https://youtu.be/uYRgU5aM4MU';
      const weeks = [scheduledWeek(-1), scheduledWeek(1), scheduledWeek(0)];
      weeks[1].scheduled_wods.reverse();
      weeks[1].scheduled_wods.find((w) => w.day_of_week === 'fri').video_url = URL_;
      weeks[1].scheduled_cows.video_url = URL_;
      const db = Object.assign(createBackend(), { posts: [makePost('p1', 0)], scheduled_weeks: weeks });
      // An older device's drafts: the weekend one is kept, the rest left alone.
      const OLD = JSON.stringify([
        { id: 'old-wod', name: 'Device Only Draft', type: 'wod', status: 'published', releaseAt: new Date(2026, 11, 28, 6).getTime(), movements: ['x'], format: '', formatDescription: '', videoUrl: '', notes: '', originalTitle: '', createdAt: 1, updatedAt: 1 },
        { id: 'old-sat', name: 'Long Row Home', type: 'steady_state', status: 'draft', releaseAt: new Date(2027, 0, 2, 6).getTime(), movements: [], format: '', formatDescription: 'Easy row', videoUrl: '', notes: '', originalTitle: '', createdAt: 1, updatedAt: 1 },
      ]);
      const page = await open(db, DOC, viewport, async (pg) => {
        await startClock(TEST_MONDAY)(pg);
        await pg.addInitScript((v) => localStorage.getItem('contentLibraryDrafts.v1') || localStorage.setItem('contentLibraryDrafts.v1', v), OLD);
      });
      await openLibrary(page);
      const rowsOf = () => page.locator('[data-testid^="content-scheduled-row-"]').evaluateAll((all) => all.map((n) => `${n.innerText.trim().replace(/\s*\n\s*/g, '|')}|${n.querySelector('[data-testid^="content-video-"]').dataset.testid.split('-').pop()}`));
      const wods = await rowsOf();
      const archiveClosed = (await page.getByTestId('content-archive-search').count()) === 0;
      const text = await bodyText(page);
      await shot(page, `library-wods-${size}`);
      await page.getByTestId('content-tab-cow').click();
      await page.waitForTimeout(200);
      const cows = await rowsOf();
      await shot(page, `library-cows-${size}`);
      // An edit here is the edit there.
      await page.getByTestId('content-scheduled-row-c1').click();
      await page.getByTestId('scheduled-cow-name').fill('Renamed Here');
      await shot(page, `library-editor-${size}`);
      await page.getByTestId('scheduled-cow-save').click();
      await page.getByTestId('content-scheduled-row-c1').getByText('Renamed Here').waitFor();
      await page.getByTestId('content-tab-weekly-releases').click();
      await page.getByTestId('scheduled-week-toggle-w1').click();
      const there = await page.getByTestId('scheduled-cow-row').innerText();
      // And one added there is here right away, in its place.
      await page.getByTestId('scheduled-wod-row-tue1').click();
      await page.getByTestId('scheduled-wod-name').fill('Named There');
      await page.getByTestId('scheduled-wod-save').click();
      await page.getByTestId('scheduled-wod-row-tue1').getByText('Named There').waitFor();
      await page.getByTestId('content-tab-wod').click();
      const after = await rowsOf();
      await page.getByTestId('content-tab-weekend').click();
      const weekend = await bodyText(page);
      await shot(page, `library-weekend-${size}`);
      const stored = await page.evaluate(() => [localStorage.getItem('contentLibraryDrafts.v1'), localStorage.getItem('contentWeekend.v1')]);
      return {
        newestFirst: wods.length === 12 && wods[0].startsWith('FRI, JAN 8, 2027|Friday Finisher|30 Minute AMQRAP') && wods[3].startsWith('MON, JAN 4, 2027|') && wods[4].startsWith('FRI, JAN 1, 2027|') && wods[11].startsWith('MON, DEC 21, 2026|'),
        videoChecks: wods[0].endsWith('|yes') && wods.slice(1).every((r) => r.endsWith('|no')) && cows[0].endsWith('|yes') && cows[1].endsWith('|no'),
        cows: cows.length === 3 && cows[0].startsWith('WED, JAN 6, 2027|') && cows[0].includes('|AMRAP|') && cows[2].startsWith('WED, DEC 23, 2026|'),
        archiveClosed,
        noteGone: !/this device only|RESET TO SEED|Device Only Draft/i.test(text),
        sameEdit: there.includes('Renamed Here') && db.scheduled_weeks.find((w) => w.id === 'w1').scheduled_cows.name === 'Renamed Here',
        fromReleases: after[2].startsWith('TUE, JAN 5, 2027|Named There|'),
        weekendKept: weekend.includes('Long Row Home') && weekend.includes('NEW WORKOUT'),
        draftsUntouched: stored[0] === OLD && stored[1].includes('Long Row Home') && !stored[1].includes('Device Only'),
        _: { wods, cows, there, after: after.slice(0, 4), stored },
      };
    });
    if (size !== '1440x900') check(`library-buttons-${size}`, 'SAVE and REMOVE share one row, the same height and corners, half each', async (open) => {
      const db = Object.assign(createBackend(), { posts: [makePost('p1', 0)], scheduled_weeks: [scheduledWeek(0)] });
      const page = await open(db, DOC, viewport, startClock(TEST_MONDAY));
      await openLibrary(page);
      await page.getByTestId('content-scheduled-row-mon0').click();
      const box = (id) => page.getByTestId(id).evaluate((n) => {
        const r = n.getBoundingClientRect();
        const css = getComputedStyle(n);
        return { top: r.top, left: r.left, right: r.right, width: r.width, height: r.height, radius: css.borderTopLeftRadius, fill: css.backgroundColor, edge: css.borderTopColor };
      });
      await page.getByTestId('scheduled-wod-remove').evaluate((n) => n.scrollIntoView({ block: 'center' }));
      const [save, remove] = [await box('scheduled-wod-save'), await box('scheduled-wod-remove')];
      await shot(page, `library-buttons-${size}`);
      return {
        aligned: save.top === remove.top && save.height === remove.height && save.height >= 40,
        halves: Math.abs(save.width - remove.width) < 1 && Math.round(remove.left - save.right) === 10,
        corners: save.radius === remove.radius,
        colors: save.fill === 'rgb(7, 102, 82)' && remove.fill === 'rgba(0, 0, 0, 0)' && remove.edge !== save.fill,
        _: { save, remove },
      };
    });
    if (size !== '1440x900') check(`library-search-${size}`, 'one search filters DOC\'S WODS and DOC\'S COWS by the start of any word, newest first, says when nothing matches, and X clears it', async (open) => {
      const weeks = [scheduledWeek(-1), scheduledWeek(0), scheduledWeek(1)];
      weeks[1].scheduled_wods[0].name = 'The Grinder';
      weeks[0].scheduled_cows.name = 'Uphill Grind';
      const db = Object.assign(createBackend(), { posts: [makePost('p1', 0)], scheduled_weeks: weeks });
      const page = await open(db, DOC, viewport, startClock(TEST_MONDAY));
      await openLibrary(page);
      const search = page.getByTestId('content-search');
      const names = () => page.locator('[data-testid^="content-scheduled-row-"]').evaluateAll((all) => all.map((n) => n.innerText.trim().split(/\s*\n\s*/)[1]));
      const type = async (text) => { await search.fill(text); await page.waitForTimeout(200); return names(); };
      const tab = async (key) => { await page.getByTestId(`content-tab-${key}`).click(); await page.waitForTimeout(200); return names(); };
      const box = await search.evaluate((n) => ({ hint: n.placeholder, size: parseFloat(getComputedStyle(n).fontSize) }));
      const all = await names();
      const noX = (await page.getByTestId('content-search-clear').count()) === 0;
      await shot(page, `library-search-empty-${size}`);
      const wod = await type('gri');
      await shot(page, `library-search-wod-${size}`);
      const cow = await tab('cow');
      await shot(page, `library-search-cow-${size}`);
      const middle = await type('rind');
      await tab('wod');
      const several = await type('SWING lad');
      const none = await type('zzz');
      const noneText = await page.getByTestId('content-search-none').innerText();
      await page.getByTestId('content-archive-toggle').click();
      await page.waitForFunction(() => document.querySelectorAll('[data-testid^="content-archived-"]').length >= 126, null, { timeout: 5000 }).catch(() => {});
      const archive = await page.locator('[data-testid^="content-archived-"]').count();
      await page.getByTestId('content-archive-toggle').click();
      await search.scrollIntoViewIfNeeded();
      await shot(page, `library-search-none-${size}`);
      await search.focus();
      await page.getByTestId('content-search-clear').click();
      await page.waitForTimeout(200);
      const cleared = await names();
      const focused = await search.evaluate((n) => document.activeElement === n);
      await tab('weekend');
      return {
        box: box.hint === 'Search workouts' && box.size >= 16 && noX,
        wod: wod.join() === 'The Grinder',
        cow: cow.join() === 'Uphill Grind',
        wordStartsOnly: middle.length === 0 && none.length === 0,
        newestFirst: several.join() === 'Swing Ladder,Swing Ladder,Swing Ladder' && all.length === 12,
        noneText: noneText === 'No workouts match.',
        archiveAlone: archive === 126,
        cleared: cleared.join() === all.join() && (await search.count()) === 0 && focused,
        _: { box, wod, cow, middle, several, noneText, archive, cleared, focused },
      };
    });
    if (size !== '1440x900') check(`library-archive-${size}`, 'the ARCHIVE is closed until tapped, is searched by name, opens workouts read only, and BACK returns to the same place', async (open) => {
      const db = Object.assign(createBackend(), { posts: [makePost('p1', 0)], scheduled_weeks: [scheduledWeek(0)] });
      const page = await open(db, DOC, viewport, startClock(TEST_MONDAY));
      await openLibrary(page);
      const closed = await page.getByTestId('content-archive').innerText();
      const show = () => page.getByTestId('content-archive').evaluate((n) => n.scrollIntoView({ block: 'start' }));
      await show();
      await shot(page, `library-archive-closed-${size}`);
      await page.getByTestId('content-archive-toggle').click();
      await page.waitForTimeout(700);
      const counts = [await page.locator('[data-testid="content-archive-wods"] [data-testid^="content-archived-"]').count(), await page.locator('[data-testid="content-archive-cows"] [data-testid^="content-archived-"]').count()];
      await show();
      await shot(page, `library-archive-open-${size}`);
      await page.getByTestId('content-archive-search').fill('core');
      await page.waitForTimeout(300);
      const names = await page.locator('[data-testid^="content-archived-"]').evaluateAll((all) => all.map((n) => n.innerText.split('\n')[0]));
      await show();
      await shot(page, `library-archive-search-${size}`);
      await page.getByTestId('content-archive-search').fill('zzz');
      const none = await page.getByTestId('content-archive').innerText();
      await page.getByTestId('content-archive-search').fill('weapon');
      await page.getByTestId('content-archived-weapon-x').click();
      const archived = page.getByTestId('content-archived-workout');
      const body = await archived.innerText();
      const inputs = await archived.locator('input, textarea').count();
      const video = await page.getByTestId('content-archived-video').count();
      await page.waitForTimeout(500);
      await shot(page, `library-archived-workout-${size}`);
      await page.getByTestId('content-archived-back').click();
      const kept = await page.getByTestId('content-archive-search').inputValue();
      return {
        closed: closed.includes('ARCHIVE') && closed.includes('Older workouts, kept for reference.') && !closed.includes('Weapon X'),
        counts: counts[0] === 124 && counts[1] === 2,
        search: names.length > 0 && names.length < 30 && names.every((n) => /core/i.test(n)),
        none: none.includes('No archived workout has that name.'),
        readOnly: inputs === 0 && !/SAVE|DELETE|REMOVE|PUBLISH|SCHEDULE/.test(body) && video > 0 && body.includes('20 Rounds For Time!') && body.includes('2/2 Snatches'),
        backKeepsPlace: kept === 'weapon',
        _: { closed, counts, names, body: body.slice(0, 200), video },
      };
    });
    if (size !== '1440x900') check(`cow-schedule-${size}`, 'a member still sees this week\'s COW, its leaderboard, posts a score, and an old score still opens to its workout', async (open) => {
      const entry = (id, user_id, title, created_at, rounds) => ({ id, user_id, challenge_title: title, created_at, kettlebell_kg: '24', rounds, reps: '3', time_taken: '', tag: 'Online', level: null, team: null, is_pb: false, edited_at: null, profiles: { display_name: NAMES[user_id], avatar_url: null } });
      const db = Object.assign(createBackend(), { posts: [makePost('p1', 0)], scheduled_weeks: [scheduledWeek(-1), scheduledWeek(0)] }, ONLINE);
      db.challenge_entries = [entry('e1', OTHER, 'Opening Bell', '2026-12-29T15:00:00Z', '12'), { ...entry('e2', MEMBER, 'PULL YOURSELF TOGETHER', '2026-10-28T15:00:00Z', ''), time_taken: '14:20', reps: null }];
      const page = await open(db, MEMBER, viewport, startClock('2026-12-30T09:00:00'));
      await page.getByRole('tab', { name: /DOC'?S COWS/ }).click();
      await page.getByTestId('cow-hero').waitFor();
      const hero = await page.getByTestId('cow-hero').innerText();
      await shot(page, `cow-schedule-tab-${size}`);
      await page.getByText('Other Member', { exact: true }).filter({ visible: true }).last().evaluate((n) => n.scrollIntoView({ block: 'center' }));
      const board = await bodyText(page);
      await shot(page, `cow-schedule-leaderboard-${size}`);
      await page.getByTestId('cow-post-score-button').click();
      await page.locator('#cowkiller-rounds-input').fill('15');
      await page.locator('#cowkiller-kettlebell-input').fill('24');
      await page.getByTestId('cow-submit-score').click();
      await page.getByText('2 SCORES').waitFor({ timeout: 5000 }).catch(() => {});
      const posted = await bodyText(page);
      await page.getByTestId('open-sidebar').click();
      await page.getByTestId('sidebar-workouts').click();
      await page.getByTestId('my-workouts-section-cow').click();
      await page.getByText('PULL YOURSELF TOGETHER').last().click();
      await page.waitForTimeout(700);
      const past = await bodyText(page);
      await shot(page, `cow-schedule-past-score-${size}`);
      return {
        hero: hero.includes('Opening Bell') && hero.includes('20 Swings'),
        leaderboard: board.includes('Other Member') && board.includes('1 SCORE') && board.includes('12'),
        scorePosted: posted.includes('2 SCORES') && db.challenge_entries[2]?.challenge_title === 'Opening Bell' && db.challenge_entries[2].rounds === '15',
        pastScore: past.includes('14:20') && past.includes('50 Pull Ups, for time.') && past.includes('8 Swings'),
        _: { hero, board: board.slice(-500), past: past.slice(-600) },
      };
    });
    if (size !== '1440x900') for (const [link, vertical] of [['https://youtube.com/shorts/Cn5hq_s52QM', true], ['https://youtu.be/Cn5hq_s52QM', false]]) {
      const kind = vertical ? 'short' : 'wide';
      check(`vertical-${kind}-${size}`, vertical ? 'a Shorts link shows a 9:16 cover and player on a workout, a COW and a Deck card, with the format and first moves below' : 'any other link keeps its 16:9 cover and player', async (open) => {
        const week = scheduledWeek(0);
        week.scheduled_wods[1].video_url = link;
        week.scheduled_cows.video_url = link;
        const db = Object.assign(createBackend(), { posts: [makePost('p1', 0)], scheduled_weeks: [week] }, ONLINE);
        const page = await open(db, MEMBER, viewport, async (p) => {
          await startClock('2026-12-29T09:00:00')(p);
          await stubYoutube(p);
          // No Deck card has a Shorts link yet, so the first one is given it.
          if (vertical) await p.route('**/*.js', async (route) => {
            const response = await route.fetch();
            await route.fulfill({ response, body: (await response.text()).replace(/https:[^'"]*328xQCWQJlo/, link) });
          });
        });
        const look = (testID) => page.locator(`[data-testid="${testID}"]`).filter({ visible: true }).last().evaluate((n) => {
          const r = n.getBoundingClientRect();
          const box = n.parentElement.getBoundingClientRect();
          return { ratio: Math.round((r.width / r.height) * 100) / 100, width: Math.round(r.width), height: Math.round(r.height), centered: Math.abs(r.left + r.right - box.left - box.right) < 2, inBox: r.width <= box.width + 1 };
        });
        const right = (r) => r.inBox && r.centered && (vertical ? r.ratio === 0.56 && r.height <= viewport.height * 0.6 + 1 : r.ratio === 1.78);
        const bottom = (locator) => locator.filter({ visible: true }).last().evaluate((n) => n.getBoundingClientRect().bottom);
        const tabsTop = await page.getByRole('tab').first().evaluate((n) => n.getBoundingClientRect().top);

        await page.getByRole('tab', { name: /YOUR WORKOUTS/ }).click();
        await page.getByTestId('this-week-row-tue').filter({ visible: true }).last().click();
        await page.getByTestId('watch-video-breakdown').filter({ visible: true }).waitFor();
        await page.waitForTimeout(900);
        const out = { wod: await look('watch-video-breakdown') };
        const picture = await page.getByTestId('vertical-video-picture').count();
        const below = { format: await bottom(page.getByText('30 Minute AMQRAP', { exact: true })), move: await bottom(page.getByTestId('move-line-1')), tabsTop };
        await shot(page, `vertical-${kind}-wod-cover-${size}`);
        await page.getByTestId('watch-video-breakdown').filter({ visible: true }).click();
        await page.waitForTimeout(700);
        out.wodPlaying = await look('movement-video-player');
        const frame = page.locator('iframe').filter({ visible: true });
        const embed = await frame.evaluate((n) => ({ src: n.src, full: n.allowFullscreen }));
        await shot(page, `vertical-${kind}-wod-playing-${size}`);
        // The page still moves while the video plays, and the video stays on.
        const scrolled = await frame.evaluate((n) => {
          let s = n.parentElement;
          while (s && !(s.scrollHeight > s.clientHeight + 5 && /auto|scroll/.test(getComputedStyle(s).overflowY))) s = s.parentElement;
          if (!s) return false;
          s.scrollTop = 120;
          return s.scrollTop > 100 && n.isConnected;
        });

        await page.getByRole('tab', { name: /DOC'?S COWS/ }).click();
        await page.getByTestId('challenge-video-cover').filter({ visible: true }).waitFor();
        await page.waitForTimeout(900);
        out.cow = await look('challenge-video-cover');
        await shot(page, `vertical-${kind}-cow-cover-${size}`);
        await page.getByTestId('challenge-video-cover').filter({ visible: true }).click();
        await page.waitForTimeout(500);
        out.cowPlaying = await page.getByTestId('challenge-video-playing').filter({ visible: true }).locator('[data-testid="movement-video-player"]').evaluate((n) => {
          const r = n.getBoundingClientRect();
          return { ratio: Math.round((r.width / r.height) * 100) / 100, height: r.height, centered: true, inBox: true };
        });

        await page.getByRole('tab', { name: /THE DECK/ }).click();
        await page.getByText('BROWSE DECK', { exact: true }).click();
        await page.getByTestId('browse-card-A-spade').click();
        await page.waitForTimeout(900);
        out.deck = await look('deck-watch-video-breakdown');
        const deckMove = await bottom(page.getByTestId('deck-card-move-line-0'));
        await shot(page, `vertical-${kind}-deck-cover-${size}`);
        await page.getByTestId('deck-watch-video-breakdown').click();
        await page.waitForTimeout(500);
        out.deckPlaying = await look('movement-video-player');
        return {
          shapes: Object.values(out).every(right),
          picture: vertical ? picture > 0 : picture === 0,
          movesBelow: !vertical || (below.format < tabsTop && below.move < tabsTop && deckMove < viewport.height - 62),
          player: embed.src.endsWith('/embed/Cn5hq_s52QM') && embed.full,
          scrolls: scrolled,
          _: { ...out, below, deckMove, embed },
        };
      });
    }
    check(`expand-video-${size}`, 'a Shorts video opens full height from its cover and while playing, on a workout, a COW and a Deck card, and X or a tap outside closes it back to the same place', async (open) => {
      const link = 'https://youtube.com/shorts/Cn5hq_s52QM';
      const week = scheduledWeek(0);
      week.scheduled_wods[1].video_url = link;
      week.scheduled_cows.video_url = link;
      const db = Object.assign(createBackend(), { posts: [makePost('p1', 0)], scheduled_weeks: [week] }, ONLINE);
      const page = await open(db, MEMBER, viewport, async (p) => {
        await startClock('2026-12-29T09:00:00')(p);
        await stubYoutube(p);
        await p.route('**/*.js', async (route) => {
          const response = await route.fetch();
          await route.fulfill({ response, body: (await response.text()).replace(/https:[^'"]*328xQCWQJlo/, link) });
        });
      });
      const seen = (testID) => page.getByTestId(testID).filter({ visible: true }).last();
      const rect = (locator) => locator.evaluate((n) => { const r = n.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(Math.round); });
      // Hidden tabs stay drawn off to the side, with an expand button of their own.
      const onScreen = async (testID) => {
        const all = await page.getByTestId(testID).all();
        for (const one of all.reverse()) {
          if (await one.evaluate((n) => { const r = n.getBoundingClientRect(); return r.width > 0 && r.left >= 0 && r.right <= window.innerWidth; })) return one;
        }
        throw new Error(`${testID} is not on screen, of ${all.length}`);
      };
      const expand = async () => { await (await onScreen('vertical-video-expand')).click({ timeout: 5000 }); await page.getByTestId('video-viewer-frame').waitFor(); await page.waitForTimeout(500); };
      const closed = async () => (await page.getByTestId('video-viewer').count()) === 0;
      const topmost = (testID) => page.getByTestId(testID).evaluate((n) => { const r = n.getBoundingClientRect(); return n.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); });
      const safe = (top, bottom) => page.evaluate(([t, b]) => { document.documentElement.style.setProperty('--real-safe-top', t); document.documentElement.style.setProperty('--real-safe-bottom', b); }, [top, bottom]);
      const fits = ([x, y, w, h], top = 0, bottom = 0) => {
        const tall = viewport.height - top - bottom;
        const wide = Math.min(viewport.width, (tall * 9) / 16);
        return Math.abs(w - wide) < 2 && Math.abs(h - (wide * 16) / 9) < 3 && Math.abs(x + w / 2 - viewport.width / 2) < 2 && y >= top - 1 && y + h <= viewport.height - bottom + 1;
      };

      await page.getByRole('tab', { name: /YOUR WORKOUTS/ }).click();
      await seen('this-week-row-tue').click();
      await seen('watch-video-breakdown').waitFor();
      await page.waitForTimeout(900);
      // The other tabs are built quietly in the background. Let them finish, so
      // the text before and after can be compared.
      await page.getByTestId('challenge-video-cover').first().waitFor({ state: 'attached' });
      await page.getByText('BROWSE DECK', { exact: true }).waitFor({ state: 'attached' });
      await page.waitForTimeout(800);
      const cover = await rect(seen('watch-video-breakdown'));
      const text = await bodyText(page);
      await shot(page, `expand-inline-${size}`);
      await expand();
      const frame = await rect(page.getByTestId('video-viewer-frame'));
      const iframes = await page.locator('iframe').filter({ visible: true }).evaluateAll((all) => all.map((n) => ({ src: n.src, allow: n.allow })));
      const xOnTop = await topmost('video-viewer-close');
      const reloadFree = await page.getByTestId('video-viewer').getByTestId('movement-video-reload').evaluate((n) => { const r = n.getBoundingClientRect(); return n.contains(document.elementFromPoint(r.left + 14, r.top + 14)); });
      await shot(page, `expand-open-${size}`);
      await safe('47px', '34px');
      await page.waitForTimeout(300);
      const safeFrame = await rect(page.getByTestId('video-viewer-frame'));
      const safeX = await rect(page.getByTestId('video-viewer-close'));
      await safe('0px', '0px');
      await page.getByTestId('video-viewer-close').click();
      const xCloses = await closed();
      const after = await bodyText(page);
      const back = JSON.stringify(await rect(seen('watch-video-breakdown'))) === JSON.stringify(cover) && after === text;

      await seen('watch-video-breakdown').click();
      await seen('movement-video-player').waitFor();
      const inline = await rect(seen('movement-video-player'));
      await shot(page, `expand-playing-${size}`);
      await expand();
      const onePlayer = (await page.locator('iframe').filter({ visible: true }).count()) === 1;
      // The strip beside a tall frame, or above one as wide as the phone.
      const beside = viewport.width - frame[2] > 40 ? [10, viewport.height / 2] : frame[1] > 20 ? [viewport.width / 2, frame[1] / 2] : null;
      if (beside) await page.mouse.click(...beside);
      else await page.getByTestId('video-viewer-close').click();
      const outsideCloses = await closed();
      const playingBack = JSON.stringify(await rect(seen('movement-video-player'))) === JSON.stringify(inline);

      await page.getByRole('tab', { name: /DOC'?S COWS/ }).click();
      await seen('challenge-video-cover').waitFor();
      await expand();
      await page.getByTestId('video-viewer-close').click();
      const cow = (await closed()) && (await seen('challenge-video-cover').isVisible());

      await page.getByRole('tab', { name: /THE DECK/ }).click();
      await page.getByText('BROWSE DECK', { exact: true }).click();
      await page.getByTestId('browse-card-A-spade').click();
      await seen('deck-watch-video-breakdown').waitFor();
      await expand();
      await page.getByTestId('video-viewer-close').click();
      const deck = (await closed()) && (await seen('deck-watch-video-breakdown').isVisible());
      return {
        fits: fits(frame),
        fitsSafe: fits(safeFrame, 47, 34) && safeX[1] === 57,
        player: iframes.length === 1 && iframes[0].src.includes('/embed/Cn5hq_s52QM?autoplay=1') && iframes[0].allow.includes('fullscreen'),
        xOnTop, reloadFree, xCloses, back, onePlayer, outsideCloses, playingBack, cow, deck,
        _: { cover, frame, safeFrame, safeX, inline, iframes },
      };
    });
    check(`admin-locks-${size}`, 'Doc sees no tab locks, unless a plan preview is on, and locks match what opens', async (open) => {
      const db = Object.assign(createBackend(), { posts: [makePost('p1', 0)], scheduled_weeks: [scheduledWeek()] });
      // A tier left behind by signing up a test account in this browser.
      const page = await open(db, DOC, viewport, async (p) => {
        await startClock(TEST_MONDAY)(p);
        await p.addInitScript(() => localStorage.setItem('docsfitness.simulatedMembership.v1', localStorage.getItem('docsfitness.simulatedMembership.v1') || JSON.stringify({ tier: 'online_free' })));
      });
      const state = async (p) => {
        const locks = await p.locator('[data-testid^="tab-lock-badge-"]').filter({ visible: true }).evaluateAll((all) => [...new Set(all.map((n) => n.dataset.testid.slice(15)))].join());
        const opens = [];
        for (const [tab, name, id] of [['YOUR WORKOUTS', 'DocsWods', 'this-week-row-mon-lock'], ["DOC'S COWS", 'DocsCows', 'cows-locked-unlock'], ['THE DECK', 'Deck', 'browse-toggle']]) {
          await p.getByRole('tab', { name: tab }).click();
          await p.waitForTimeout(500);
          const text = await p.evaluate(() => document.body.innerText);
          const locked = name === 'DocsWods' ? await p.getByTestId(id).filter({ visible: true }).count() > 0 : await p.getByText('SEE MEMBERSHIPS').or(p.getByText('UNLOCK EVERYTHING')).or(p.getByText('JOIN THE BOATHOUSE')).filter({ visible: true }).evaluateAll((all) => all.some((n) => { const r = n.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && n.contains(document.elementFromPoint(r.left + r.width / 2, Math.min(innerHeight - 1, r.top + r.height / 2))); }));
          if (!locked) opens.push(name);
          void text;
        }
        await p.getByRole('tab', { name: 'COMMUNITY' }).click();
        await p.waitForTimeout(300);
        return `${locks}/${opens.join()}`;
      };
      const ALL = 'DocsWods,DocsCows,Deck';
      const plain = await state(page);
      const noBanner = await page.getByTestId('preview-banner').count() === 0;
      await shot(page, `admin-locks-none-${size}`);
      await page.getByTestId('open-sidebar').click();
      const toggle = page.getByTestId('dev-tier-toggle');
      const off = (await toggle.innerText()).includes('OFF');
      await toggle.click();
      await toggle.click();
      await page.getByTestId('close-sidebar').click();
      await page.waitForTimeout(800);
      const banner = (await page.getByTestId('preview-banner').innerText()).replace(/\s+/g, ' ').trim();
      await shot(page, `admin-locks-preview-${size}`);
      const previewed = await state(page);
      await page.getByTestId('end-preview').click();
      await page.waitForTimeout(300);
      const ended = await state(page);
      const free = await state(await open(Object.assign(createBackend(), { scheduled_weeks: [scheduledWeek()] }, LOCKED), MEMBER, viewport, startClock(TEST_MONDAY)));
      const paid = await state(await open(Object.assign(createBackend(), { scheduled_weeks: [scheduledWeek()] }, ONLINE), MEMBER, viewport, startClock(TEST_MONDAY)));
      return {
        plain: plain === `/${ALL}`, noBanner, off,
        banner: banner === 'PREVIEWING: FREE TIER END PREVIEW',
        previewed: previewed === `${ALL}/`,
        ended: ended === `/${ALL}` && await page.getByTestId('preview-banner').count() === 0,
        free: free === `${ALL}/`, paid: paid === `/${ALL}`,
        _: { plain, banner, previewed, ended, free, paid },
      };
    });
    check(`admin-switchover-${size}`, 'the Switchover list counts who is done, in two groups, pending first and by name, and CREW shows as held in Member Manager for a trialing Monthly Unlimited member', async (open) => {
      const moving = [['Zed Placeholder', 'monthly', true], ['Amy Placeholder', 'monthly', true], ['Wes Placeholder', 'monthly', false], ['Ben Placeholder', 'monthly', false], ['Pat Placeholder', 'class_pack', true], ['Kim Placeholder', 'class_pack', false]]
        .map(([name, type, done], i) => ({
          id: `s${i}`, name, email: `placeholder${i}@example.com`, type, paid_through: type === 'monthly' ? '2027-01-15' : null, discount: i === 2 ? 'family' : 'none',
          credits: type === 'class_pack' ? 6 : null, linked_user_id: null, linked_display_name: null, done, done_at: done ? ago(60) : null, created_at: ago(900 - i), signup_status: done ? 'done' : i === 3 ? 'signed_up' : 'not_signed_up',
        }));
      const member = (id, display_name, plan, status) => ({
        id, display_name, email: `${id}@example.com`, how_train: 'boathouse', in_person_plan: plan && 'monthly_unlimited', is_admin: false, created_at: '2026-12-28T15:00:00Z', founding_member: false,
        sub_status: status, sub_plan: plan, sub_current_period_end: '2027-01-15T17:00:00Z', sub_trial_end: status === 'trialing' ? '2027-01-15T17:00:00Z' : null, sub_cancel_at_period_end: false,
        group_chat_muted: false, legacy_starting_count: 0, pack_credits_remaining: 0, has_full_access: !!plan,
      });
      const og = { user_id: 'm1', badge_id: 'og', period_key: '', granted_at: ago(60), profiles: { display_name: 'Trialing Placeholder' } };
      const page = await open(Object.assign(createBackend(), { badge_grants: [og] }), DOC, viewport, async (p, json) => {
        await p.route('**/rpc/admin_switchover_status*', (route) => json(route, moving));
        await p.route('**/rpc/admin_list_members*', (route) => json(route, [
          member('m1', 'Trialing Placeholder', 'in_person_monthly', 'trialing'), member('m2', 'Active Placeholder', 'in_person_monthly', 'active'), member('m3', 'Free Placeholder', null, null),
        ]));
      });
      await page.getByTestId('open-sidebar').click();
      await page.getByTestId('sidebar-switchover-admin').click();
      const summary = await page.getByTestId('switchover-summary').innerText();
      const group = async (type) => {
        const box = page.getByTestId(`switchover-section-${type}`);
        return `${(await box.innerText()).split('\n').slice(0, 2).join(' ')} | ${(await box.locator('[data-testid^="switchover-row-"]').allInnerTexts()).map((t) => t.split(' ')[0]).join()}`;
      };
      const [monthly, packs] = [await group('monthly'), await group('class_pack')];
      const row = (await page.getByTestId('switchover-row-s2').innerText()).split('\n').filter(Boolean).join(' / ');
      await page.getByTestId('switchover-summary').evaluate((n) => n.scrollIntoView({ block: 'start' }));
      await shot(page, `switchover-${size}`);
      await page.getByTestId('close-switchover').click();
      await page.getByTestId('sidebar-member-manager').click();
      const holds = async (name, badge) => {
        await page.getByTestId(`member-row-${name} Placeholder`).click();
        // Only held badges are listed there.
        await page.getByTestId('grant-badge').waitFor();
        const listed = page.getByTestId(`member-badge-${badge}`);
        const isHeld = (await listed.count()) > 0;
        if (name === 'Trialing' && badge === 'crew') {
          await listed.evaluate((n) => n.scrollIntoView({ block: 'center' }));
          await shot(page, `member-card-trialing-${size}`);
        }
        await page.getByTestId('member-detail-back').click();
        return isHeld;
      };
      const crew = { trialing: await holds('Trialing', 'crew'), active: await holds('Active', 'crew'), free: await holds('Free', 'crew') };
      const held = await holds('Trialing', 'og');
      return {
        summary: summary.split('\n').filter(Boolean).join() === 'TOTAL: 3 of 6 switched over,MONTHLY UNLIMITED: 2 of 4,10 CLASS PACK: 1 of 2,SOMBLE CANCELLED: 0 of 6',
        monthly: monthly === 'MONTHLY UNLIMITED 2 of 4 | Ben,Wes,Amy,Zed', packs: packs === '10 CLASS PACK 1 of 2 | Kim,Pat',
        row: row === 'Wes Placeholder / NOT SIGNED UP / placeholder2@example.com / MONTHLY · PAID THROUGH Jan 15, 2027 · FAMILY DISCOUNT / LINK TO MEMBER / CANCEL SOMBLE',
        crewHeld: crew.trialing && crew.active && held, freeGrey: !crew.free, _: { summary, monthly, packs, row, crew, held },
      };
    });
    check(`somble-${size}`, 'the Switchover list has big section titles, a live search by name or email, and a SOMBLE CANCELLED tick that is saved, undone and put back if the save fails', async (open) => {
      const people = Array.from({ length: 101 }, (_, i) => ({
        id: `s${i}`, name: i === 40 ? 'Quinn Placeholder' : `Person ${String(i).padStart(3, '0')}`, email: `placeholder${i}@example.com`, type: i < 69 ? 'monthly' : 'class_pack',
        paid_through: i < 69 ? '2027-01-15' : null, discount: 'none', credits: i < 69 ? null : 6, linked_user_id: null, linked_display_name: null,
        done: i === 0, done_at: null, created_at: ago(900), signup_status: i === 0 ? 'done' : 'not_signed_up', somble_cancelled_at: null,
      }));
      const saved = [];
      let fail = false;
      const page = await open(createBackend(), DOC, viewport, async (p, json) => {
        await p.route('**/rpc/admin_switchover_status*', (route) => json(route, people));
        await p.route('**/rpc/admin_switchover_set_somble_cancelled*', (route) => {
          if (fail) return route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ message: 'No' }) });
          const { p_row_id, p_cancelled } = JSON.parse(route.request().postData());
          saved.push(`${p_row_id}:${p_cancelled}`);
          const row = people.find((r) => r.id === p_row_id);
          row.somble_cancelled_at = p_cancelled ? ago(0) : null;
          return json(route, row.somble_cancelled_at);
        });
      });
      const show = async () => {
        await page.getByTestId('open-sidebar').click();
        await page.getByTestId('sidebar-switchover-admin').click();
        await page.getByTestId('switchover-summary').waitFor();
      };
      const total = () => page.getByTestId('switchover-somble-total').innerText();
      const count = () => page.locator('[data-testid^="switchover-row-"]').count();
      const headers = async () => await page.getByTestId('switchover-section-monthly').count() + await page.getByTestId('switchover-section-class_pack').count();
      const look = (id) => page.getByTestId(`switchover-somble-${id}`).evaluate((n) => `${n.innerText.replace(/[^A-Z ]/g, '')}|${getComputedStyle(n).backgroundColor}|${getComputedStyle(n.querySelector('div:last-child')).color}|${n.getAttribute('aria-checked')}`);
      const settle = () => page.waitForTimeout(700);
      await show();
      const title = await page.getByTestId('switchover-section-monthly').evaluate((n) => ['MONTHLY UNLIMITED', '1 of 69'].map((w) => {
        const el = [...n.querySelectorAll('div')].find((d) => d.textContent === w);
        return `${getComputedStyle(el).fontSize} ${/bebas/i.test(getComputedStyle(el).fontFamily)} ${el.getBoundingClientRect().height}`;
      }).join());
      await page.getByTestId('switchover-summary').evaluate((n) => n.scrollIntoView({ block: 'start' }));
      await shot(page, `somble-headers-${size}`);
      const all = await count();
      const box = page.getByTestId('switchover-search');
      const boxFont = await box.evaluate((n) => parseFloat(getComputedStyle(n).fontSize));
      await box.fill('UINN');
      const byName = `${await count()} ${await headers()}`;
      await box.fill('HOLDER7');
      const byEmail = `${await count()} ${await headers()}`;
      await box.evaluate((n) => n.scrollIntoView({ block: 'start' }));
      await shot(page, `somble-search-${size}`);
      await box.fill('zzz');
      const none = `${await count()} ${await page.getByTestId('switchover-no-matches').innerText()}`;
      await page.getByTestId('switchover-search-clear').click();
      const cleared = await count();
      await box.fill('quinn');
      const row = page.getByTestId('switchover-row-s40');
      // Safari brings a box that was just typed in back into view, so leave it first.
      await box.evaluate((n) => n.blur());
      await row.evaluate((n) => n.scrollIntoView({ block: 'center' }));
      const before = await look('s40');
      await shot(page, `somble-before-${size}`);
      const button = page.getByTestId('switchover-somble-s40');
      const spot = await button.boundingBox();
      // A plain tap at its place, because a locator click may scroll by itself.
      await page.mouse.click(spot.x + spot.width / 2, spot.y + spot.height / 2);
      const instant = await total();
      await settle();
      const moved = (await button.boundingBox()).y - spot.y;
      const after = await look('s40');
      const badge = await page.getByTestId('switchover-status-s40').innerText();
      await shot(page, `somble-after-${size}`);
      await page.getByTestId('switchover-search-clear').click();
      // With the box still focused, a tap must not close the keyboard first.
      await box.click();
      await page.getByTestId('switchover-somble-s0').click();
      const keyboardStays = await box.evaluate((n) => n === document.activeElement);
      await settle();
      const doneToo = await total();
      await page.getByTestId('switchover-summary').evaluate((n) => n.scrollIntoView({ block: 'start' }));
      await shot(page, `somble-total-${size}`);
      await page.getByTestId('close-switchover').click();
      await page.getByTestId('sidebar-switchover-admin').click();
      await page.getByTestId('switchover-summary').waitFor();
      const kept = `${await total()} ${(await look('s40')) === after}`;
      await page.getByTestId('switchover-somble-s40').click();
      await settle();
      const undone = `${await total()} ${(await look('s40')) === before}`;
      fail = true;
      await page.getByTestId('switchover-somble-s40').click();
      await settle();
      const refused = `${await total()} ${(await look('s40')) === before} ${await page.getByText("Couldn't Save That").count()}`;
      const W = 'rgb(255, 255, 255)'; const G = 'rgb(7, 102, 82)';
      return {
        title: title === '32px true 36,32px true 36', boxFont: boxFont >= 16, all: all === 101,
        byName: byName === '1 2', byEmail: byEmail === '11 2', none: none === '0 No matches', cleared: cleared === 101,
        before: before === `CANCEL SOMBLE|rgba(0, 0, 0, 0)|${G}|false`, after: after === `SOMBLE CANCELLED|${G}|${W}|true`, badge: badge === 'NOT SIGNED UP',
        instant: instant === 'SOMBLE CANCELLED: 1 of 101', doneToo: doneToo === 'SOMBLE CANCELLED: 2 of 101', kept: kept === 'SOMBLE CANCELLED: 2 of 101 true',
        moved: Math.abs(moved) < 1, keyboardStays, undone: undone === 'SOMBLE CANCELLED: 1 of 101 true', refused: refused === 'SOMBLE CANCELLED: 1 of 101 true 1', saved: saved.join() === 's40:true,s0:true,s40:false',
        _: { title, boxFont, all, byName, byEmail, none, cleared, before, after, badge, instant, doneToo, kept, moved, keyboardStays, undone, refused, saved },
      };
    });
    check(`admin-crew-${size}`, 'an admin with no subscription holds CREW everywhere, even while previewing a plan, and has an ADMIN section in Member Manager that is not counted', async (open) => {
      const NONE = { subscription: { plan: null, status: null } };
      const access = (p, json) => p.route('**/rpc/has_full_content_access*', (route) => json(route, JSON.parse(route.request().postData()).p_user_id === DOC));
      const member = (id, display_name, plan, over) => ({
        id, display_name, email: `${display_name.split(' ')[0].toLowerCase()}@example.com`, how_train: 'boathouse', in_person_plan: plan && 'monthly_unlimited', is_admin: false, created_at: '2026-12-28T15:00:00Z', founding_member: false,
        sub_status: plan && 'active', sub_plan: plan, sub_current_period_end: '2027-01-28T17:00:00Z', sub_trial_end: null, sub_cancel_at_period_end: false,
        group_chat_muted: false, legacy_starting_count: 0, pack_credits_remaining: 0, has_full_access: !!plan, ...over,
      });
      // The filled circle behind a held badge; a badge not held is almost white.
      const fill = (n) => [n, ...n.querySelectorAll('*')].map((el) => getComputedStyle(el).backgroundColor).includes('rgb(229, 184, 11)');
      const trophy = async (tier) => {
        const page = await open(Object.assign(createBackend(), NONE), DOC, viewport, async (p, json) => {
          await access(p, json);
          await p.route('**/rpc/admin_list_members*', (route) => json(route, [
            member(DOC, 'Doc', null, { is_admin: true, has_full_access: true }), member('m1', 'Active Placeholder', 'in_person_monthly'), member('m2', 'Free Placeholder', null),
          ]));
          if (tier) await p.addInitScript((t) => localStorage.setItem('docsfitness.simulatedMembership.v1', JSON.stringify({ tier: t, previewing: true })), tier);
        });
        await page.getByTestId('open-sidebar').click();
        await page.getByTestId('sidebar-trophy-case').click();
        const crew = page.getByTestId('trophy-case-badge-crew');
        await crew.waitFor();
        await page.waitForTimeout(500);
        return { page, held: await crew.evaluate(fill) && /ACTIVE/.test(await crew.innerText()), crew };
      };
      const manager = async () => {
        const own = await trophy(null);
        const { page } = own;
        await own.crew.evaluate((n) => n.scrollIntoView({ block: 'center' }));
        await shot(page, `admin-trophy-case-${size}`);
        await page.getByTestId('close-trophy-case').click();
        await page.getByTestId('sidebar-member-manager').click();
        const sections = page.locator('[data-testid^="member-group-"]');
        await sections.first().waitFor();
        const admin = (await page.getByTestId('member-group-admin').innerText()).split('\n').filter(Boolean);
        const out = {
          held: own.held, first: await sections.first().getAttribute('data-testid') === 'member-group-admin', admin: admin[0] === 'ADMIN' && admin[1] === '1' && admin[2] === 'Doc',
          notFree: !/\bDoc\b/.test(await page.getByTestId('member-group-free').innerText()),
          counts: /TOTAL MEMBERS: 2\b[\s\S]*THE CREW: 1\b[\s\S]*DOCKSIDE: 1\b/.test(await page.evaluate(() => document.body.innerText)),
        };
        await page.getByTestId('member-group-admin').evaluate((n) => n.scrollIntoView({ block: 'start' }));
        await shot(page, `admin-member-manager-${size}`);
        await page.getByTestId('member-row-Doc').click();
        out.card = await page.getByTestId('member-badge-crew').evaluate((n) => [...n.querySelectorAll('*')].some((el) => getComputedStyle(el).backgroundColor === 'rgb(229, 184, 11)'));
        await shot(page, `admin-member-card-${size}`);
        return out;
      };
      const asMember = async () => {
        const post = makePost('doc1', 5, { author_id: DOC, title: 'Hello', profiles: { display_name: 'Doc', avatar_url: null } });
        const page = await open(Object.assign(createBackend(), NONE, { posts: [post] }), MEMBER, viewport, access);
        await page.waitForTimeout(700);
        return { onPost: await page.getByTestId('post-card-doc1').evaluate(fill) };
      };
      const [m, previewed, seen] = await Promise.all([manager(), trophy('online_free').then((r) => r.held), asMember()]);
      return { ...m, previewed, ...seen };
    });

    // Doc gives a member badges from Member Manager and takes one back, and the
    // member then holds what is left exactly like earned ones.
    if (viewport.width < 1000) check(`grant-badge-${size}`, 'Doc grants a weekly badge, a LEGACY milestone, COW CHAMP and CREW from a picker of every badge, removes one, and the member holds the rest', async (open) => {
      const db = createBackend();
      db.badge_celebrations = [...ALL_BADGES];
      db.badge_grants = [{ user_id: MEMBER, badge_id: 'joker', period_key: '', granted_at: '2026-12-01T15:00:00Z', granted_by: null, profiles: { display_name: NAMES[MEMBER] } }];
      const page = await open(db, DOC, viewport, async (p, json) => {
        await p.route('**/rpc/admin_list_members*', (route) => json(route, [{
          id: MEMBER, display_name: NAMES[MEMBER], email: 'one@example.com', how_train: 'boathouse', in_person_plan: null, is_admin: false, created_at: '2026-12-28T15:00:00Z', founding_member: false,
          sub_status: null, sub_plan: null, sub_current_period_end: null, sub_trial_end: null, sub_cancel_at_period_end: false,
          group_chat_muted: false, legacy_starting_count: 0, pack_credits_remaining: 0, has_full_access: false,
        }]));
        await p.route('**/rest/v1/challenges*', (route) => json(route, [{ id: 'cow-now' }]));
      });
      await page.getByTestId('open-sidebar').click();
      await page.getByTestId('sidebar-member-manager').click();
      await page.getByTestId(`member-row-${NAMES[MEMBER]}`).click();
      const openPicker = async () => {
        await page.getByTestId('grant-badge').click();
        await page.getByTestId('pick-badge-crew').waitFor();
        await page.waitForTimeout(350);
      };
      await openPicker();
      const listed = await page.locator('[data-testid^="pick-badge-"]').count();
      const jokerHeld = /HAS IT/.test(await page.getByTestId('pick-badge-joker').innerText());
      const fits = await page.getByTestId('badge-picker').evaluate((n) => { const b = n.getBoundingClientRect(); return b.top >= 0 && b.bottom <= innerHeight; });
      await shot(page, `grant-badge-picker-${size}`);
      // X out grants nothing.
      await page.getByTestId('badge-picker-close').click();
      const grant = async (id, milestone, first) => {
        await openPicker();
        await page.getByTestId(`pick-badge-${id}`).click();
        if (milestone) await page.getByTestId(`pick-legacy-${milestone}`).click();
        if (first) {
          await page.waitForTimeout(350);
          await shot(page, `grant-badge-confirm-${size}`);
        }
        const before = db.badge_grants.length;
        await page.getByText('Grant', { exact: true }).click();
        await page.getByTestId(`member-badge-${id}${milestone ? `-${milestone}` : ''}`).waitFor();
        return db.badge_grants.length - before;
      };
      const added = [await grant('on_fire', 0, true), await grant('legacy', 250), await grant('cow_champ'), await grant('crew'), await grant('hundred_down')];
      const last = (id) => db.badge_grants.filter((g) => g.badge_id === id).pop();
      const week = await page.evaluate(() => { const d = new Date(); return String(new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7)).getTime()); });
      const keys = last('on_fire').period_key === week && last('legacy').period_key === '250' && last('cow_champ').period_key === 'cow-now' && last('crew').period_key === '';
      const forThem = db.badge_grants.slice(1).every((g) => g.user_id === MEMBER && g.granted_by === DOC);
      await page.getByTestId('member-badges').evaluate((n) => n.scrollIntoView({ block: 'start' }));
      await page.waitForTimeout(300);
      await shot(page, `grant-badge-member-${size}`);
      // Cancel keeps it, Remove takes only that one.
      await page.getByTestId('remove-badge-hundred_down').click();
      await page.getByText('Cancel', { exact: true }).click();
      const cancelKeeps = !!last('hundred_down');
      await page.getByTestId('remove-badge-hundred_down').click();
      await page.waitForTimeout(350);
      await shot(page, `grant-badge-remove-${size}`);
      await page.getByText('Remove', { exact: true }).click();
      await page.getByTestId('member-badge-hundred_down').waitFor({ state: 'detached' });
      const removed = !last('hundred_down') && db.badge_grants.length === 5;

      // The member: no plan, no classes, no logs.
      db.subscription = { plan: null, status: null };
      const member = await open(db, MEMBER, viewport);
      await member.getByTestId('open-sidebar').click();
      await member.getByTestId('sidebar-trophy-case').click();
      await member.getByTestId('trophy-case-badge-crew').waitFor();
      await member.waitForTimeout(600);
      const gold = async (id) => member.getByTestId(`trophy-case-badge-${id}`).evaluate((n) => [n, ...n.querySelectorAll('*')].map((el) => getComputedStyle(el).backgroundColor).includes('rgb(229, 184, 11)'));
      const holds = [];
      for (const id of ['on_fire', 'legacy', 'cow_champ', 'crew', 'joker', 'hundred_down', 'upstairs']) if (await gold(id)) holds.push(id);
      return {
        listed: listed === ALL_BADGES.length, jokerHeld, fits, added: added.join() === '1,1,1,1,1', keys, forThem, cancelKeeps, removed,
        holds: holds.join() === 'on_fire,legacy,cow_champ,crew,joker', milestone: /250/.test(await member.getByTestId('trophy-case-badge-legacy').innerText()),
        _: { listed, holds, added },
      };
    });

    // Doc starts a conversation from the pencil and finds it at the top of his
    // inbox on BACK. The sockets are closed here, so nothing arrives live.
    if (viewport.width < 1000) check(`inbox-new-${size}`, 'a conversation Doc starts is at the top of his inbox on BACK, and opening the inbox reads the list again, with nothing arriving live', async (open) => {
      const db = createBackend();
      const threads = { [MEMBER]: { member_id: MEMBER, admin_last_read_at: ago(1) } };
      const order = [];
      db.doc_messages = [docMessage('d1', MEMBER, 'An older question', 90)];
      const doc = await open(db, DOC, viewport, async (p, json) => {
        await p.route('**/rpc/admin_list_members*', (route) => json(route, [MEMBER, OTHER].map((id) => ({
          id, display_name: NAMES[id], email: `${id}@example.com`, is_admin: false, created_at: ago(9000),
        }))));
        await p.route('**/rest/v1/doc_threads*', (route) => {
          if (route.request().method() === 'POST') {
            const body = [].concat(route.request().postDataJSON())[0];
            // The first write, made on opening, is lost, so sending has to make the row.
            if (body.admin_last_read_at && body.member_id === OTHER && !threads[OTHER]) return json(route, { message: 'refused' }, 500);
            order.push(`row ${body.member_id === OTHER ? 'new' : 'old'}`);
            threads[body.member_id] = { ...body, ...threads[body.member_id] };
          }
          return json(route, []);
        });
        await p.route('**/rest/v1/doc_messages*', (route) => {
          if (route.request().method() === 'POST') order.push('message');
          return route.fallback();
        });
        // As doc_thread_summaries() does it: a conversation without a row is not found.
        await p.route('**/rpc/doc_thread_summaries*', (route) => json(route, Object.values(threads).flatMap((t) => {
          const last = db.doc_messages.filter((m) => m.member_id === t.member_id).pop();
          return last ? [{
            member_id: t.member_id, member_name: NAMES[t.member_id], member_avatar_url: null, last_message_id: last.id, last_text: last.body, last_has_voice: false,
            last_media_type: null, last_sender_id: last.sender_id, last_created_at: last.created_at, member_last_read_at: null, admin_last_read_at: t.admin_last_read_at || null,
          }] : [];
        }).sort((a, b) => b.last_created_at.localeCompare(a.last_created_at))));
      });
      doc.setDefaultTimeout(8000);
      const rows = () => doc.locator('[data-testid^="docs-inbox-thread-"]').evaluateAll((all) => all.map((n) => n.innerText.split('\n').filter(Boolean).join(' | ')));
      await doc.getByTestId('open-sidebar').click();
      await doc.getByTestId('sidebar-docs-inbox').click();
      await doc.getByTestId(`docs-inbox-thread-${MEMBER}`).waitFor();
      const before = await rows();
      await doc.getByTestId('docs-inbox-new-message').click();
      await doc.getByText(NAMES[OTHER], { exact: true }).last().click();
      await doc.getByTestId('docs-inbox-thread-back').waitFor();
      await doc.waitForTimeout(500);
      await shot(doc, `inbox-new-1-started-${size}`);
      await doc.locator('#message-draft-input').fill('Hey, checking in on your week');
      await doc.getByTestId('send-message-button').click();
      await doc.getByText('Hey, checking in on your week', { exact: true }).last().waitFor();
      await doc.waitForTimeout(400);
      await shot(doc, `inbox-new-2-sent-${size}`);
      await doc.getByTestId('docs-inbox-thread-back').click();
      await doc.waitForTimeout(300);
      const after = await rows();
      await shot(doc, `inbox-new-3-back-${size}`);
      // Something written while the inbox is shut is there on the next opening.
      await doc.getByTestId('close-docs-inbox').click();
      db.doc_messages.push(docMessage('d2', MEMBER, 'Written while it was shut', 0));
      await doc.getByTestId('sidebar-docs-inbox').click();
      await doc.waitForTimeout(700);
      const reopened = await rows();
      return {
        startsWithout: before.length === 1,
        newOnTop: after.length === 2 && after[0].includes(NAMES[OTHER]) && after[0].endsWith('Hey, checking in on your week'),
        rowBeforeMessage: order.indexOf('row new') > -1 && order.indexOf('row new') < order.indexOf('message'),
        freshOnOpen: reopened.length === 2 && reopened[0].endsWith('Written while it was shut'),
        _: { before, after, reopened, order },
      };
    });
  }

  // Android, in Chrome. A swipe has to scroll wherever the finger lands: on a
  // card, a video, a picture or the days along the top.
  for (const device of IPHONE ? [] : ['Galaxy S24', 'Pixel 7']) for (const standalone of [false, true]) {
    const kind = `${device.replace(' ', '-').toLowerCase()}-${standalone ? 'installed' : 'tab'}`;
    check(`android-scroll-${kind}`, 'a real swipe starting anywhere on a workout, COMMUNITY or THE DECK scrolls it down and back up, with the keyboard shell off', async (open) => {
      const week = scheduledWeek(0);
      Object.assign(week.scheduled_wods[2], { name: 'NYE Countdown', video_url: 'https://youtube.com/shorts/Cn5hq_s52QM', movements: Array.from({ length: 14 }, (_, i) => `${i + 1}. ${(i + 1) * 2} Swings`) });
      const posts = Array.from({ length: 8 }, (_, i) => ({ id: `p${i}`, author_id: OTHER, kind: 'text', category: 'General', title: `Post ${i}`, body: 'Morning crew', created_at: ago(90 + i), pinned: false, profiles: { display_name: NAMES[OTHER], avatar_url: null }, community_comments: [], community_reactions: [], ...(i % 3 === 0 && { media_url: 'https://x.supabase.co/storage/v1/object/public/community-media/a.jpg', media_type: 'image' }) }));
      const page = await open(Object.assign(createBackend(), { device, standalone, scheduled_weeks: [week], posts }), MEMBER, { width: 360, height: 780 }, startClock('2026-12-31T09:00:00'));
      await stubYoutube(page);
      const remind = page.getByText('REMIND ME LATER', { exact: true });
      if (await remind.isVisible()) await remind.click();
      const cdp = await page.context().newCDPSession(page);
      const size = await page.evaluate(() => ({ w: innerWidth, h: innerHeight }));
      const swipe = async (y, by) => {
        const touch = (type, dy) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: size.w / 2, y: y + dy }] });
        await touch('touchStart', 0);
        for (let i = 1; i <= 10; i++) { await touch('touchMove', (by * i) / 10); await page.waitForTimeout(16); }
        await touch('touchEnd');
        await page.waitForTimeout(250);
      };
      // The up and down scroll area on show, and where it is.
      const area = (to) => page.evaluate((top) => {
        const list = [...document.querySelectorAll('*')].find((n) => {
          const r = n.getBoundingClientRect();
          return /auto|scroll/.test(getComputedStyle(n).overflowY) && n.scrollHeight > n.clientHeight + 200 && r.left >= 0 && r.left < innerWidth && r.width > 200;
        });
        if (!list) return null;
        if (top != null) list.scrollTop = top;
        const r = list.getBoundingClientRect();
        return { at: Math.round(list.scrollTop), top: r.top, bottom: Math.min(r.bottom, innerHeight) };
      }, to);
      const stuck = {};
      const tryScreen = async (name) => {
        await page.waitForTimeout(600);
        const box = await area(0);
        const failed = [];
        for (const part of [0.1, 0.3, 0.5, 0.7, 0.9]) {
          const y = Math.round(box.top + (box.bottom - box.top) * part);
          await area(0);
          await swipe(y, -Math.min(200, y - 4));
          if ((await area()).at < 40) failed.push(`down ${part}`);
          await area(300);
          await swipe(y, Math.min(200, size.h - y - 4));
          if ((await area()).at > 265) failed.push(`up ${part}`);
        }
        stuck[name] = failed.join();
        await area(0);
        await swipe(Math.round((box.top + box.bottom) / 2), -200);
        await shot(page, `android-scroll-${name}-${kind}`);
      };
      await tryScreen('community');
      await page.getByRole('tab', { name: 'YOUR WORKOUTS' }).click();
      await page.getByTestId('this-week-row-thu').click();
      await page.getByTestId('week-day-detail-wod-title').waitFor();
      await tryScreen('workout');
      await page.getByRole('tab', { name: /THE DECK/ }).click();
      await page.getByText('BROWSE DECK', { exact: true }).click();
      await tryScreen('deck');
      const shell = await page.evaluate(() => document.documentElement.hasAttribute('data-keyboard-shell'));
      return { community: stuck.community === '', workout: stuck.workout === '', deck: stuck.deck === '', shellOff: !shell, _: stuck };
    });
  }

  for (const [size, viewport] of SIZES) {
    const LONG = 'Maximiliana Featherstonehaugh Cholmondeley';
    const FIRE = '\u{1F525}';
    const crew = [['r1', 'Casey Long'], ['r2', 'Dana Hill'], ['r3', 'Sam Ortiz'], ['r4', 'Riley Park'], ['r5', 'Jo Kim']];
    // The lowest minutes is the newest. Listed oldest first, so the order on screen is the app's own.
    const by = ([id, name], emoji, minutes) => ({ emoji, author_id: id, created_at: new Date(new Date(TEST_MONDAY) - minutes * 60000).toISOString(), profiles: { display_name: name } });
    const reactorsDb = () => Object.assign(createBackend(), {
      posts: [
        makePost('five', 10, { community_reactions: [...crew.map((m, i) => by(m, i % 2 ? FIRE : HEART, 50 - i * 10)), by(crew[4], FIRE, 5)],
          community_comments: [{ id: 'c1', body: 'Great one', created_at: ago(5), author_id: OTHER, media_url: null, edited_at: null, parent_comment_id: null, profiles: { display_name: NAMES[OTHER] }, community_comment_reactions: [by(crew[0], HEART, 3)] }] }),
        makePost('two', 20, { community_reactions: [by(crew[0], HEART, 9), by(crew[1], HEART, 4)] }),
        makePost('one', 30, { community_reactions: [by(crew[2], HEART, 9)] }),
        makePost('none', 40),
        makePost('long', 50, { community_reactions: [by(crew[0], HEART, 9), by(['r6', LONG], HEART, 4), by(['r7', LONG + ' Two'], HEART, 3)] }),
      ],
    });
    const writes = (db) => (db.reactionCalls || []).filter((m) => m !== 'GET').length;
    const people = (page) => page.getByTestId('reactions-sheet-list').evaluate((n) => [...n.querySelectorAll('[data-testid^="reactions-person-"]')].map((p) => p.dataset.testid.slice(17)).join());

    check(`reactors-line-${size}`, 'each post says who reacted, on one line, and a used reaction opens the list without reacting', async (open) => {
      const db = reactorsDb();
      const page = await open(db, MEMBER, viewport);
      const line = (id) => page.getByTestId(`reacted-line-${id}`);
      await line('five').waitFor();
      const text = Object.fromEntries(await Promise.all(['five', 'two', 'one', 'long'].map(async (id) => [id, await line(id).evaluate((n) => n.textContent)])));
      const noLine = (await line('none').count()) === 0;
      await line('five').scrollIntoViewIfNeeded();
      await shot(page, `reactors-feed-5-${size}`);
      await page.getByTestId('post-card-two').scrollIntoViewIfNeeded();
      await page.getByTestId('post-card-none').scrollIntoViewIfNeeded();
      await shot(page, `reactors-feed-2-and-1-${size}`);
      await line('long').scrollIntoViewIfNeeded();
      const longFits = await line('long').evaluate((n) => {
        const card = n.parentElement.getBoundingClientRect();
        const r = n.getBoundingClientRect();
        const end = n.lastElementChild.getBoundingClientRect();
        return r.height < 32 && r.right <= card.right - 10 && end.right <= r.right + 1 && n.firstElementChild.scrollWidth > n.firstElementChild.clientWidth;
      });
      await shot(page, `reactors-feed-long-${size}`);
      const loads = db.feedLoads;
      await page.getByTestId(`post-card-reaction-five-${HEART}`).click();
      await page.getByTestId('reactions-sheet').waitFor();
      const hearts = await people(page);
      await shot(page, `reactors-sheet-${size}`);
      await page.getByTestId(`reactions-tab-${FIRE}`).click();
      const fires = await people(page);
      await page.waitForTimeout(400);
      const reactedByAccident = writes(db);
      await page.getByTestId('reactions-sheet-close').click();
      const feedStill = (await page.getByTestId('post-detail-comment-input-field').count()) === 0;
      await line('five').click();
      const all = await people(page);
      const noButton = (await page.getByTestId('reactions-toggle-mine').count()) === 0;
      await shot(page, `reactors-sheet-all-${size}`);
      await page.getByTestId('reactions-sheet-backdrop').click({ position: { x: 20, y: 20 } });
      const closed = (await page.getByTestId('reactions-sheet').count()) === 0;
      return {
        one: text.one === 'Sam Ortiz', two: text.two === 'Dana Hill and Casey Long', five: text.five === 'Jo Kim, Riley Park and 3 others', long: text.long.endsWith(' and 1 other'), longFits, noLine,
        hearts: hearts === 'r5,r3,r1', fires: fires === 'r5,r4,r2', all: all === 'r5,r4,r3,r2,r1', noButton, noReaction: reactedByAccident === 0, feedStill, closed, noExtraLoads: db.feedLoads === loads, _: text,
      };
    });

    check(`reactors-add-${size}`, 'ADD YOURS and REMOVE YOURS work from the list, an unused reaction still reacts with one tap, on posts and comments', async (open) => {
      const db = reactorsDb();
      const page = await open(db, MEMBER, viewport);
      await page.getByTestId(`post-card-reaction-two-${HEART}`).click();
      const button = page.getByTestId('reactions-toggle-mine');
      const before = await button.innerText();
      await button.click();
      await page.getByText('REMOVE YOURS').waitFor();
      const added = await people(page);
      await shot(page, `reactors-added-${size}`);
      const lineAdded = await page.getByTestId('reacted-line-two').evaluate((n) => n.textContent);
      await button.click();
      await page.getByText('ADD YOURS').waitFor();
      const removed = await people(page);
      await page.getByTestId('reactions-sheet-close').click();
      const afterSheet = writes(db);
      await page.getByTestId(`post-card-reaction-none-${FIRE}`).click();
      await page.getByTestId('reacted-line-none').waitFor();
      const oneTap = writes(db) === afterSheet + 1 && (await page.getByTestId('reactions-sheet').count()) === 0;

      await page.getByTestId('post-card-five').click({ position: { x: 120, y: 75 } });
      await page.getByTestId(`post-detail-reaction-${HEART}`).waitFor();
      await shot(page, `reactors-detail-${size}`);
      const inPost = page.getByTestId('reacted-line-five').last();
      const detailLine = await inPost.evaluate((n) => n.textContent);
      const quiet = writes(db);
      await page.getByTestId(`post-detail-reaction-${HEART}`).click();
      const detailSheet = await people(page);
      await page.getByTestId('reactions-sheet-close').click();
      await page.getByTestId(`comment-reaction-c1-${HEART}`).click();
      const commentSheet = await people(page);
      const noReaction = writes(db) === quiet;
      await shot(page, `reactors-comment-sheet-${size}`);
      await button.click();
      await page.getByText('REMOVE YOURS').waitFor();
      const commentAdded = await people(page);
      await page.getByTestId('reactions-sheet-close').click();
      const count = await page.getByTestId(`comment-reaction-c1-${HEART}`).innerText();
      await page.getByTestId(`comment-reaction-c1-${FIRE}`).click();
      await page.waitForFunction((id) => /1/.test(document.querySelector(`[data-testid="${id}"]`).textContent), `comment-reaction-c1-${FIRE}`);
      return {
        before: before === 'ADD YOURS', added: added === `${MEMBER},r2,r1`, lineAdded: lineAdded === 'Test Member, Dana Hill and 1 other', removed: removed === 'r2,r1', oneTap,
        detailLine: detailLine === 'Jo Kim, Riley Park and 3 others', detailSheet: detailSheet === 'r5,r3,r1', commentSheet: commentSheet === 'r1', noReaction, commentAdded: commentAdded === `${MEMBER},r1`, count: count.includes('2'),
      };
    });
  }

  for (const [size, viewport] of SIZES) {
    const LONG = 'Alexandra Montgomery';
    const week = String(weekday(0).getTime());
    const grant = (name, badge_id, period_key = '') => ({ user_id: name === 'Test Member' ? MEMBER : OTHER, badge_id, period_key, granted_at: ago(900), granted_by: DOC, profiles: { display_name: name } });
    const ORDER = ['crew', 'founding_50', 'og', 'horizon', 'day_one_doug', 'hundred_down', 'joker', 'cow_champ', 'legacy', 'on_fire', 'cow_killer', 'the_regular', 'upstairs'];
    const all = (name) => ORDER.map((id) => grant(name, id, id === 'legacy' ? '250' : id === 'cow_champ' ? 'a' : ['on_fire', 'cow_killer', 'the_regular', 'upstairs'].includes(id) ? week : ''));
    const bubbleDb = () => Object.assign(createBackend(), {
      badge_grants: [...all('Other Member'), ...all(LONG), grant('Test Member', 'joker'), grant('Test Member', 'horizon')],
      group_chat_messages: [chatMessage('g1', OTHER, 'See you at 9:30', 20)],
      posts: [
        makePost('mine', 5, { author_id: MEMBER, profiles: { display_name: 'Test Member', avatar_url: null } }),
        makePost('full', 10, { community_comments: [{ id: 'c1', body: 'Great one', created_at: ago(5), author_id: OTHER, media_url: null, edited_at: null, parent_comment_id: null, profiles: { display_name: NAMES[OTHER] }, community_comment_reactions: [] }] }),
        makePost('edge', 15, { profiles: { display_name: LONG, avatar_url: null } }),
        ...[1, 2, 3, 4, 5, 6].map((n) => makePost(`p${n}`, 20 + n)),
      ],
    });
    const bubbleOf = (page) => page.getByTestId('badge-bubble');
    const isOpen = async (page) => { await page.waitForTimeout(250); return (await bubbleOf(page).count()) === 1; };
    const postOpen = async (page) => (await page.getByTestId('post-detail-comment-input').count()) > 0;
    const rowIn = (page, id) => page.getByTestId(`post-card-${id}`).getByTestId('author-badges');
    // To `y` from the top, and still before the tap, because a scroll closes the bubble.
    const bring = async (row, y) => {
      await row.evaluate((n, to) => {
        let box = n.parentElement;
        while (!(box.scrollHeight > box.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
        box.scrollTop += n.getBoundingClientRect().top - to;
      }, y);
      await row.page().waitForTimeout(250);
    };
    const facts = (page, row) => row.evaluate((n) => {
      const b = document.querySelector('[data-testid="badge-bubble"]').getBoundingClientRect();
      const p = document.querySelector('[data-testid="badge-bubble-pointer"]').getBoundingClientRect();
      const r = n.getBoundingClientRect();
      const names = [...document.querySelectorAll('[data-testid^="badge-bubble-"]')].map((x) => x.dataset.testid.slice(13)).filter((x) => x !== 'pointer').join();
      const middle = (p.left + p.right) / 2;
      return {
        names, onScreen: b.left >= 0 && b.top >= 0 && b.right <= innerWidth && b.bottom <= innerHeight, small: b.height < innerHeight * 0.5,
        above: b.bottom <= r.top + 9, below: b.top >= r.bottom - 9, points: middle >= r.left && middle <= r.right, rowRight: r.right, box: [b.left, b.top, b.right, b.bottom].map(Math.round),
      };
    });

    check(`badge-bubble-open-${size}`, 'tapping a badge row lists every badge in Trophy Case order, on screen and pointing at the row, and nothing else opens', async (open) => {
      const db = bubbleDb();
      const page = await open(db, MEMBER, viewport);
      const row = rowIn(page, 'full');
      await row.waitFor();
      const loads = db.feedLoads;
      await bring(row, viewport.height * 0.6);
      await shot(page, `bubble-row-${size}`);
      const plus = await row.innerText();
      const rowHeight = await row.evaluate((n) => n.parentElement.getBoundingClientRect().height);
      await row.getByText(/^\+\d+$/).tap();
      const a = await isOpen(page) && await facts(page, row);
      await shot(page, `bubble-above-${size}`);
      const noPost = !(await postOpen(page));
      await row.tap();
      const rowCloses = !(await isOpen(page));
      await row.click();
      await isOpen(page);
      await row.click();
      const mouseCloses = !(await isOpen(page));

      const edge = rowIn(page, 'edge');
      await bring(edge, viewport.height * 0.6);
      await edge.tap();
      const e = await isOpen(page) && await facts(page, edge);
      await shot(page, `bubble-edge-${size}`);
      await page.getByTestId('post-card-edge').tap({ position: { x: 60, y: 80 } });
      const outsideOnlyCloses = !(await isOpen(page)) && !(await postOpen(page));
      await bring(edge, 130);
      await edge.tap();
      const b = await isOpen(page) && await facts(page, edge);
      await shot(page, `bubble-below-${size}`);
      await edge.evaluate((n) => {
        let box = n.parentElement;
        while (!(box.scrollHeight > box.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
        box.scrollTop += 20;
      });
      const scrollCloses = !(await isOpen(page));
      await page.getByTestId('post-card-full').getByText('Other Member', { exact: true }).tap();
      const nameOpensPost = await page.getByTestId('post-detail-comment-input').waitFor({ timeout: 5000 }).then(() => true, () => false);
      const want = ORDER.join();
      return {
        plus: plus.endsWith('+9'), rowHeight: rowHeight < 30, names: a.names === want, above: a.above && a.onScreen && a.small && a.points, noPost, rowCloses, mouseCloses,
        edge: e.names === want && e.above && e.onScreen && e.points, outsideOnlyCloses, below: b.below && b.onScreen && b.points, scrollCloses, nameOpensPost, noQueries: db.feedLoads === loads, _: { plus, rowHeight, a, e, b },
      };
    });

    check(`badge-bubble-detail-${size}`, 'a badge in the bubble opens its own sheet, with SHARE only on your own, from the feed, a post, a comment, the group chat and the crew banner', async (open) => {
      const page = await open(bubbleDb(), MEMBER, viewport);
      const close = async () => { await page.getByTestId('badge-detail-close').tap(); await page.waitForTimeout(200); };
      const pick = async (row, id) => {
        await row.tap();
        await page.getByTestId(`badge-bubble-${id}`).tap();
        await page.getByTestId('badge-detail-close').waitFor();
        await page.waitForTimeout(200);
        const share = await page.getByTestId('badge-detail-share').count();
        return { share, bubbleGone: (await bubbleOf(page).count()) === 0 };
      };
      const row = rowIn(page, 'full');
      await row.waitFor();
      await bring(row, viewport.height * 0.6);
      const theirs = await pick(row, 'legacy');
      await shot(page, `bubble-detail-${size}`);
      await close();
      const feedStill = !(await postOpen(page));
      await bring(rowIn(page, 'mine'), viewport.height * 0.6);
      const mine = await pick(rowIn(page, 'mine'), 'horizon');
      await shot(page, `bubble-detail-mine-${size}`);
      await close();
      await bring(page.getByTestId('crew-card'), 150);
      const banner = await pick(page.getByTestId('crew-card').getByTestId('author-badges'), 'joker');
      await close();
      await page.getByTestId('post-card-full').getByText('Other Member', { exact: true }).tap();
      await page.getByTestId('post-detail-comment-input').waitFor();
      await page.waitForTimeout(600);
      const inPost = page.getByTestId('author-badges');
      const comment = page.locator('#post-detail-comment-c1').getByTestId('author-badges');
      await comment.tap();
      const c = await isOpen(page) && await facts(page, comment);
      await shot(page, `bubble-comment-${size}`);
      await page.getByTestId('badge-bubble-upstairs').tap();
      await page.getByTestId('badge-detail-close').waitFor();
      const commentShare = await page.getByTestId('badge-detail-share').count();
      await close();
      const stillInPost = await postOpen(page);
      const postRow = inPost.nth((await inPost.count()) - 2);
      const p = await pick(postRow, 'crew');
      await close();
      await page.getByTestId('close-post-detail').tap().catch(() => page.getByText('BACK', { exact: true }).last().tap());
      await page.waitForTimeout(400);
      await page.getByTestId('open-group-chat').tap();
      const chat = page.getByTestId('group-chat-message-g1').getByTestId('author-badges');
      await chat.waitFor();
      await page.waitForTimeout(900);
      await chat.tap();
      const g = await isOpen(page) && await facts(page, chat);
      await shot(page, `bubble-chat-${size}`);
      await page.getByTestId('badge-bubble-og').tap();
      await page.getByTestId('badge-detail-close').waitFor();
      const chatShare = await page.getByTestId('badge-detail-share').count();
      return {
        theirs: theirs.share === 0 && theirs.bubbleGone, feedStill, mine: mine.share === 1, banner: banner.share === 1, comment: c.onScreen && c.points && commentShare === 0, stillInPost,
        post: p.share === 0, chat: g.onScreen && g.points && chatShare === 0, _: { c, g },
      };
    });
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
    const browser = IPHONE
      ? await playwright().webkit.launch()
      : await playwright().chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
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
