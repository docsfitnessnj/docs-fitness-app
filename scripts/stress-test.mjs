#!/usr/bin/env node
// DAY ONE STRESS TEST. Plays many members at once against the live app,
// using only the public key the app already ships and existing test accounts.
//
//   node scripts/stress-test.mjs             the full test (about 12 minutes)
//   node scripts/stress-test.mjs --small     10 people for 30 seconds, to try it
//   node scripts/stress-test.mjs --cleanup   remove what an interrupted run left
//
// Needs Node 22 or newer. Passwords are typed in, never shown and never saved.
// When STRESS_LOGINS is set (GitHub Actions) nothing is asked: it holds one
// login per line, an email, then a space or comma, then its password. Those
// runs name accounts by line number, because anybody can read the log.
//
// What it never does: sign anybody up, use an admin account, touch Stripe,
// book or cancel a class (every booking emails the owner, even in EMAIL TEST
// MODE), comment on somebody else's post (that sends a notification), or
// delete anything that is not in its own ledger.
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import readline from 'node:readline';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SMALL = process.argv.includes('--small');
const CLEANUP_ONLY = process.argv.includes('--cleanup');
const LEDGER = path.join(HERE, 'stress-ledger.json');
const RESULTS = path.join(HERE, 'stress-results.json');

const appClient = fs.readFileSync(path.join(HERE, '../src/lib/supabaseClient.ts'), 'utf8');
const URL_BASE = process.env.STRESS_URL || appClient.match(/https:\/\/[a-z]+\.supabase\.co/)[0];
const KEY = appClient.match(/sb_publishable_[A-Za-z0-9_-]+/)[0];

const STEPS = SMALL
  ? [{ people: 10, seconds: 30 }]
  : [{ people: 100, seconds: 120 }, { people: 300, seconds: 180 }, { people: 1000, seconds: 300 }];
const ARRIVE_SECONDS = SMALL ? 5 : 40; // people in a step arrive over this long
const THINK_MS = [6000, 18000]; // reading time between taps
const TIMEOUT_MS = 20000;
const MAX_FAILED = 0.05;
const MAX_MEDIAN_MS = 3000;
const CAPS = { post: 12, comment: 80, chat: 24 }; // totals for the whole test
const NOTE = 'Load test, please ignore. This is removed when the test ends.';

if (Number(process.versions.node.split('.')[0]) < 22) {
  console.error(`This needs Node 22 or newer. You have ${process.versions.node}. Get it at nodejs.org`);
  process.exit(1);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const between = ([a, b]) => a + Math.random() * (b - a);

// ---------- measuring ----------
let step = 'setup';
let running = true;
let stopReason = null;
const samples = []; // {t, step, action, req, ms, ttfb, ok, why, bytes}
const actions = []; // {step, action, ms, ok}: a whole tap, every request in it
const live = { open: 0, peak: 0, refused: {}, whyRefused: [], joins: {}, dropped: {}, joinMs: [], chat: [], perStep: {} };
const timeline = [];
const bump = (o, k) => { o[k] = (o[k] || 0) + 1; };
const pct = (list, p) => {
  if (!list.length) return null;
  const s = [...list].sort((a, b) => a - b);
  return Math.round(s[Math.min(s.length - 1, Math.floor(s.length * p))]);
};

async function call(action, req, token, pathAndQuery, opts = {}) {
  const t = performance.now();
  let ttfb = null, ok = false, why = null, data = null, bytes = 0;
  try {
    const res = await fetch(URL_BASE + pathAndQuery, {
      method: opts.method || (opts.body ? 'POST' : 'GET'),
      headers: { apikey: KEY, Authorization: `Bearer ${token || KEY}`, 'Content-Type': 'application/json', ...opts.headers },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    ttfb = performance.now() - t;
    const text = await res.text();
    bytes = text.length;
    ok = res.ok;
    try { data = text ? JSON.parse(text) : null; } catch { data = null; }
    if (!ok) why = `${res.status} ${data?.code || data?.error_code || ''} ${String(data?.message || data?.msg || text).slice(0, 90)}`.trim();
  } catch (e) {
    why = e.name === 'TimeoutError' ? `no answer in ${TIMEOUT_MS / 1000}s` : `network: ${e.cause?.code || e.message}`;
  }
  samples.push({ t: Date.now(), step, action, req, ms: performance.now() - t, ttfb, ok, why, bytes });
  return { ok, data, why };
}
const rest = (action, m, table, query, opts) => call(action, table, m.token, `/rest/v1/${table}?${query}`, opts);
const rpc = (action, m, fn, body = {}) => call(action, `rpc ${fn}`, m.token, `/rest/v1/rpc/${fn}`, { body });
const enc = encodeURIComponent;

// ---------- the same requests the app makes ----------
const COMMENTS = 'id,body,created_at,author_id,media_url,edited_at,parent_comment_id,profiles(display_name,avatar_url),community_comment_reactions(emoji,author_id)';
const POSTS = `id,title,body,category,kind,media_url,media_type,workout_title,workout_notes,workout_results_line,is_pb,pinned,is_weekly_release,linked_workout_day_key,created_at,edited_at,author_id,profiles(display_name,avatar_url),community_comments(${COMMENTS}),community_reactions(emoji,author_id)`;
const CHAT = 'id,sender_id,body,media_url,media_type,thumbnail_url,media_width,media_height,created_at,edited_at,deleted,profiles(display_name,avatar_url),group_chat_cheers(member_id,emoji)';
const ATTEMPT = 'id,rounds,reps,time_taken,kettlebell_kg,notes,media_url,media_type,is_pb,edited_at,completed_at';
const WEEKS = 'id,week_start_date,release_at,released_at,scheduled_wods(id,day_of_week,name,format,format_description,movements,video_url,notes,numbered_list),scheduled_cows(id,name,video_url,scoring_type,kettlebells,the_work,the_catch,finish_note)';
const COUNT = { method: 'HEAD', headers: { Prefer: 'count=exact' } };

const feed = (a, m) => rest(a, m, 'community_posts', `select=${enc(POSTS)}&order=created_at.desc`);
const schedule = (a, m) => [
  rpc(a, m, 'ensure_class_sessions'),
  rpc(a, m, 'class_sessions_with_availability'),
  rest(a, m, 'class_bookings', `select=${enc('id,session_id,payment_method,class_sessions(start_at)')}&status=eq.booked&user_id=eq.${m.id}`),
];
const workouts = (a, m) => [
  rest(a, m, 'scheduled_weeks', `select=${enc(WEEKS)}&order=week_start_date.asc`),
  rpc(a, m, 'next_scheduled_release_at'), rpc(a, m, 'scheduled_wod_names'), rpc(a, m, 'scheduled_cow_names'),
];
const board = (a, m) => rest(a, m, 'challenge_entries', `select=${enc('id,user_id,challenge_title,kettlebell_kg,rounds,reps,time_taken,level,team,is_pb,created_at,edited_at,profiles(display_name,how_train)')}&order=created_at.asc`);
const chatPage = (a, m) => rest(a, m, 'group_chat_messages', `select=${enc(CHAT)}&deleted=eq.false&order=created_at.desc&limit=30`);

const openApp = (m, a = 'Open the app') => Promise.all([
  rest(a, m, 'profiles', `select=display_name,instagram_handle,favorite_quote,avatar_url,how_train,is_admin,show_tomorrows_workout,tour_completed_at,newsletter_opt_in,weekly_email_opt_in,has_used_trial,push_prefs&id=eq.${m.id}`),
  rest(a, m, 'profiles', `select=is_admin&id=eq.${m.id}`),
  rest(a, m, 'profiles', `select=legacy_starting_count&id=eq.${m.id}`),
  rest(a, m, 'profiles', 'select=id,display_name,avatar_url&order=id'),
  rest(a, m, 'subscriptions', `select=status,plan,current_period_end,trial_end,cancel_at_period_end,stripe_customer_id,is_switchover&user_id=eq.${m.id}`),
  rest(a, m, 'class_packs', `select=credits_remaining,expires_at&user_id=eq.${m.id}`),
  rest(a, m, 'badge_grants', `select=${enc('user_id,badge_id,period_key,granted_at,profiles!user_id(display_name)')}`),
  rest(a, m, 'badge_celebrations', `select=badge_id&user_id=eq.${m.id}`),
  rest(a, m, 'founding_fifty_members', `select=id,joined_at&id=eq.${m.id}`),
  rest(a, m, 'founding_fifty_members', `select=${enc('id,joined_at,profiles(display_name)')}&order=joined_at.asc`),
  rest(a, m, 'founding_fifty_settings', 'select=starts_at,ends_at,enabled&id=eq.1'),
  rest(a, m, 'notifications', `select=id,type,title,body,url,created_at,read_at&user_id=eq.${m.id}&order=created_at.desc`),
  rest(a, m, 'announcements', 'select=id,title,message,urgent&order=created_at.desc&limit=20'),
  rest(a, m, 'announcement_dismissals', `select=announcement_id&user_id=eq.${m.id}`),
  rest(a, m, 'wod_completions', `select=day_key,workout_title,date_label,workout_timestamp,${ATTEMPT}&user_id=eq.${m.id}`),
  rest(a, m, 'deck_completions', `select=card_id,${ATTEMPT}&user_id=eq.${m.id}`),
  rest(a, m, 'class_bookings', 'select=id', COUNT),
  rest(a, m, 'in_person_purchases', 'select=id&plan=eq.drop_in', COUNT),
  rest(a, m, 'doc_threads', `select=member_last_read_at&member_id=eq.${m.id}`),
  rest(a, m, 'doc_messages', `select=id&member_id=eq.${m.id}&sender_id=neq.${m.id}`, COUNT),
  rest(a, m, 'group_chat_reads', `select=last_read_at&member_id=eq.${m.id}`),
  rest(a, m, 'group_chat_messages', `select=id&deleted=eq.false&sender_id=neq.${m.id}`, COUNT),
  rpc(a, m, 'stories_feed'), feed(a, m), board(a, m), chatPage(a, m), ...schedule(a, m), ...workouts(a, m),
]);

// ---------- ledger: written before the row is, so nothing can be lost ----------
let ledger = { posts: [], comments: [], chat: [] };
const saveLedger = () => fs.writeFileSync(LEDGER, JSON.stringify(ledger, null, 1));
const used = { post: 0, comment: 0, chat: 0 };
const NO_ROW = { Prefer: 'return=minimal' };

async function createPost(m, a = 'Create a post') {
  const row = { id: randomUUID(), author: m.id };
  ledger.posts.push(row); saveLedger();
  const r = await rest(a, m, 'community_posts', '', { body: { id: row.id, author_id: m.id, title: 'Load test', body: NOTE, kind: 'text' }, headers: NO_ROW });
  row.ready = r.ok;
  await feed(a, m);
  return r;
}
async function createComment(m) {
  const mine = ledger.posts.filter((p) => p.author === m.id && p.ready);
  if (!mine.length) return false;
  const post = pick(mine), id = randomUUID();
  ledger.comments.push({ id, author: m.id }); saveLedger();
  await rest('Comment', m, 'community_comments', '', { body: { id, post_id: post.id, author_id: m.id, body: NOTE }, headers: NO_ROW });
  await rest('Comment', m, 'community_comments', `select=${enc(COMMENTS)}&post_id=eq.${post.id}`);
}
const inUse = new Set();
let EMOJIS = [];
async function react(m) {
  const post = pick(ledger.posts.filter((p) => p.ready));
  if (!post || !EMOJIS.length) return false;
  const emoji = pick(EMOJIS), k = `${post.id}${m.id}${emoji}`;
  if (inUse.has(k)) return false;
  inUse.add(k);
  await rest('React', m, 'community_reactions', '', { body: { post_id: post.id, author_id: m.id, emoji }, headers: NO_ROW });
  await feed('React', m);
  await rest('React', m, 'community_reactions', `post_id=eq.${post.id}&author_id=eq.${m.id}&emoji=eq.${enc(emoji)}`, { method: 'DELETE' });
  inUse.delete(k);
}
const sentChat = new Map();
async function sendChat(m) {
  const id = randomUUID();
  ledger.chat.push({ id, author: m.id }); saveLedger();
  const watchers = [...sockets].filter((s) => s.unreadReady).length;
  sentChat.set(id, { at: performance.now(), watchers, step, waits: [] });
  await rest('Send a chat message', m, 'group_chat_messages', '', { body: { id, sender_id: m.id, body: NOTE }, headers: NO_ROW });
}

// A refused socket does not say why. This asks once more and reads the answer.
let probes = 0;
function whyRefused() {
  if (probes++ >= 3) return;
  const u = new URL(`${URL_BASE}/realtime/v1/websocket?apikey=${KEY}&vsn=1.0.0`);
  const q = (u.protocol === 'https:' ? https : http).request(u, { headers: { Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': Buffer.from(randomUUID().slice(0, 16)).toString('base64') }, timeout: 10000 });
  const note = (text) => { live.whyRefused.push({ step, open: live.open, text }); q.destroy(); };
  q.on('response', (r) => { let b = ''; r.on('data', (d) => { b += d; }); r.on('end', () => note(`${r.statusCode} ${b.slice(0, 200)}`)); });
  q.on('upgrade', (r, sock) => { sock.destroy(); note('accepted on a second try'); });
  q.on('error', (e) => note(e.message)); q.on('timeout', () => note('no answer in 10s'));
  q.end();
}

// ---------- realtime: one connection per person, the app's own channels ----------
const sockets = new Set();
class Live {
  constructor(m) {
    this.m = m; this.ref = 0; this.waiting = new Map(); this.unreadReady = false; this.closed = false;
    const t = performance.now();
    this.ready = new Promise((done) => {
      const ws = new WebSocket(`${URL_BASE.replace(/^http/, 'ws')}/realtime/v1/websocket?apikey=${KEY}&vsn=1.0.0`);
      this.ws = ws;
      const timer = setTimeout(() => ws.readyState !== 1 && (bump(live.refused, 'no answer in 20s'), (this.failed = true), ws.close(), done(false)), TIMEOUT_MS);
      ws.onopen = () => {
        clearTimeout(timer); this.opened = true; sockets.add(this);
        live.open++; live.peak = Math.max(live.peak, live.open);
        live.joinMs.push({ step, ms: performance.now() - t, what: 'connect' });
        this.beat = setInterval(() => this.send('phoenix', 'heartbeat', {}), 25000);
        const id = randomUUID().slice(0, 8);
        const on = (event, table, filter) => ({ event, schema: 'public', table, ...(filter && { filter }) });
        this.join(`notifications-live-${m.id}-${id}`, [on('*', 'notifications', `user_id=eq.${m.id}`)]);
        this.join(`doc-thread-my-unread-${m.id}`, [on('INSERT', 'doc_messages', `member_id=eq.${m.id}`)]);
        this.join(`stories-changes-${id}`, [on('*', 'stories')]);
        this.join(`group-chat-unread-${id}`, [on('INSERT', 'group_chat_messages')], () => { this.unreadReady = true; });
        done(true);
      };
      ws.onmessage = (e) => this.got(JSON.parse(e.data));
      ws.onerror = (e) => { if (!this.opened && !this.failed) { clearTimeout(timer); this.failed = true; bump(live.refused, String(e.message || e.error?.message || 'refused').slice(0, 90)); whyRefused(); done(false); } };
      ws.onclose = (e) => {
        clearInterval(this.beat);
        if (this.opened) { live.open--; sockets.delete(this); if (!this.closed) bump(live.dropped, `${e.code} ${e.reason}`.trim()); }
      };
    });
  }
  send(topic, event, payload) {
    const ref = String(++this.ref);
    if (this.ws.readyState === 1) this.ws.send(JSON.stringify({ topic, event, payload, ref, join_ref: ref }));
    return ref;
  }
  join(name, changes, onOk, presenceKey = '') {
    const ref = this.send(`realtime:${name}`, 'phx_join', {
      config: { broadcast: { ack: false, self: false }, presence: { key: presenceKey, enabled: !!presenceKey }, postgres_changes: changes, private: false },
      access_token: this.m.token,
    });
    this.waiting.set(ref, { at: performance.now(), onOk });
  }
  openChat() {
    if (!this.opened || this.inChat) return;
    this.inChat = true;
    const id = randomUUID().slice(0, 8);
    const on = (event, table, filter) => ({ event, schema: 'public', table, ...(filter && { filter }) });
    this.join(`group-chat-messages-live-${id}`, [on('INSERT', 'group_chat_messages'), on('UPDATE', 'group_chat_messages'), on('INSERT', 'group_chat_cheers'), on('DELETE', 'group_chat_cheers')]);
    this.join(`group-chat-mute-${this.m.id}-${id}`, [on('UPDATE', 'profiles', `id=eq.${this.m.id}`)]);
    this.join('group-chat-presence', [], () => this.send('realtime:group-chat-presence', 'presence', { type: 'presence', event: 'track', payload: { userId: this.m.id, at: Date.now() } }), `${this.m.id}-${id}`);
  }
  got(msg) {
    if (msg.event === 'phx_reply' && this.waiting.has(msg.ref)) {
      const w = this.waiting.get(msg.ref); this.waiting.delete(msg.ref);
      const good = msg.payload.status === 'ok';
      bump(live.joins, good ? 'ok' : `error: ${JSON.stringify(msg.payload.response).slice(0, 120)}`);
      if (good) { live.joinMs.push({ step, ms: performance.now() - w.at, what: 'channel' }); w.onOk?.(); }
    } else if (msg.event === 'system' && msg.payload?.status === 'error') {
      bump(live.joins, `system error: ${String(msg.payload.message).slice(0, 120)}`);
    } else if (msg.event === 'postgres_changes' && msg.topic.includes('group-chat-unread')) {
      const s = sentChat.get(msg.payload?.data?.record?.id);
      if (s) s.waits.push(performance.now() - s.at);
    }
  }
  close() { this.closed = true; clearInterval(this.beat); try { this.ws.close(); } catch {} }
}

// ---------- one person ----------
const MENU = [
  [22, 'Load the Community feed', (m) => feed('Load the Community feed', m)],
  [16, 'Open YOUR WORKOUTS', (m) => Promise.all(workouts('Open YOUR WORKOUTS', m))],
  [13, "Open DOC'S COWS", (m) => board("Open DOC'S COWS", m)],
  [12, 'View the schedule', (m) => Promise.all(schedule('View the schedule', m))],
  [14, 'Open the group chat', async (m, s) => { if (!m.chat) return false; s?.openChat(); await chatPage('Open the group chat', m); }],
  [6, 'Open the app', (m) => openApp(m)],
  [5, 'React', react],
  [4, 'Comment', (m) => used.comment < CAPS.comment && (used.comment++, createComment(m))],
  [1, 'Create a post', (m) => used.post < CAPS.post && (used.post++, createPost(m))],
];
const TOTAL = MENU.reduce((n, [w]) => n + w, 0);
const choose = () => { let r = Math.random() * TOTAL; return MENU.find(([w]) => (r -= w) < 0) || MENU[0]; };

async function timed(name, fn) {
  const t = performance.now(), at = step;
  if ((await fn()) !== false) actions.push({ step: at, action: name, ms: performance.now() - t });
}
async function person(m, delay) {
  await sleep(delay);
  if (!running) return;
  const s = new Live(m);
  await Promise.all([timed('Open the app', () => openApp(m)), s.ready]);
  while (running) {
    await sleep(between(THINK_MS));
    if (!running) break;
    const [, name, fn] = choose();
    await timed(name, () => fn(m, s));
  }
  s.close();
}

// ---------- accounts ----------
function ask(q, hidden) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  return new Promise((done) => {
    rl.question(q, (a) => { rl.close(); if (hidden) process.stdout.write('\n'); done(a.trim()); });
    if (hidden) rl._writeToOutput = () => {};
  });
}
function loginsFromSecret(text) {
  const list = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line) return;
    const [, email, password] = line.match(/^([^\s,]+@[^\s,]+)(?:\s*,\s*|\s+)(.+)$/) || [];
    if (email) list.push({ email, password, shown: `line ${i + 1}` });
    else console.log(`  line ${i + 1}: skipped, it needs an email, then a space or comma, then a password`);
  });
  if (!list.length) console.error('The STRESS_LOGINS secret is missing or has no usable line.');
  return list;
}
async function signIn() {
  let list;
  if (process.env.STRESS_LOGINS !== undefined) list = loginsFromSecret(process.env.STRESS_LOGINS);
  else if (process.env.STRESS_ACCOUNTS) list = JSON.parse(process.env.STRESS_ACCOUNTS);
  else {
    const emails = (await ask('Test account emails, separated by commas: ')).split(/[\s,]+/).filter(Boolean);
    list = [];
    let last = '';
    for (const email of emails) {
      last = (await ask(`Password for ${email}${last ? ' (Enter if it is the same)' : ''}: `, true)) || last;
      list.push({ email, password: last });
    }
  }
  const members = [];
  for (const [i, a] of list.entries()) {
    const label = `tester ${i + 1}`;
    const r = await call('Sign in', 'auth', null, '/auth/v1/token?grant_type=password', { body: { email: a.email, password: a.password } });
    if (!r.ok) { console.log(`  ${a.shown || a.email}: could not sign in (${r.why})`); continue; }
    const m = { label, id: r.data.user.id, token: r.data.access_token, refresh: r.data.refresh_token, expires: r.data.expires_in };
    const p = (await rest('Sign in', m, 'profiles', `select=is_admin,in_person_plan&id=eq.${m.id}`)).data?.[0];
    if (!p || p.is_admin !== false) { console.log(`  ${a.shown || a.email}: skipped, it is an admin account or could not be checked`); continue; }
    const sub = (await rest('Sign in', m, 'subscriptions', `select=status&user_id=eq.${m.id}`)).data?.[0];
    m.chat = p.in_person_plan === 'monthly_unlimited' || ['trialing', 'active'].includes(sub?.status);
    members.push(m);
    console.log(`  ${a.shown || a.email}: signed in${m.chat ? '' : ' (no group chat on this plan)'}`);
  }
  if (!members.length) { console.error('No usable test account. Nothing was tested.'); process.exit(1); }
  // Sessions last an hour; the test is far shorter, so they are never renewed.
  return members;
}

// ---------- cleanup ----------
async function cleanup(members) {
  if (!fs.existsSync(LEDGER)) { console.log('Nothing to clean up.'); return { left: 0 }; }
  ledger = JSON.parse(fs.readFileSync(LEDGER, 'utf8'));
  step = 'cleanup';
  const report = { posts: ledger.posts.length, comments: ledger.comments.length, chat: ledger.chat.length, left: 0, noAccount: 0 };
  const by = (id) => members.find((m) => m.id === id);
  const left = { posts: [], comments: [], chat: [] };
  // Comments first, then posts. Reactions sit on these posts and go with them.
  for (const [kind, table, opts, gone] of [
    ['comments', 'community_comments', { method: 'DELETE' }, ''],
    ['posts', 'community_posts', { method: 'DELETE' }, ''],
    ['chat', 'group_chat_messages', { method: 'PATCH', body: { deleted: true } }, '&deleted=eq.false'],
  ]) {
    for (const row of ledger[kind]) {
      const m = by(row.author);
      if (!m) { left[kind].push(row); report.noAccount++; continue; }
      let clean = false;
      for (let i = 0; i < 4 && !clean; i++) {
        if (i) await sleep(1500 * i);
        const d = await rest('Cleanup', m, table, `id=eq.${row.id}`, opts);
        const c = await rest('Cleanup', m, table, `select=id&id=eq.${row.id}${gone}`);
        clean = d.ok && c.ok && c.data.length === 0;
      }
      if (!clean) left[kind].push(row);
    }
  }
  report.left = left.posts.length + left.comments.length + left.chat.length;
  const chatIds = ledger.chat.map((c) => c.id);
  ledger = left;
  if (report.left) saveLedger(); else fs.unlinkSync(LEDGER);
  console.log(`Cleanup: ${report.posts} posts, ${report.comments} comments and ${report.chat} chat messages handled, ${report.left} left.`);
  if (report.left) console.log('Run this again with --cleanup to finish.');
  if (chatIds.length) {
    report.chatSql = `delete from public.group_chat_messages where id in (${chatIds.map((i) => `'${i}'`).join(', ')});`;
    console.log('Chat messages are hidden for everybody. A member can only hide them, so this optional line erases them for good:\n' + report.chatSql);
  }
  return report;
}

// ---------- the test ----------
const members = await signIn();
if (CLEANUP_ONLY) { await cleanup(members); process.exit(0); }
if (fs.existsSync(LEDGER)) { console.error('An earlier run was not cleaned up. Run this with --cleanup first.'); process.exit(1); }

let stopping = false;
const stop = (why) => { if (!running) return; running = false; stopReason = why; };
process.on('SIGINT', () => { if (stopping) process.exit(1); stopping = true; console.log('\nStopping and cleaning up. Please wait.'); stop('stopped by hand'); });

const reactionSource = fs.readFileSync(path.join(HERE, '../src/context/CommunityContext.tsx'), 'utf8');
EMOJIS = [...(reactionSource.match(/REACTION_EMOJIS[^=]*=\s*\[([^\]]+)\]/)?.[1] || '').matchAll(/'([^']+)'/g)].map((x) => x[1]);
saveLedger();
for (const m of members) await createPost(m, 'Setup');

const startedAt = Date.now();
let lag = 0, lagMax = 0, tick = performance.now();
const lagTimer = setInterval(() => { const n = performance.now(); lag = n - tick - 100; lagMax = Math.max(lagMax, lag); tick = n; }, 100);
const watch = setInterval(() => {
  const since = Date.now() - 15000;
  const recent = [];
  for (let i = samples.length - 1; i >= 0 && samples[i].t > since; i--) if (samples[i].step === step) recent.push(samples[i]);
  if (recent.length < 40) return;
  const failed = recent.filter((s) => !s.ok).length / recent.length;
  const median = pct(recent.map((s) => s.ms), 0.5);
  const line = { second: Math.round((Date.now() - startedAt) / 1000), step, perSecond: Math.round(recent.length / 15), median, p95: pct(recent.map((s) => s.ms), 0.95), failed: +(failed * 100).toFixed(1), realtime: live.open, scriptLagMs: Math.round(lagMax), mbit: +((recent.reduce((n, s) => n + s.bytes, 0) * 8) / 15e6).toFixed(1) };
  lagMax = 0;
  timeline.push(line);
  console.log(`${String(line.second).padStart(4)}s  ${step.padEnd(12)} ${String(line.perSecond).padStart(5)} req/s  median ${String(median).padStart(5)}ms  p95 ${String(line.p95).padStart(6)}ms  failed ${line.failed}%  live ${live.open}`);
  if (failed > MAX_FAILED) stop(`more than 5 percent of requests failed (${line.failed}%)`);
  else if (median > MAX_MEDIAN_MS) stop(`the median response passed 3 seconds (${median}ms)`);
}, 5000);

const people = [];
const chatters = members.filter((m) => m.chat);
for (const s of STEPS) {
  if (!running) break;
  step = `${s.people} people`;
  console.log(`\n${step} for ${s.seconds} seconds`);
  const add = s.people - people.length;
  for (let i = 0; i < add; i++) people.push(person(members[people.length % members.length], Math.random() * ARRIVE_SECONDS * 1000));
  const end = Date.now() + s.seconds * 1000;
  let nextChat = Date.now() + (SMALL ? 12000 : 60000);
  while (running && Date.now() < end) {
    await sleep(250);
    live.perStep[step] = Math.max(live.perStep[step] || 0, live.open);
    if (chatters.length && Date.now() > nextChat && used.chat < CAPS.chat) { used.chat++; nextChat = Date.now() + 15000; sendChat(pick(chatters)); }
  }
}
const finished = running;
running = false;
clearInterval(watch); clearInterval(lagTimer);
console.log('\nWaiting for the last requests, then cleaning up.');
for (const s of sockets) s.close();
await Promise.race([Promise.all(people), sleep(TIMEOUT_MS * 2 + 5000)]);

// Numbers are taken before cleanup adds its own requests.
const table = [], byRequest = [], errors = {};
for (const st of [...new Set(samples.map((s) => s.step))].filter((x) => x.endsWith('people'))) {
  const inStep = samples.filter((s) => s.step === st);
  const row = (key, list, taps) => ({ step: st, [key.k]: key.v, requests: list.length, medianMs: pct(list.map((s) => s.ms), 0.5), p95Ms: pct(list.map((s) => s.ms), 0.95), slowestMs: pct(list.map((s) => s.ms), 1), serverMedianMs: pct(list.filter((s) => s.ttfb).map((s) => s.ttfb), 0.5), failedPct: +((100 * list.filter((s) => !s.ok).length) / list.length).toFixed(2), avgKb: Math.round(list.reduce((n, s) => n + s.bytes, 0) / list.length / 1024), ...(taps && { taps: taps.length, wholeTapMedianMs: pct(taps.map((t) => t.ms), 0.5), wholeTapSlowestMs: pct(taps.map((t) => t.ms), 1) }) });
  for (const a of new Set(inStep.map((s) => s.action))) table.push(row({ k: 'action', v: a }, inStep.filter((s) => s.action === a), actions.filter((t) => t.step === st && t.action === a)));
  for (const r of new Set(inStep.map((s) => s.req))) byRequest.push(row({ k: 'request', v: r }, inStep.filter((s) => s.req === r)));
  table.push(row({ k: 'action', v: 'EVERYTHING' }, inStep));
  errors[st] = {};
  inStep.filter((s) => !s.ok).forEach((s) => bump(errors[st], `${s.req}: ${s.why}`));
}
const chat = [...sentChat.values()].map((s) => ({ step: s.step, shouldReach: s.watchers, reached: s.waits.length, medianMs: pct(s.waits, 0.5), slowestMs: pct(s.waits, 1) }));
const joinTimes = Object.fromEntries(['connect', 'channel'].map((w) => { const l = live.joinMs.filter((j) => j.what === w).map((j) => j.ms); return [w, { count: l.length, medianMs: pct(l, 0.5), slowestMs: pct(l, 1) }]; }));
const out = { startedAt: new Date(startedAt).toISOString(), finished, stopReason, accounts: members.length, steps: STEPS, table, byRequest, errors, realtime: { peak: live.peak, peakPerStep: live.perStep, refused: live.refused, whyRefused: live.whyRefused, dropped: live.dropped, channelJoins: live.joins, joinTimes, chat }, timeline };
fs.writeFileSync(RESULTS, JSON.stringify(out, null, 1));

out.cleanup = await cleanup(members);
fs.writeFileSync(RESULTS, JSON.stringify(out, null, 1));
console.log('');
console.table(table.map(({ step: s, action, requests, medianMs, slowestMs, failedPct }) => ({ step: s, action, requests, medianMs, slowestMs, failedPct })));
console.log(`Most realtime connections open at once: ${live.peak}. Refused:`, live.refused);
console.log(finished ? 'All steps finished.' : `Stopped early: ${stopReason}.`);
console.log(`Full numbers are in ${RESULTS}`);
process.exit(0);
