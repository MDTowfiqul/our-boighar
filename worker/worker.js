// Our Boighar API — Cloudflare Worker + D1 (single file, no dependencies).
// Paste into the Cloudflare dashboard editor for Worker `our-boighar-api`
// (same pattern as the Our Family bot). D1 database `our-boighar-db` bound as DB.
// Contract: see API.md in this folder. Secrets: see DEPLOY.md.

const SITE_URL = 'https://mdtowfiqul.github.io/our-boighar';
const COOKIE_NAME = 'ob_session';
const SESSION_DAYS = 30;
const PBKDF2_ITERATIONS = 100000;

// Rank tiers: [minPoints, Bengali name]
const TIERS = [
  [0, 'সন্ধানী'], [10, 'কৌতূহলী'], [25, 'জিজ্ঞাসু'], [50, 'পথিক'], [100, 'যাত্রী'],
  [175, 'বইয়ের বন্ধু'], [250, 'অন্বেষী'], [350, 'জ্ঞানপিপাসু'], [500, 'অধ্যয়নশীল'],
  [700, 'মনোযোগী পাঠক'], [900, 'গভীর পাঠক'], [1150, 'মননশীল'], [1450, 'জ্ঞানসন্ধানী'],
  [1800, 'বিদ্যানুরাগী'], [2200, 'প্রজ্ঞাবান'], [2650, 'জ্ঞানভান্ডার'],
  [3150, 'আলোকিত পাঠক'], [3700, 'দীপশিখা'], [4300, 'আলোকবর্তিকা'], [5000, 'ইলমের ভান্ডার'],
];
const POINTS = { started: 1, finished: 10, rated: 2, shelved: 1, streak: 2, fix: 5, like: 2, comment: 5, lend_give: 100, lend_read: 50, lend_create: 200 };
const MAX_SHELVES = 10;
const MAX_SHELF_BOOKS = 100;
const DEFAULT_SHELVES = ['পড়ছি', 'পড়বো', 'পড়া হয়েছে'];
const LOAN_DAYS = [7, 14, 21];
const DEFAULT_LOAN_DAYS = 14;
const MAX_ACTIVE_LOANS = 10;
const MAX_LOAN_RENEWALS = 3;
const DAY_MS = 86400000;
// One writer, many spellings: canonicalise at ingest and on output so
// honorific/alias variants never split a writer profile.
const AUTHOR_ALIASES = {
  'ড. খন্দকার আব্দুল্লাহ জাহাঙ্গীর': 'ড. খোন্দকার আব্দুল্লাহ জাহাঙ্গীর (রহ.)',
  'ড. খোন্দকার আব্দুল্লাহ জাহাঙ্গীর': 'ড. খোন্দকার আব্দুল্লাহ জাহাঙ্গীর (রহ.)',
  'ড. খোন্দকার আব্দুল্লাহ জাহাঙ্গীর (রহঃ)': 'ড. খোন্দকার আব্দুল্লাহ জাহাঙ্গীর (রহ.)',
  'ড. খোন্দকার আব্দুল্লাহ জাহাঙ্গীর (রাহিমাহুল্লাহ)': 'ড. খোন্দকার আব্দুল্লাহ জাহাঙ্গীর (রহ.)',
    'শাইখ মুহাম্মাদ সালেহ আল-মুনাজ্জিদ': 'মুহাম্মাদ সালেহ আল-মুনাজ্জিদ',
    'শাইখ মুহাম্মাদ সালিহ আল-মুনাজ্জিদ': 'মুহাম্মাদ সালেহ আল-মুনাজ্জিদ',
    'মুহাম্মাদ সালিহ আল-মুনাজ্জিদ': 'মুহাম্মাদ সালেহ আল-মুনাজ্জিদ',
    'মুহাম্মাদ ছালেহ আল-মুনাজ্জিদ': 'মুহাম্মাদ সালেহ আল-মুনাজ্জিদ',
    'মুহাম্মাদ সালেহ আল-মুনাজ্জেদ': 'মুহাম্মাদ সালেহ আল-মুনাজ্জিদ',
    'মুহাম্মদ বিন সালেহ আল-মুনাজ্জিদ': 'মুহাম্মাদ সালেহ আল-মুনাজ্জিদ',
    'মুহাম্মদ বিন সালেহ আল-মুনাজ্জিদ · অনুবাদ: মুহাম্মদ শামাউন আলী': 'মুহাম্মাদ সালেহ আল-মুনাজ্জিদ',
    'Salih Al-Munajjid': 'মুহাম্মাদ সালেহ আল-মুনাজ্জিদ',
    'Salih al-Munajjid': 'মুহাম্মাদ সালেহ আল-মুনাজ্জিদ',
    'Muhammad Salih al-Munajjid': 'মুহাম্মাদ সালেহ আল-মুনাজ্জিদ',
    'Muhammad Salih Al-Munajjid': 'মুহাম্মাদ সালেহ আল-মুনাজ্জিদ',
    'Sheikh Muhammed Salih Al-Munajjid': 'মুহাম্মাদ সালেহ আল-মুনাজ্জিদ',
    'Sheikh Muhammad Salih al-Munajjid': 'মুহাম্মাদ সালেহ আল-মুনাজ্জিদ',
    'Sheikh Salih al-Munajjid': 'মুহাম্মাদ সালেহ আল-মুনাজ্জিদ',
};
function canonicalAuthor(name) {
  const n = String(name || '').trim().replace(/\s+/g, ' ');
  return AUTHOR_ALIASES[n] || n;
}

// ---------- small helpers ----------
const enc = new TextEncoder();
function hex(buf) {
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}
function randomHex(nBytes) {
  const a = new Uint8Array(nBytes);
  crypto.getRandomValues(a);
  return hex(a);
}
function now() { return Date.now(); }
function dayStart(ts) { const d = new Date(ts); d.setUTCHours(0, 0, 0, 0); return d.getTime(); }

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', ...extraHeaders },
  });
}
function err(message, status = 400) { return json({ error: message }, status); }

function allowedOrigin(request, env) {
  const origin = request.headers.get('Origin') || '';
  if (origin === SITE_URL.replace('/our-boighar', '') || origin === 'https://mdtowfiqul.github.io') return origin;
  if (origin.startsWith('http://localhost:') || origin === 'http://127.0.0.1:4000') return origin;
  if (env.DEV_ORIGIN && origin === env.DEV_ORIGIN) return origin;
  return null;
}
function corsHeaders(request, env) {
  const origin = allowedOrigin(request, env);
  const h = { 'Vary': 'Origin' };
  if (origin) {
    h['Access-Control-Allow-Origin'] = origin;
    h['Access-Control-Allow-Credentials'] = 'true';
    // Authorization MUST be listed: the dashboard now sends a Bearer token,
    // which makes the browser preflight (OPTIONS) the request, and a header
    // missing here makes the preflight fail — fetch then rejects with
    // "Failed to fetch" and the dashboard reports "Cannot reach the server".
    h['Access-Control-Allow-Headers'] = 'Content-Type, Authorization';
    h['Access-Control-Allow-Methods'] = 'GET, POST, PATCH, DELETE, OPTIONS';
    h['Access-Control-Expose-Headers'] = 'Content-Length, Content-Range, Accept-Ranges, Content-Disposition';
  }
  return h;
}
function withCors(request, env, response) {
  const h = corsHeaders(request, env);
  for (const [k, v] of Object.entries(h)) response.headers.set(k, v);
  return response;
}
function parseCookies(request) {
  const out = {};
  const raw = request.headers.get('Cookie') || '';
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
function sessionCookie(token) {
  // SameSite=None: the dashboard lives on mdtowfiqul.github.io while the API
  // is on workers.dev, so the session cookie must be sent on cross-site
  // fetch() calls (credentials:include). Lax would withhold it and the
  // dashboard would always look signed out. None requires Secure (set).
  return `${COOKIE_NAME}=${token}; HttpOnly; Secure; SameSite=None; Path=/; Max-Age=${SESSION_DAYS * 86400}`;
}
function clearCookie() {
  return `${COOKIE_NAME}=; HttpOnly; Secure; SameSite=None; Path=/; Max-Age=0`;
}
async function readBody(request) {
  try {
    const b = await request.json();
    return (b && typeof b === 'object' && !Array.isArray(b)) ? b : null;
  } catch { return null; }
}
function cleanStr(v, max = 200) {
  if (typeof v !== 'string') return '';
  return v.trim().slice(0, max);
}
function isEmail(v) {
  return typeof v === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim());
}

// ---------- password hashing (PBKDF2-SHA256) ----------
async function hashPassword(password) {
  const salt = randomHex(16);
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: enc.encode(salt), iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
    key, 256);
  return salt + '$' + hex(bits);
}
async function verifyPassword(password, stored) {
  if (!stored || !stored.includes('$')) return false;
  const [salt, want] = stored.split('$');
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: enc.encode(salt), iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
    key, 256);
  return hex(bits) === want;
}

// ---------- sessions ----------
async function createSession(env, userId) {
  const token = randomHex(32);
  const t = now();
  await env.DB.prepare(
    'INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)'
  ).bind(token, userId, t, t + SESSION_DAYS * 86400000).run();
  return token;
}
// The session token as the client presented it: HttpOnly cookie first,
// then an Authorization: Bearer token (see getSessionUser).
function presentedToken(request) {
  // Bearer first: it is the token the page deliberately stored after the
  // latest login. A stale cross-site cookie (older/expired session) must
  // not shadow it — cookie-first made the owner panel 404 after login.
  const auth = request.headers.get('Authorization') || '';
  const m = /^Bearer\s+([A-Za-z0-9]+)$/.exec(auth);
  if (m) return m[1];
  return parseCookies(request)[COOKIE_NAME] || null;
}
async function getSessionUser(request, env) {
  // Session token: HttpOnly cookie first; fall back to an Authorization:
  // Bearer token. The dashboard sends the Bearer header because the
  // cross-site cookie is withheld by browsers that block third-party
  // cookies (the token is the same 256-bit session token as the cookie).
  const token = presentedToken(request);
  if (!token) return null;
  const row = await env.DB.prepare(
    'SELECT s.user_id, u.id, u.name, u.email, u.password_hash, u.google_id, u.avatar_url, u.created_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ? AND s.expires_at > ?'
  ).bind(token, now()).first();
  if (!row) return null;
  await env.DB.prepare('UPDATE users SET last_seen_at = ? WHERE id = ?').bind(now(), row.id).run();
  return row;
}
function publicUser(u) {
  return { id: u.id, name: u.name, email: u.email, avatar_url: u.avatar_url || null, has_password: !!u.password_hash, has_google: !!u.google_id, created_at: u.created_at };
}

// ---------- rate limiting (D1, per IP, 60s windows) ----------
async function rateLimited(env, request, scope, limit) {
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const windowStart = Math.floor(now() / 60000) * 60000;
  await env.DB.prepare(
    'INSERT INTO rate_limits (ip, scope, window_start, count) VALUES (?, ?, ?, 1) ON CONFLICT(ip, scope, window_start) DO UPDATE SET count = count + 1'
  ).bind(ip, scope, windowStart).run();
  const row = await env.DB.prepare(
    'SELECT count FROM rate_limits WHERE ip = ? AND scope = ? AND window_start = ?'
  ).bind(ip, scope, windowStart).first();
  return (row?.count || 0) > limit;
}
async function pruneRateLimits(env) {
  try {
    await env.DB.prepare('DELETE FROM rate_limits WHERE window_start < ?').bind(now() - 300000).run();
    await env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now()).run();
    await env.DB.prepare('DELETE FROM oauth_states WHERE created_at < ?').bind(now() - 600000).run();
  } catch { /* best effort */ }
}

// ---------- Turnstile (skipped when not configured — see API.md) ----------
async function verifyTurnstile(env, token, ip) {
  if (!env.TURNSTILE_SECRET) return true;
  if (!token) return false;
  try {
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: token, remoteip: ip || '' }),
    });
    const data = await res.json();
    return data.success === true;
  } catch { return false; }
}

// ---------- points / history ----------
async function awardPoints(env, userId, reason, bookId) {
  const pts = POINTS[reason];
  if (!pts) return;
  if (reason === 'streak') {
    const today = dayStart(now());
    const exists = await env.DB.prepare(
      "SELECT id FROM points WHERE user_id = ? AND reason = 'streak' AND created_at >= ?"
    ).bind(userId, today).first();
    if (exists) return;
  } else if (bookId) {
    const exists = await env.DB.prepare(
      'SELECT id FROM points WHERE user_id = ? AND reason = ? AND book_id = ?'
    ).bind(userId, reason, bookId).first();
    if (exists) return;
  }
  await env.DB.prepare(
    'INSERT INTO points (user_id, reason, points, book_id, created_at) VALUES (?, ?, ?, ?, ?)'
  ).bind(userId, reason, pts, bookId || null, now()).run();
}
// Remove a previously awarded points row (e.g. unliking removes the +2
// like points). Deletes at most the one row the dedup in awardPoints
// would have created for this (user, reason, book).
async function removePoints(env, userId, reason, bookId) {
  await env.DB.prepare(
    'DELETE FROM points WHERE user_id = ? AND reason = ? AND book_id = ?'
  ).bind(userId, reason, bookId || null).run();
}
async function logHistory(env, userId, bookId, event, detail) {
  await env.DB.prepare(
    'INSERT INTO history (user_id, book_id, event, detail, created_at) VALUES (?, ?, ?, ?, ?)'
  ).bind(userId, bookId || null, event, detail || null, now()).run();
}
async function bookExists(env, bookId) {
  const row = await env.DB.prepare('SELECT id FROM books WHERE id = ?').bind(bookId).first();
  return !!row;
}
function rankFor(points) {
  let tier = 0, name = TIERS[0][1];
  for (let i = 0; i < TIERS.length; i++) {
    if (points >= TIERS[i][0]) { tier = i; name = TIERS[i][1]; }
  }
  const next = tier + 1 < TIERS.length ? TIERS[tier + 1][0] : null;
  return { tier: tier + 1, name, points, next_tier_at: next };
}

// ---------- Telegram forward for reports (fix reports + support) ----------
// Reports go to the "সমস্যার কথা জানান" (Report a Problem) topic (id 39) of the Our Family
// Telegram group via @our_boighar_bot — the same bot/chat the new-book
// announcements use (TELEGRAM_CHAT_ID / TELEGRAM_TOPIC_ID there).
// Env overrides: TELEGRAM_REPORT_CHAT_ID, TELEGRAM_REPORT_TOPIC_ID.
// The defaults are the live group/topic so reports work even before the
// secrets are set; TELEGRAM_BOT_TOKEN is still required.
const REPORT_CHAT_ID = '-1004423692844'; // Our Family group (@Our_Family_bd)
const REPORT_TOPIC_ID = 39;              // "সমস্যার কথা জানান" (Report a Problem)
async function forwardReportToTelegram(env, text) {
  if (!env.TELEGRAM_BOT_TOKEN) return;
  try {
    const payload = {
      chat_id: env.TELEGRAM_REPORT_CHAT_ID || REPORT_CHAT_ID,
      text: text.slice(0, 4000),
    };
    const topic = parseInt(env.TELEGRAM_REPORT_TOPIC_ID || String(REPORT_TOPIC_ID), 10);
    if (topic) payload.message_thread_id = topic;
    await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch { /* never fail the user request */ }
}

// ---------- auth handlers ----------
async function handleGoogleStart(request, env) {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
    return err('Google sign-in is not set up yet. Use email sign-in for now.', 503);
  }
  // Optional return target (?next=/our-boighar/admin/) — allowlisted paths
  // only, encoded as a suffix on the state so no schema change is needed.
  const nextParam = new URL(request.url).searchParams.get('next') || '';
  const nextCode = nextParam.includes('/admin') ? 'a' : nextParam.includes('/shelf') ? 's' : 'd';
  const state = randomHex(16) + '.' + nextCode;
  await env.DB.prepare('INSERT INTO oauth_states (state, created_at) VALUES (?, ?)').bind(state, now()).run();
  const origin = new URL(request.url).origin;
  const params = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: origin + '/api/auth/google/callback',
    response_type: 'code',
    scope: 'openid email profile',
    access_type: 'online',
    state,
  });
  return Response.redirect('https://accounts.google.com/o/oauth2/v2/auth?' + params.toString(), 302);
}

async function handleGoogleCallback(request, env) {
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const error = url.searchParams.get('error');
  const fail = (msg) => Response.redirect(SITE_URL + '/dashboard/?login=error&msg=' + encodeURIComponent(msg), 302);
  if (error) return fail('Google sign-in was cancelled.');
  if (!code || !state) return fail('Missing code from Google.');
  const saved = await env.DB.prepare('SELECT state FROM oauth_states WHERE state = ? AND created_at > ?')
    .bind(state, now() - 600000).first();
  if (!saved) return fail('Sign-in session expired. Please try again.');
  await env.DB.prepare('DELETE FROM oauth_states WHERE state = ?').bind(state).run();
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) return fail('Google sign-in is not set up yet.');
  const origin = url.origin;
  // Exchange the code for tokens.
  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      redirect_uri: origin + '/api/auth/google/callback',
      grant_type: 'authorization_code',
    }),
  });
  const tokens = await tokenRes.json();
  if (!tokens.access_token) return fail('Google did not return an access token.');
  const meRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
    headers: { Authorization: 'Bearer ' + tokens.access_token },
  });
  const profile = await meRes.json();
  if (!profile.sub || !profile.email) return fail('Google did not return your profile.');
  const email = String(profile.email).toLowerCase();
  const name = cleanStr(profile.name || email.split('@')[0], 60) || 'Reader';
  const t = now();
  let user = await env.DB.prepare('SELECT * FROM users WHERE google_id = ?').bind(profile.sub).first();
  if (!user) {
    user = await env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(email).first();
    if (user) {
      await env.DB.prepare('UPDATE users SET google_id = ?, avatar_url = ?, last_seen_at = ? WHERE id = ?')
        .bind(profile.sub, profile.picture || null, t, user.id).run();
      user.google_id = profile.sub;
    }
  }
  if (!user) {
    const id = crypto.randomUUID();
    await env.DB.prepare(
      'INSERT INTO users (id, name, email, password_hash, google_id, avatar_url, created_at, last_seen_at) VALUES (?, ?, ?, NULL, ?, ?, ?, ?)'
    ).bind(id, name, email, profile.sub, profile.picture || null, t, t).run();
    user = { id, name, email, google_id: profile.sub, avatar_url: profile.picture || null, created_at: t };
    for (const shelfName of DEFAULT_SHELVES) {
      await env.DB.prepare('INSERT INTO shelves (id, user_id, name, created_at) VALUES (?, ?, ?, ?)')
        .bind(crypto.randomUUID(), id, shelfName, t).run();
    }
  } else {
    await env.DB.prepare('UPDATE users SET last_seen_at = ?, avatar_url = COALESCE(?, avatar_url) WHERE id = ?')
      .bind(t, profile.picture || null, user.id).run();
  }
  const token = await createSession(env, user.id);
  // NOTE: never `Response.redirect(...).headers.set(...)` — a redirect
  // response has immutable headers and .set() throws TypeError ("immutable"),
  // which is exactly what crashed this callback after the session was made.
  // Build the redirect with `new Response` so the cookie can be attached.
  return new Response(null, {
    status: 302,
    headers: {
      // The session token also rides in the URL fragment (#session=...):
      // fragments are never sent to any server, and the dashboard reads
      // the token from it into localStorage, because the cross-site
      // cookie alone is withheld by browsers that block third-party
      // cookies (the dashboard then authenticates with a Bearer header).
      Location: SITE_URL + (state.endsWith('.a') ? '/admin/' : state.endsWith('.s') ? '/shelf/' : '/dashboard/') + '?login=ok#session=' + token,
      'Set-Cookie': sessionCookie(token),
    },
  });
}

async function handleRegister(request, env) {
  const body = await readBody(request);
  if (!body) return err('Invalid request.');
  const ip = request.headers.get('CF-Connecting-IP') || '';
  if (!(await verifyTurnstile(env, body.turnstile, ip))) return err('Please complete the human check and try again.', 403);
  const name = cleanStr(body.name, 60);
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  if (!name) return err('Please enter your name.');
  if (!isEmail(email)) return err('Please enter a valid email address.');
  if (password.length < 8) return err('Password must be at least 8 characters.');
  const existing = await env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(email).first();
  if (existing) return err('An account with this email already exists. Try signing in.', 409);
  const id = crypto.randomUUID();
  const t = now();
  const hash = await hashPassword(password);
  await env.DB.prepare(
    'INSERT INTO users (id, name, email, password_hash, google_id, avatar_url, created_at, last_seen_at) VALUES (?, ?, ?, ?, NULL, NULL, ?, ?)'
  ).bind(id, name, email, hash, t, t).run();
  for (const shelfName of DEFAULT_SHELVES) {
    await env.DB.prepare('INSERT INTO shelves (id, user_id, name, created_at) VALUES (?, ?, ?, ?)')
      .bind(crypto.randomUUID(), id, shelfName, t).run();
  }
  const token = await createSession(env, id);
  return json({ user: { id, name, email, avatar_url: null, has_password: true, has_google: false, created_at: t }, token },
    201, { 'Set-Cookie': sessionCookie(token) });
}

async function handleLogin(request, env) {
  const body = await readBody(request);
  if (!body) return err('Invalid request.');
  const ip = request.headers.get('CF-Connecting-IP') || '';
  if (!(await verifyTurnstile(env, body.turnstile, ip))) return err('Please complete the human check and try again.', 403);
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  if (!isEmail(email) || !password) return err('Enter your email and password.');
  const user = await env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(email).first();
  if (!user || !user.password_hash) return err('No account found with this email, or it was created with Google. Try Google sign-in.', 401);
  if (!(await verifyPassword(password, user.password_hash))) return err('Wrong password. Please try again.', 401);
  const token = await createSession(env, user.id);
  return json({ user: publicUser(user), token }, 200, { 'Set-Cookie': sessionCookie(token) });
}

async function handleLogout(request, env) {
  const token = presentedToken(request);
  if (token) await env.DB.prepare('DELETE FROM sessions WHERE token = ?').bind(token).run();
  return json({ ok: true }, 200, { 'Set-Cookie': clearCookie() });
}

async function handleChangePassword(request, env, user) {
  const body = await readBody(request);
  if (!body) return err('Invalid request.');
  const current = typeof body.current === 'string' ? body.current : '';
  const next = typeof body.next === 'string' ? body.next : '';
  if (next.length < 8) return err('New password must be at least 8 characters.');
  const full = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(user.id).first();
  if (full.password_hash) {
    if (!(await verifyPassword(current, full.password_hash))) return err('Current password is wrong.', 401);
  }
  const hash = await hashPassword(next);
  await env.DB.prepare('UPDATE users SET password_hash = ? WHERE id = ?').bind(hash, user.id).run();
  await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(user.id).run();
  const token = await createSession(env, user.id);
  return json({ ok: true }, 200, { 'Set-Cookie': sessionCookie(token) });
}

async function handleDeleteAccount(request, env, user) {
  const body = await readBody(request);
  if (!body) return err('Invalid request.');
  const full = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(user.id).first();
  if (full.password_hash) {
    const pw = typeof body.password === 'string' ? body.password : '';
    if (!(await verifyPassword(pw, full.password_hash))) return err('Wrong password.', 401);
  } else if (body.confirm !== true) {
    return err('Please confirm account deletion.', 400);
  }
  // ON DELETE CASCADE clears sessions, shelves, shelf_books, book_status, history, points, fix_reports.
  await env.DB.prepare('DELETE FROM users WHERE id = ?').bind(user.id).run();
  return json({ ok: true }, 200, { 'Set-Cookie': clearCookie() });
}


// ---------- My Library (cloud library) ----------
// user_library is the reader's saved-book set. Shelves are collections
// inside that library: adding a book to a shelf also saves it to the
// library, while removing it from a shelf leaves the library copy alone.
// reading_progress stores the precise reader position (CFI + chapter);
// book_status remains the status/points record and is kept in step.
// The Worker creates these tables lazily (same pattern as loans/comments)
// so a GitHub deploy is self-migrating; worker/migrations/
// 2026-12-21-my-library.sql carries the same statements for the D1 console.
let libraryTablesReady = false;
async function ensureLibraryTables(env) {
  if (libraryTablesReady) return;
  // Best-effort per statement: the live D1 schema may differ slightly from
  // schema.sql (e.g. legacy column names), and one failing backfill must
  // never take down library/OPDS endpoints. Core creates are attempted
  // individually; backfills are optional.
  const stmts = [
    'CREATE TABLE IF NOT EXISTS user_library (user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, book_id TEXT NOT NULL REFERENCES books(id), added_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (user_id, book_id))',
    'CREATE INDEX IF NOT EXISTS idx_user_library_user_added ON user_library(user_id, added_at DESC)',
    'CREATE INDEX IF NOT EXISTS idx_user_library_book ON user_library(book_id)',
    'CREATE TABLE IF NOT EXISTS reading_progress (user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, book_id TEXT NOT NULL REFERENCES books(id), cfi TEXT, href TEXT, chapter TEXT, percent REAL NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL, PRIMARY KEY (user_id, book_id))',
    'CREATE INDEX IF NOT EXISTS idx_reading_progress_user_updated ON reading_progress(user_id, updated_at DESC)',
    'CREATE TABLE IF NOT EXISTS opds_tokens (user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, token_hash TEXT NOT NULL UNIQUE, token_prefix TEXT NOT NULL, created_at INTEGER NOT NULL, last_used_at INTEGER)',
  ];
  for (const sql of stmts) {
    try { await env.DB.prepare(sql).run(); } catch { /* keep going */ }
  }
  // Backfill once per isolate: every book already on a shelf is in the
  // owner's library, and existing book_status positions seed progress.
  try {
    await env.DB.prepare(
      'INSERT OR IGNORE INTO user_library (user_id, book_id, added_at, updated_at) SELECT s.user_id, sb.book_id, sb.added_at, sb.added_at FROM shelf_books sb JOIN shelves s ON s.id = sb.shelf_id'
    ).run();
  } catch { /* legacy schema variance — library still works without backfill */ }
  try {
    await env.DB.prepare(
      'INSERT OR IGNORE INTO reading_progress (user_id, book_id, cfi, href, chapter, percent, updated_at) SELECT user_id, book_id, cfi, NULL, NULL, percent, updated_at FROM book_status WHERE percent > 0 OR cfi IS NOT NULL'
    ).run();
  } catch { /* best-effort */ }
  libraryTablesReady = true;
}
async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', enc.encode(String(text || '')));
  return hex(digest);
}
function progressPercent(v) {
  const n = parseFloat(v);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, Math.round(n * 10) / 10));
}
function publicProgress(statusRow, progressRow) {
  if (!statusRow && !progressRow) return null;
  const percent = progressPercent(progressRow ? progressRow.percent : statusRow.percent);
  const status = statusRow?.status || (percent >= 100 ? 'finished' : 'reading');
  return {
    book_id: (progressRow || statusRow).book_id,
    title: (progressRow || statusRow).title || statusRow?.title || null,
    status,
    percent,
    cfi: progressRow?.cfi || statusRow?.cfi || null,
    href: progressRow?.href || null,
    chapter: progressRow?.chapter || null,
    updated_at: Math.max(progressRow?.updated_at || 0, statusRow?.updated_at || 0),
  };
}
async function getProgressMaps(env, userId) {
  await ensureLibraryTables(env);
  const statusRows = await env.DB.prepare(
    'SELECT bs.*, b.title FROM book_status bs JOIN books b ON b.id = bs.book_id WHERE bs.user_id = ?'
  ).bind(userId).all();
  const progressRows = await env.DB.prepare(
    'SELECT rp.*, b.title FROM reading_progress rp JOIN books b ON b.id = rp.book_id WHERE rp.user_id = ?'
  ).bind(userId).all();
  const statusByBook = new Map((statusRows.results || []).map(r => [r.book_id, r]));
  const progressByBook = new Map((progressRows.results || []).map(r => [r.book_id, r]));
  return { statusByBook, progressByBook };
}
async function libraryPayload(env, user, shelfId) {
  await ensureLibraryTables(env);
  let shelf = null;
  if (shelfId) {
    shelf = await env.DB.prepare('SELECT id, name FROM shelves WHERE id = ? AND user_id = ?').bind(shelfId, user.id).first();
    if (!shelf) return null;
  }
  const shelfRows = await env.DB.prepare(
    'SELECT s.id, s.name, s.created_at, COUNT(sb.book_id) AS book_count FROM shelves s LEFT JOIN shelf_books sb ON sb.shelf_id = s.id WHERE s.user_id = ? GROUP BY s.id ORDER BY s.created_at ASC'
  ).bind(user.id).all();
  const membershipRows = await env.DB.prepare(
    'SELECT sb.shelf_id, sb.book_id, sb.added_at FROM shelf_books sb JOIN shelves s ON s.id = sb.shelf_id WHERE s.user_id = ? ORDER BY sb.added_at ASC'
  ).bind(user.id).all();
  const shelvesByBook = new Map();
  for (const m of membershipRows.results || []) {
    if (!shelvesByBook.has(m.book_id)) shelvesByBook.set(m.book_id, []);
    shelvesByBook.get(m.book_id).push(m.shelf_id);
  }
  const bookRows = shelfId
    ? await env.DB.prepare(
        'SELECT ul.book_id, ul.added_at, ul.updated_at, b.title, b.writer, b.category, b.language FROM user_library ul JOIN books b ON b.id = ul.book_id JOIN shelf_books sb ON sb.book_id = ul.book_id AND sb.shelf_id = ? WHERE ul.user_id = ? ORDER BY sb.added_at DESC'
      ).bind(shelfId, user.id).all()
    : await env.DB.prepare(
        'SELECT ul.book_id, ul.added_at, ul.updated_at, b.title, b.writer, b.category, b.language FROM user_library ul JOIN books b ON b.id = ul.book_id WHERE ul.user_id = ? ORDER BY ul.added_at DESC'
      ).bind(user.id).all();
  const { statusByBook, progressByBook } = await getProgressMaps(env, user.id);
  const books = (bookRows.results || []).map(r => ({
    book_id: r.book_id,
    title: r.title,
    writer: r.writer,
    category: r.category,
    language: r.language,
    added_at: r.added_at,
    updated_at: r.updated_at,
    shelf_ids: shelvesByBook.get(r.book_id) || [],
    progress: publicProgress(statusByBook.get(r.book_id), progressByBook.get(r.book_id)),
  }));
  const libraryIds = new Set(books.map(b => b.book_id));
  const allProgressIds = new Set([...statusByBook.keys(), ...progressByBook.keys()]);
  const continueReading = [...allProgressIds]
    .map(id => publicProgress(statusByBook.get(id), progressByBook.get(id)))
    .filter(p => p && p.status === 'reading' && p.percent > 0 && p.percent < 100)
    .sort((a, b) => b.updated_at - a.updated_at)
    .slice(0, 12)
    .map(p => ({ ...p, in_library: libraryIds.has(p.book_id) || shelvesByBook.has(p.book_id) }));
  return {
    books,
    shelves: (shelfRows.results || []).map(s => ({ id: s.id, name: s.name, created_at: s.created_at, book_count: s.book_count || 0 })),
    continue_reading: continueReading,
    counts: { library: books.length, shelves: (shelfRows.results || []).length, continue_reading: continueReading.length },
    shelf: shelf ? { id: shelf.id, name: shelf.name } : null,
  };
}
async function handleGetLibrary(request, env, user) {
  const url = new URL(request.url);
  const shelfId = url.searchParams.get('shelf_id') || null;
  const payload = await libraryPayload(env, user, shelfId);
  if (!payload) return err('Shelf not found.', 404);
  return json(payload);
}
async function addToLibrary(env, user, bookId) {
  await ensureLibraryTables(env);
  const t = now();
  const existing = await env.DB.prepare('SELECT book_id FROM user_library WHERE user_id = ? AND book_id = ?').bind(user.id, bookId).first();
  await env.DB.prepare(
    'INSERT INTO user_library (user_id, book_id, added_at, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(user_id, book_id) DO UPDATE SET updated_at = excluded.updated_at'
  ).bind(user.id, bookId, t, t).run();
  if (!existing) {
    await awardPoints(env, user.id, 'shelved', bookId);
    await logHistory(env, user.id, bookId, 'shelved', 'My Library');
  }
  return !existing;
}
async function removeFromLibrary(env, user, bookId) {
  await ensureLibraryTables(env);
  const existing = await env.DB.prepare('SELECT book_id FROM user_library WHERE user_id = ? AND book_id = ?').bind(user.id, bookId).first();
  await env.DB.prepare('DELETE FROM user_library WHERE user_id = ? AND book_id = ?').bind(user.id, bookId).run();
  await env.DB.prepare(
    'DELETE FROM shelf_books WHERE book_id = ? AND shelf_id IN (SELECT id FROM shelves WHERE user_id = ?)'
  ).bind(bookId, user.id).run();
  if (existing) await logHistory(env, user.id, bookId, 'unshelved', 'My Library');
  return !!existing;
}
async function handleAddLibrary(request, env, user) {
  const body = await readBody(request);
  if (!body) return err('Invalid request.');
  const bookId = cleanStr(body.book_id, 120);
  if (!bookId || !(await bookExists(env, bookId))) return err('Book not found.', 404);
  const added = await addToLibrary(env, user, bookId);
  return json({ ok: true, saved: true, added }, added ? 201 : 200);
}
async function handleRemoveLibrary(env, user, bookId) {
  if (!bookId || !(await bookExists(env, bookId))) return err('Book not found.', 404);
  const removed = await removeFromLibrary(env, user, bookId);
  return json({ ok: true, saved: false, removed });
}
async function handleToggleLibrary(request, env, user) {
  const body = await readBody(request);
  if (!body) return err('Invalid request.');
  const bookId = cleanStr(body.book_id, 120);
  if (!bookId || !(await bookExists(env, bookId))) return err('Book not found.', 404);
  await ensureLibraryTables(env);
  const existing = await env.DB.prepare('SELECT book_id FROM user_library WHERE user_id = ? AND book_id = ?').bind(user.id, bookId).first();
  if (existing) {
    await removeFromLibrary(env, user, bookId);
    return json({ ok: true, saved: false });
  }
  await addToLibrary(env, user, bookId);
  return json({ ok: true, saved: true }, 201);
}
async function handleLibraryState(request, env, user) {
  const url = new URL(request.url);
  const bookId = cleanStr(url.searchParams.get('book_id') || '', 120);
  if (!bookId || !(await bookExists(env, bookId))) return err('Book not found.', 404);
  await ensureLibraryTables(env);
  const saved = await env.DB.prepare('SELECT added_at FROM user_library WHERE user_id = ? AND book_id = ?').bind(user.id, bookId).first();
  const shelfRows = await env.DB.prepare(
    'SELECT sb.shelf_id FROM shelf_books sb JOIN shelves s ON s.id = sb.shelf_id WHERE s.user_id = ? AND sb.book_id = ? ORDER BY sb.added_at ASC'
  ).bind(user.id, bookId).all();
  const { statusByBook, progressByBook } = await getProgressMaps(env, user.id);
  return json({
    book_id: bookId,
    saved: !!saved,
    added_at: saved?.added_at || null,
    shelf_ids: (shelfRows.results || []).map(r => r.shelf_id),
    progress: publicProgress(statusByBook.get(bookId), progressByBook.get(bookId)),
  });
}
async function handleRenameShelf(request, env, user, shelfId) {
  const body = await readBody(request);
  if (!body) return err('Invalid request.');
  const name = cleanStr(body.name, 40);
  if (!name) return err('Please name the shelf.');
  const shelf = await env.DB.prepare('SELECT id, name, created_at FROM shelves WHERE id = ? AND user_id = ?').bind(shelfId, user.id).first();
  if (!shelf) return err('Shelf not found.', 404);
  const duplicate = await env.DB.prepare(
    'SELECT id FROM shelves WHERE user_id = ? AND id != ? AND lower(name) = lower(?)'
  ).bind(user.id, shelfId, name).first();
  if (duplicate) return err('You already have a shelf with this name.', 409);
  await env.DB.prepare('UPDATE shelves SET name = ? WHERE id = ? AND user_id = ?').bind(name, shelfId, user.id).run();
  return json({ shelf: { id: shelf.id, name, created_at: shelf.created_at } });
}

// Personal OPDS: one revocable read-only token per user. Only its
// SHA-256 hash is stored; the token itself is returned once on create.
function opdsUrls(request, token) {
  const origin = new URL(request.url).origin;
  const t = encodeURIComponent(token);
  return {
    library_url: origin + '/api/opds/library?token=' + t,
    shelves_url: origin + '/api/opds/library/shelves?token=' + t,
    search_url: origin + '/api/opds/library/search?q={searchTerms}&token=' + t,
  };
}
async function handleGetOpdsToken(env, user) {
  await ensureLibraryTables(env);
  const row = await env.DB.prepare(
    'SELECT token_prefix, created_at, last_used_at FROM opds_tokens WHERE user_id = ?'
  ).bind(user.id).first();
  return json({ token: row ? { prefix: row.token_prefix, created_at: row.created_at, last_used_at: row.last_used_at } : null });
}
async function handleCreateOpdsToken(request, env, user) {
  await ensureLibraryTables(env);
  const token = 'oblib_' + randomHex(24);
  const hash = await sha256Hex(token);
  const t = now();
  await env.DB.prepare(
    'INSERT INTO opds_tokens (user_id, token_hash, token_prefix, created_at, last_used_at) VALUES (?, ?, ?, ?, NULL) ON CONFLICT(user_id) DO UPDATE SET token_hash = excluded.token_hash, token_prefix = excluded.token_prefix, created_at = excluded.created_at, last_used_at = NULL'
  ).bind(user.id, hash, token.slice(0, 14), t).run();
  return json({ token, created_at: t, ...opdsUrls(request, token) }, 201);
}
async function handleDeleteOpdsToken(env, user) {
  await ensureLibraryTables(env);
  await env.DB.prepare('DELETE FROM opds_tokens WHERE user_id = ?').bind(user.id).run();
  return json({ ok: true, token: null });
}
function presentedOpdsToken(request) {
  const url = new URL(request.url);
  const q = url.searchParams.get('token');
  if (q) return q.trim();
  const auth = request.headers.get('Authorization') || '';
  const bearer = /^Bearer\s+(oblib_[A-Za-z0-9]+)$/.exec(auth);
  if (bearer) return bearer[1];
  const basic = /^Basic\s+([A-Za-z0-9+/=]+)$/.exec(auth);
  if (basic) {
    try {
      const decoded = atob(basic[1]);
      const i = decoded.indexOf(':');
      if (i >= 0) return decoded.slice(i + 1).trim();
    } catch { /* fall through */ }
  }
  return '';
}
async function authenticateOpdsToken(request, env) {
  const token = presentedOpdsToken(request);
  if (!token || !token.startsWith('oblib_')) return null;
  await ensureLibraryTables(env);
  const hash = await sha256Hex(token);
  let row = null;
  try {
    row = await env.DB.prepare(
      'SELECT t.user_id, u.id, u.name, u.email FROM opds_tokens t JOIN users u ON u.id = t.user_id WHERE t.token_hash = ?'
    ).bind(hash).first();
  } catch { return null; }
  if (!row) return null;
  try {
    await env.DB.prepare('UPDATE opds_tokens SET last_used_at = ? WHERE user_id = ?').bind(now(), row.id).run();
  } catch { /* last_used_at is informational only */ }
  return { user: row, token };
}
function personalOpdsFeed(request, title, selfPath, entriesXml, token) {
  const url = new URL(request.url);
  const updated = new Date().toISOString();
  const selfHref = url.origin + selfPath;
  const shelvesHref = url.origin + '/api/opds/library/shelves?token=' + encodeURIComponent(token);
  const searchHref = url.origin + '/api/opds/library/search?q={searchTerms}&token=' + encodeURIComponent(token);
  return '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<feed xmlns="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/terms/" xmlns:opds="http://opds-spec.org/2010/catalog">\n' +
    '  <id>' + xmlEscape(selfHref) + '</id>\n' +
    '  <title>' + xmlEscape(title) + '</title>\n' +
    '  <updated>' + updated + '</updated>\n' +
    '  <author><name>Our Boighar</name><uri>' + xmlEscape(SITE_URL) + '</uri></author>\n' +
    '  <link rel="self" type="application/atom+xml;profile=opds-catalog;kind=acquisition" href="' + xmlEscape(selfHref) + '"/>\n' +
    '  <link rel="start" type="application/atom+xml;profile=opds-catalog;kind=navigation" title="My Library shelves" href="' + xmlEscape(shelvesHref) + '"/>\n' +
    '  <link rel="search" type="application/atom+xml" title="Search My Library" href="' + xmlEscape(searchHref) + '"/>\n' +
    entriesXml +
    '</feed>\n';
}
async function handlePersonalOpds(request, env, mode, shelfId) {
  const auth = await authenticateOpdsToken(request, env);
  if (!auth) {
    return new Response('Personal OPDS token required.', {
      status: 401,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'WWW-Authenticate': 'Basic realm="Our Boighar My Library"' },
    });
  }
  const { user, token } = auth;
  const url = new URL(request.url);
  const updated = new Date().toISOString();
  const t = encodeURIComponent(token);
  if (mode === 'shelves') {
    const shelves = await env.DB.prepare(
      'SELECT s.id, s.name, COUNT(sb.book_id) AS book_count FROM shelves s LEFT JOIN shelf_books sb ON sb.shelf_id = s.id WHERE s.user_id = ? GROUP BY s.id ORDER BY s.created_at ASC'
    ).bind(user.id).all();
    const allCount = await env.DB.prepare('SELECT COUNT(*) AS n FROM user_library WHERE user_id = ?').bind(user.id).first();
    const entries = [
      '  <entry>\n    <title>All My Library books</title>\n    <id>' + xmlEscape(url.origin + '/api/opds/library?token=' + t) + '</id>\n    <updated>' + updated + '</updated>\n    <summary type="text">' + (allCount?.n || 0) + ' books</summary>\n    <link rel="subsection" type="application/atom+xml;profile=opds-catalog;kind=acquisition" href="' + xmlEscape(url.origin + '/api/opds/library?token=' + t) + '"/>\n  </entry>\n',
      ...(shelves.results || []).map(s => {
        const href = url.origin + '/api/opds/library/shelf/' + encodeURIComponent(s.id) + '?token=' + t;
        return '  <entry>\n    <title>' + xmlEscape(s.name) + '</title>\n    <id>' + xmlEscape(href) + '</id>\n    <updated>' + updated + '</updated>\n    <summary type="text">' + (s.book_count || 0) + ' books</summary>\n    <link rel="subsection" type="application/atom+xml;profile=opds-catalog;kind=acquisition" href="' + xmlEscape(href) + '"/>\n  </entry>\n';
      }),
    ].join('');
    return new Response(personalOpdsFeed(request, 'My Library shelves', '/api/opds/library/shelves?token=' + t, entries, token), {
      headers: { 'Content-Type': 'application/atom+xml; charset=utf-8' },
    });
  }
  let shelf = null;
  if (mode === 'shelf') {
    shelf = await env.DB.prepare('SELECT id, name FROM shelves WHERE id = ? AND user_id = ?').bind(shelfId, user.id).first();
    if (!shelf) return new Response('Shelf not found.', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  }
  let rows;
  if (mode === 'shelf') {
    const res = await env.DB.prepare(
      'SELECT b.id, b.title, b.writer, b.category, b.language FROM user_library ul JOIN books b ON b.id = ul.book_id JOIN shelf_books sb ON sb.book_id = ul.book_id AND sb.shelf_id = ? WHERE ul.user_id = ? ORDER BY sb.added_at DESC LIMIT 500'
    ).bind(shelfId, user.id).all();
    rows = res.results || [];
  } else if (mode === 'search') {
    const q = (url.searchParams.get('q') || '').trim().slice(0, 100);
    if (!q) rows = [];
    else {
      const like = '%' + q.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_') + '%';
      const res = await env.DB.prepare(
        "SELECT b.id, b.title, b.writer, b.category, b.language FROM user_library ul JOIN books b ON b.id = ul.book_id WHERE ul.user_id = ? AND (b.title LIKE ? ESCAPE '\\' OR b.writer LIKE ? ESCAPE '\\' OR b.category LIKE ? ESCAPE '\\') ORDER BY b.title ASC LIMIT 100"
      ).bind(user.id, like, like, like).all();
      rows = res.results || [];
    }
  } else {
    const res = await env.DB.prepare(
      'SELECT b.id, b.title, b.writer, b.category, b.language FROM user_library ul JOIN books b ON b.id = ul.book_id WHERE ul.user_id = ? ORDER BY ul.added_at DESC LIMIT 500'
    ).bind(user.id).all();
    rows = res.results || [];
  }
  const title = mode === 'shelf' ? shelf.name : (mode === 'search' ? 'Search My Library' : 'My Library');
  const selfPath = mode === 'shelf'
    ? '/api/opds/library/shelf/' + encodeURIComponent(shelfId) + '?token=' + t
    : (mode === 'search' ? '/api/opds/library/search?q=' + encodeURIComponent(url.searchParams.get('q') || '') + '&token=' + t : '/api/opds/library?token=' + t);
  const xml = personalOpdsFeed(request, title, selfPath, rows.map(r => opdsEntry(r, updated)).join(''), token);
  return new Response(xml, { headers: { 'Content-Type': 'application/atom+xml; charset=utf-8' } });
}

// ---------- shelves ----------
async function handleListShelves(env, user) {
  await ensureLibraryTables(env);
  const shelves = await env.DB.prepare(
    'SELECT id, name, created_at FROM shelves WHERE user_id = ? ORDER BY created_at ASC'
  ).bind(user.id).all();
  const out = [];
  for (const s of shelves.results || []) {
    const books = await env.DB.prepare(
      'SELECT sb.book_id, sb.added_at, b.title FROM shelf_books sb JOIN books b ON b.id = sb.book_id WHERE sb.shelf_id = ? ORDER BY sb.added_at ASC'
    ).bind(s.id).all();
    const mapped = (books.results || []).map(b => ({ book_id: b.book_id, title: b.title, added_at: b.added_at }));
    out.push({ id: s.id, name: s.name, created_at: s.created_at, book_count: mapped.length, books: mapped });
  }
  return json({ shelves: out });
}

async function handleCreateShelf(request, env, user) {
  const body = await readBody(request);
  if (!body) return err('Invalid request.');
  const name = cleanStr(body.name, 40);
  if (!name) return err('Please name the shelf.');
  const duplicate = await env.DB.prepare(
    'SELECT id FROM shelves WHERE user_id = ? AND lower(name) = lower(?)'
  ).bind(user.id, name).first();
  if (duplicate) return err('You already have a shelf with this name.', 409);
  const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM shelves WHERE user_id = ?').bind(user.id).first();
  if ((count?.n || 0) >= MAX_SHELVES) return err(`You can have at most ${MAX_SHELVES} shelves.`, 400);
  const id = crypto.randomUUID();
  await env.DB.prepare('INSERT INTO shelves (id, user_id, name, created_at) VALUES (?, ?, ?, ?)')
    .bind(id, user.id, name, now()).run();
  return json({ shelf: { id, name, created_at: now(), books: [] } }, 201);
}

async function handleDeleteShelf(env, user, shelfId) {
  const shelf = await env.DB.prepare('SELECT id FROM shelves WHERE id = ? AND user_id = ?').bind(shelfId, user.id).first();
  if (!shelf) return err('Shelf not found.', 404);
  await env.DB.prepare('DELETE FROM shelves WHERE id = ?').bind(shelfId).run();
  return json({ ok: true });
}

async function handleAddShelfBook(request, env, user, shelfId) {
  const body = await readBody(request);
  if (!body) return err('Invalid request.');
  const bookId = cleanStr(body.book_id, 120);
  if (!bookId || !(await bookExists(env, bookId))) return err('Book not found.', 404);
  const shelf = await env.DB.prepare('SELECT id FROM shelves WHERE id = ? AND user_id = ?').bind(shelfId, user.id).first();
  if (!shelf) return err('Shelf not found.', 404);
  const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM shelf_books WHERE shelf_id = ?').bind(shelfId).first();
  if ((count?.n || 0) >= MAX_SHELF_BOOKS) return err(`A shelf holds at most ${MAX_SHELF_BOOKS} books.`, 400);
  const exists = await env.DB.prepare('SELECT 1 FROM shelf_books WHERE shelf_id = ? AND book_id = ?').bind(shelfId, bookId).first();
  await addToLibrary(env, user, bookId);
  if (exists) return json({ ok: true, already: true });
  await env.DB.prepare('INSERT INTO shelf_books (shelf_id, book_id, added_at) VALUES (?, ?, ?)').bind(shelfId, bookId, now()).run();
  await awardPoints(env, user.id, 'shelved', bookId);
  await logHistory(env, user.id, bookId, 'shelved', null);
  return json({ ok: true }, 201);
}

async function handleRemoveShelfBook(env, user, shelfId, bookId) {
  const shelf = await env.DB.prepare('SELECT id FROM shelves WHERE id = ? AND user_id = ?').bind(shelfId, user.id).first();
  if (!shelf) return err('Shelf not found.', 404);
  await env.DB.prepare('DELETE FROM shelf_books WHERE shelf_id = ? AND book_id = ?').bind(shelfId, bookId).run();
  await logHistory(env, user.id, bookId, 'unshelved', null);
  return json({ ok: true });
}

// ---------- progress + history + stats ----------
async function handleProgress(request, env, user) {
  const body = await readBody(request);
  if (!body) return err('Invalid request.');
  const bookId = cleanStr(body.book_id, 120);
  if (!bookId || !(await bookExists(env, bookId))) return err('Book not found.', 404);
  await ensureLibraryTables(env);
  const percent = progressPercent(body.percent);
  let status = body.status;
  if (status && !['reading', 'want', 'finished'].includes(status)) return err('Invalid status.', 400);
  if (percent >= 100) status = 'finished';
  const cfi = typeof body.cfi === 'string' ? body.cfi.slice(0, 500) : null;
  const href = typeof body.href === 'string' ? body.href.slice(0, 500) : null;
  const chapter = typeof body.chapter === 'string' ? body.chapter.slice(0, 300) : null;
  const t = now();
  const prev = await env.DB.prepare('SELECT status FROM book_status WHERE user_id = ? AND book_id = ?').bind(user.id, bookId).first();
  const newStatus = status || prev?.status || 'reading';
  await env.DB.prepare(
    'INSERT INTO reading_progress (user_id, book_id, cfi, href, chapter, percent, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(user_id, book_id) DO UPDATE SET cfi = COALESCE(excluded.cfi, cfi), href = COALESCE(excluded.href, href), chapter = COALESCE(excluded.chapter, chapter), percent = excluded.percent, updated_at = excluded.updated_at'
  ).bind(user.id, bookId, cfi, href, chapter, percent, t).run();
  await env.DB.prepare(
    'INSERT INTO book_status (user_id, book_id, status, percent, cfi, updated_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(user_id, book_id) DO UPDATE SET status = excluded.status, percent = excluded.percent, cfi = COALESCE(excluded.cfi, cfi), updated_at = excluded.updated_at'
  ).bind(user.id, bookId, newStatus, Math.round(percent), cfi, t).run();
  if (!prev) {
    await awardPoints(env, user.id, 'started', bookId);
    await logHistory(env, user.id, bookId, 'started', null);
  }
  if (newStatus === 'finished' && prev?.status !== 'finished') {
    await awardPoints(env, user.id, 'finished', bookId);
    await logHistory(env, user.id, bookId, 'finished', null);
  } else if (newStatus !== 'finished') {
    await logHistory(env, user.id, bookId, 'progress', Math.round(percent) + '%');
  }
  await awardPoints(env, user.id, 'streak', null);
  const { statusByBook, progressByBook } = await getProgressMaps(env, user.id);
  return json({ ok: true, status: newStatus, percent, progress: publicProgress(statusByBook.get(bookId), progressByBook.get(bookId)) });
}

async function handleGetProgress(request, env, user) {
  const url = new URL(request.url);
  const bookId = url.searchParams.get('book_id');
  const { statusByBook, progressByBook } = await getProgressMaps(env, user.id);
  if (bookId) {
    return json({ progress: publicProgress(statusByBook.get(bookId), progressByBook.get(bookId)) });
  }
  const ids = new Set([...statusByBook.keys(), ...progressByBook.keys()]);
  const rows = [...ids]
    .map(id => publicProgress(statusByBook.get(id), progressByBook.get(id)))
    .filter(Boolean)
    .sort((a, b) => b.updated_at - a.updated_at)
    .slice(0, 200);
  return json({ progress: rows });
}

// ---------- loans (Libby-style borrow + due dates) ----------
// Borrowing is a reading commitment only: it never locks reading or
// downloads. Books are unlimited, so there are no holds/waitlists. A loan
// auto-returns on its due date (lazily, when loans are next read).
let loansTableReady = false;
async function ensureLoansTable(env) {
  if (loansTableReady) return;
  await env.DB.prepare(
    'CREATE TABLE IF NOT EXISTS loans (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, book_id TEXT NOT NULL REFERENCES books(id), borrowed_at INTEGER NOT NULL, due_at INTEGER NOT NULL, returned_at INTEGER, renewals INTEGER NOT NULL DEFAULT 0, loan_days INTEGER NOT NULL DEFAULT 14, auto_returned INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)'
  ).run();
  await env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_loans_user_due ON loans(user_id, returned_at, due_at)').run();
  await env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_loans_book ON loans(book_id)').run();
  await env.DB.prepare('CREATE UNIQUE INDEX IF NOT EXISTS idx_loans_one_active ON loans(user_id, book_id) WHERE returned_at IS NULL').run();
  loansTableReady = true;
}
function loanDaysFrom(body, fallback) {
  if (!body || body.days === undefined || body.days === null || body.days === '') return fallback || DEFAULT_LOAN_DAYS;
  const d = parseInt(body.days, 10);
  return LOAN_DAYS.includes(d) ? d : null;
}
function publicLoan(row) {
  if (!row) return null;
  const t = now();
  const returned = !!row.returned_at;
  const daysLeft = Math.ceil((row.due_at - t) / DAY_MS);
  return {
    id: row.id,
    book_id: row.book_id,
    title: row.title || null,
    borrowed_at: row.borrowed_at,
    due_at: row.due_at,
    returned_at: row.returned_at || null,
    renewals: row.renewals || 0,
    renewals_left: Math.max(0, MAX_LOAN_RENEWALS - (row.renewals || 0)),
    loan_days: row.loan_days || DEFAULT_LOAN_DAYS,
    auto_returned: !!row.auto_returned,
    status: returned ? 'returned' : (daysLeft <= 3 ? 'due_soon' : 'active'),
    days_left: returned ? null : daysLeft,
  };
}
async function autoReturnDueLoans(env, userId) {
  await ensureLoansTable(env);
  const t = now();
  const due = await env.DB.prepare(
    'SELECT id, book_id, due_at, loan_days FROM loans WHERE user_id = ? AND returned_at IS NULL AND due_at <= ? ORDER BY due_at ASC'
  ).bind(userId, t).all();
  for (const loan of due.results || []) {
    await env.DB.prepare(
      'UPDATE loans SET returned_at = ?, auto_returned = 1, updated_at = ? WHERE id = ? AND returned_at IS NULL'
    ).bind(loan.due_at, t, loan.id).run();
    await logHistory(env, userId, loan.book_id, 'returned_auto', (loan.loan_days || DEFAULT_LOAN_DAYS) + ' days');
  }
  return (due.results || []).length;
}
async function getActiveLoan(env, userId, bookId) {
  return env.DB.prepare(
    'SELECT l.*, b.title FROM loans l JOIN books b ON b.id = l.book_id WHERE l.user_id = ? AND l.book_id = ? AND l.returned_at IS NULL'
  ).bind(userId, bookId).first();
}
async function loanCounts(env, userId) {
  const t = now();
  const active = await env.DB.prepare(
    'SELECT COUNT(*) AS n, MIN(due_at) AS next_due_at FROM loans WHERE user_id = ? AND returned_at IS NULL'
  ).bind(userId).first();
  const dueSoon = await env.DB.prepare(
    'SELECT COUNT(*) AS n FROM loans WHERE user_id = ? AND returned_at IS NULL AND due_at <= ?'
  ).bind(userId, t + 3 * DAY_MS).first();
  const returned = await env.DB.prepare(
    'SELECT COUNT(*) AS n FROM loans WHERE user_id = ? AND returned_at IS NOT NULL'
  ).bind(userId).first();
  return {
    active: active?.n || 0,
    due_soon: dueSoon?.n || 0,
    returned: returned?.n || 0,
    next_due_at: active?.next_due_at || null,
  };
}
async function handleListLoans(env, user) {
  await autoReturnDueLoans(env, user.id);
  const active = await env.DB.prepare(
    'SELECT l.*, b.title FROM loans l JOIN books b ON b.id = l.book_id WHERE l.user_id = ? AND l.returned_at IS NULL ORDER BY l.due_at ASC'
  ).bind(user.id).all();
  const returned = await env.DB.prepare(
    'SELECT l.*, b.title FROM loans l JOIN books b ON b.id = l.book_id WHERE l.user_id = ? AND l.returned_at IS NOT NULL ORDER BY l.returned_at DESC LIMIT 20'
  ).bind(user.id).all();
  return json({
    loans: {
      active: (active.results || []).map(publicLoan),
      returned: (returned.results || []).map(publicLoan),
    },
    counts: await loanCounts(env, user.id),
    loan_days: LOAN_DAYS,
    max_active: MAX_ACTIVE_LOANS,
    max_renewals: MAX_LOAN_RENEWALS,
  });
}
async function handleLoanStatus(request, env, user) {
  const url = new URL(request.url);
  const bookId = cleanStr(url.searchParams.get('book_id') || '', 120);
  if (!bookId || !(await bookExists(env, bookId))) return err('Book not found.', 404);
  await autoReturnDueLoans(env, user.id);
  const active = await getActiveLoan(env, user.id, bookId);
  const lastReturned = active ? null : await env.DB.prepare(
    'SELECT l.*, b.title FROM loans l JOIN books b ON b.id = l.book_id WHERE l.user_id = ? AND l.book_id = ? AND l.returned_at IS NOT NULL ORDER BY l.returned_at DESC LIMIT 1'
  ).bind(user.id, bookId).first();
  return json({
    loan: publicLoan(active),
    last_returned: publicLoan(lastReturned),
    counts: await loanCounts(env, user.id),
    loan_days: LOAN_DAYS,
    max_active: MAX_ACTIVE_LOANS,
    max_renewals: MAX_LOAN_RENEWALS,
  });
}
async function handleBorrow(request, env, user) {
  const body = await readBody(request);
  if (!body) return err('Invalid request.');
  const bookId = cleanStr(body.book_id, 120);
  if (!bookId || !(await bookExists(env, bookId))) return err('Book not found.', 404);
  const days = loanDaysFrom(body);
  if (!days) return err('Choose a loan period of 7, 14 or 21 days.', 400);
  await autoReturnDueLoans(env, user.id);
  const existing = await getActiveLoan(env, user.id, bookId);
  if (existing) return json({ error: 'You already borrowed this book.', loan: publicLoan(existing) }, 409);
  const counts = await loanCounts(env, user.id);
  if (counts.active >= MAX_ACTIVE_LOANS) return err(`You can borrow at most ${MAX_ACTIVE_LOANS} books at a time. Return one first.`, 400);
  const t = now();
  const id = crypto.randomUUID();
  await env.DB.prepare(
    'INSERT INTO loans (id, user_id, book_id, borrowed_at, due_at, returned_at, renewals, loan_days, auto_returned, created_at, updated_at) VALUES (?, ?, ?, ?, ?, NULL, 0, ?, 0, ?, ?)'
  ).bind(id, user.id, bookId, t, t + days * DAY_MS, days, t, t).run();
  const prev = await env.DB.prepare('SELECT status FROM book_status WHERE user_id = ? AND book_id = ?').bind(user.id, bookId).first();
  if (!prev) {
    await env.DB.prepare(
      'INSERT INTO book_status (user_id, book_id, status, percent, cfi, updated_at) VALUES (?, ?, ?, 0, NULL, ?)'
    ).bind(user.id, bookId, 'reading', t).run();
  } else if (prev.status === 'want' || prev.status === 'finished') {
    await env.DB.prepare(
      'UPDATE book_status SET status = ?, updated_at = ? WHERE user_id = ? AND book_id = ?'
    ).bind('reading', t, user.id, bookId).run();
  }
  await logHistory(env, user.id, bookId, 'borrowed', days + ' days');
  const loan = await getActiveLoan(env, user.id, bookId);
  return json({ loan: publicLoan(loan), counts: await loanCounts(env, user.id) }, 201);
}
async function handleReturnLoan(request, env, user) {
  const body = await readBody(request);
  if (!body) return err('Invalid request.');
  const bookId = cleanStr(body.book_id, 120);
  if (!bookId || !(await bookExists(env, bookId))) return err('Book not found.', 404);
  await autoReturnDueLoans(env, user.id);
  const loan = await getActiveLoan(env, user.id, bookId);
  if (!loan) return err('No active loan for this book.', 404);
  const t = now();
  await env.DB.prepare(
    'UPDATE loans SET returned_at = ?, auto_returned = 0, updated_at = ? WHERE id = ? AND returned_at IS NULL'
  ).bind(t, t, loan.id).run();
  await logHistory(env, user.id, bookId, 'returned', (loan.loan_days || DEFAULT_LOAN_DAYS) + ' days');
  const done = await env.DB.prepare(
    'SELECT l.*, b.title FROM loans l JOIN books b ON b.id = l.book_id WHERE l.id = ?'
  ).bind(loan.id).first();
  return json({ loan: publicLoan(done), counts: await loanCounts(env, user.id) });
}
async function handleRenewLoan(request, env, user) {
  const body = await readBody(request);
  if (!body) return err('Invalid request.');
  const bookId = cleanStr(body.book_id, 120);
  if (!bookId || !(await bookExists(env, bookId))) return err('Book not found.', 404);
  await autoReturnDueLoans(env, user.id);
  const loan = await getActiveLoan(env, user.id, bookId);
  if (!loan) return err('No active loan for this book.', 404);
  const days = loanDaysFrom(body, loan.loan_days || DEFAULT_LOAN_DAYS);
  if (!days) return err('Choose a renewal period of 7, 14 or 21 days.', 400);
  if ((loan.renewals || 0) >= MAX_LOAN_RENEWALS) return err(`This loan has already been renewed ${MAX_LOAN_RENEWALS} times. Return it and borrow again if you still need it.`, 400);
  const t = now();
  const newDue = Math.max(loan.due_at, t) + days * DAY_MS;
  await env.DB.prepare(
    'UPDATE loans SET due_at = ?, renewals = renewals + 1, loan_days = ?, updated_at = ? WHERE id = ? AND returned_at IS NULL'
  ).bind(newDue, days, t, loan.id).run();
  await logHistory(env, user.id, bookId, 'renewed', days + ' days');
  const updated = await getActiveLoan(env, user.id, bookId);
  return json({ loan: publicLoan(updated), counts: await loanCounts(env, user.id) });
}

async function handleHistory(request, env, user) {
  const url = new URL(request.url);
  const limit = Math.max(1, Math.min(100, parseInt(url.searchParams.get('limit'), 10) || 50));
  const rows = await env.DB.prepare(
    'SELECT h.id, h.book_id, b.title, h.event, h.detail, h.created_at FROM history h LEFT JOIN books b ON b.id = h.book_id WHERE h.user_id = ? ORDER BY h.created_at DESC LIMIT ?'
  ).bind(user.id, limit).all();
  return json({ history: rows.results || [] });
}

async function handleStats(env, user) {
  const counts = await env.DB.prepare(
    "SELECT status, COUNT(*) AS n FROM book_status WHERE user_id = ? GROUP BY status"
  ).bind(user.id).all();
  const byStatus = { reading: 0, want: 0, finished: 0 };
  for (const r of counts.results || []) byStatus[r.status] = r.n;
  const rated = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM history WHERE user_id = ? AND event = 'rated'"
  ).bind(user.id).first();
  const pts = await env.DB.prepare(
    'SELECT COALESCE(SUM(points), 0) AS total FROM points WHERE user_id = ?'
  ).bind(user.id).first();
  const total = pts?.total || 0;
  // Streak: consecutive days (UTC) with a reading event, ending today or yesterday.
  const days = await env.DB.prepare(
    "SELECT DISTINCT CAST(created_at / 86400000 AS INTEGER) AS d FROM history WHERE user_id = ? AND event IN ('started','progress','finished') ORDER BY d DESC LIMIT 370"
  ).bind(user.id).all();
  const daySet = new Set((days.results || []).map(r => r.d));
  const today = Math.floor(now() / 86400000);
  let streak = 0;
  let cursor = daySet.has(today) ? today : today - 1;
  while (daySet.has(cursor)) { streak++; cursor--; }
  await autoReturnDueLoans(env, user.id);
  const loans = await loanCounts(env, user.id);
  return json({
    stats: {
      reading: byStatus.reading, want: byStatus.want, finished: byStatus.finished,
      rated: rated?.n || 0, total_points: total, rank: rankFor(total),
      streak_days: streak, reading_days: daySet.size,
      active_loans: loans.active, due_soon_loans: loans.due_soon, next_due_at: loans.next_due_at,
    },
  });
}

async function handleRanking(request, env) {
  const url = new URL(request.url);
  const limit = Math.max(1, Math.min(50, parseInt(url.searchParams.get('limit'), 10) || 20));
  const rows = await env.DB.prepare(
    'SELECT u.name, COALESCE(SUM(p.points), 0) AS total FROM users u LEFT JOIN points p ON p.user_id = u.id GROUP BY u.id ORDER BY total DESC, u.created_at ASC LIMIT ?'
  ).bind(limit).all();
  const ranking = (rows.results || []).map((r, i) => ({
    place: i + 1, name: r.name, points: r.total, rank: rankFor(r.total).name,
  }));
  return json({ ranking });
}

// ---------- rank tiers (single source of truth for the dashboard) ----------
// GET /api/ranks — public. Returns all 20 tiers with their point
// thresholds, plus the signed-in user's own points/tier when signed in
// (user: null when signed out). The dashboard renders its rank dropdown
// from this — the tier list is NOT duplicated in the frontend.
async function handleRanks(env, user) {
  const tiers = TIERS.map(([min_points, name], i) => ({
    tier: i + 1,
    min_points,
    name,
    next_tier_at: i + 1 < TIERS.length ? TIERS[i + 1][0] : null,
  }));
  let me = null;
  if (user) {
    const pts = await env.DB.prepare(
      'SELECT COALESCE(SUM(points), 0) AS total FROM points WHERE user_id = ?'
    ).bind(user.id).first();
    const total = pts?.total || 0;
    me = { points: total, ...rankFor(total) };
  }
  return json({ tiers, user: me });
}

// ---------- public OPDS search ----------
// GET /api/opds/search?q=<term> — Atom acquisition feed of matching books.
// This is what Our Reader calls from its OPDS search box: the catalog feeds
// carry rel="search" (type application/atom+xml, href
// .../api/opds/search?q={searchTerms}), Our Reader replaces {searchTerms}
// with the typed query and fetches this URL (server-side, through its own
// proxy — no browser CORS involved). Public: no sign-in.
// Entries mirror _includes/opds-entry.xml. The D1 books table only stores
// id/title/writer/category/language, so cover, EPUB file and page URLs are
// derived from the site conventions: every book's file is /books/<id>.epub
// and its cover /img/cover-<id>.jpg (verified across all 479 books, with
// the one exception listed in OPDS_COVER_EXCEPTIONS). The D1 table holds no
// description, so <summary> is the writer + categories line.
const OPDS_SEARCH_LIMIT = 50;
const OPDS_COVER_EXCEPTIONS = { 'islam-objections-bn': '/img/cover.jpg' };
function xmlEscape(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c];
  });
}
function opdsSlug(s) {
  return String(s || '').toLowerCase().replace(/[\s_]+/g, '-').replace(/[^a-z0-9-]/g, '').replace(/-+/g, '-').replace(/^-|-$/g, '');
}
function opdsEntry(row, updated, origin) {
  const page = SITE_URL + '/books/' + row.id + '/';
  // Admin-published books: the package cover.jpg in R2 is the live cover
  // (versioned by publish time); static /img/cover-<id>.jpg is only the
  // fallback for books never published through the admin panel.
  const cover = row.cover_key && origin
    ? origin + '/api/files/' + row.id + '/cover.jpg' + (row.cover_updated_at ? '?v=' + row.cover_updated_at : '')
    : SITE_URL + (OPDS_COVER_EXCEPTIONS[row.id] || ('/img/cover-' + row.id + '.jpg'));
  const cats = String(row.category || '').split(',').map(function (c) { return c.trim(); }).filter(Boolean);
  const summary = [row.writer, row.category].filter(Boolean).join(' · ');
  return '  <entry>\n' +
    '    <title>' + xmlEscape(row.title) + '</title>\n' +
    '    <id>' + xmlEscape(page) + '</id>\n' +
    '    <updated>' + updated + '</updated>\n' +
    '    <author><name>' + xmlEscape(row.writer || '') + '</name></author>\n' +
    '    <dc:creator>' + xmlEscape(row.writer || '') + '</dc:creator>\n' +
    '    <dc:identifier>' + xmlEscape(row.id) + '</dc:identifier>\n' +
    '    <dc:language>' + xmlEscape(row.language || '') + '</dc:language>\n' +
    (summary ? '    <summary type="text">' + xmlEscape(summary) + '</summary>\n' : '') +
    cats.map(function (c) { return '    <category term="' + xmlEscape(opdsSlug(c)) + '" label="' + xmlEscape(c) + '"/>\n'; }).join('') +
    '    <link rel="http://opds-spec.org/image" type="image/jpeg" href="' + xmlEscape(cover) + '"/>\n' +
    '    <link rel="http://opds-spec.org/image/thumbnail" type="image/jpeg" href="' + xmlEscape(cover) + '"/>\n' +
    '    <link rel="alternate" type="text/html" href="' + xmlEscape(page) + '"/>\n' +
    '    <link rel="http://opds-spec.org/acquisition" type="application/epub+zip" href="' + xmlEscape(SITE_URL + '/books/' + row.id + '.epub') + '"/>\n' +
    '  </entry>\n';
}
async function handleOpdsSearch(request, env) {
  const url = new URL(request.url);
  const q = (url.searchParams.get('q') || '').trim().slice(0, 100);
  const updated = new Date().toISOString();
  const selfHref = url.origin + '/api/opds/search?q=' + encodeURIComponent(q);
  const searchHref = url.origin + '/api/opds/search?q={searchTerms}';
  let rows = [];
  if (q) {
    // Escape LIKE wildcards so a typed % or _ matches literally.
    const like = '%' + q.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_') + '%';
    await ensureAdminTables(env);
    const res = await env.DB.prepare(
      "SELECT books.id, books.title, books.writer, books.category, books.language, p.cover_key AS cover_key, p.updated_at AS cover_updated_at FROM books LEFT JOIN published_books p ON p.slug = books.id WHERE books.title LIKE ? ESCAPE '\\' OR books.writer LIKE ? ESCAPE '\\' OR books.category LIKE ? ESCAPE '\\' ORDER BY books.title ASC LIMIT ?"
    ).bind(like, like, like, OPDS_SEARCH_LIMIT).all();
    rows = res.results || [];
  }
  const title = q ? 'Search results for "' + q + '"' : 'Search Our Boighar';
  const xml = '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<feed xmlns="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/terms/" xmlns:opds="http://opds-spec.org/2010/catalog">\n' +
    '  <id>' + xmlEscape(selfHref) + '</id>\n' +
    '  <title>' + xmlEscape(title) + '</title>\n' +
    '  <updated>' + updated + '</updated>\n' +
    '  <author><name>Our Boighar</name><uri>' + xmlEscape(SITE_URL) + '</uri></author>\n' +
    '  <link rel="self" type="application/atom+xml;profile=opds-catalog;kind=acquisition" href="' + xmlEscape(selfHref) + '"/>\n' +
    '  <link rel="start" type="application/atom+xml;profile=opds-catalog;kind=navigation" title="Our Boighar OPDS Catalog" href="' + xmlEscape(SITE_URL + '/opds/catalog.xml') + '"/>\n' +
    '  <link rel="search" type="application/atom+xml" title="Search Our Boighar" href="' + xmlEscape(searchHref) + '"/>\n' +
    rows.map(function (r) { return opdsEntry(r, updated, url.origin); }).join('') +
    '</feed>\n';
  return new Response(xml, { headers: { 'Content-Type': 'application/atom+xml; charset=utf-8' } });
}

// ---------- fix reports + support ----------
const FIX_FIELDS = ['title', 'writer', 'creator', 'category', 'language', 'cover', 'file', 'other'];

async function handleFixReport(request, env, user) {
  const body = await readBody(request);
  if (!body) return err('Invalid request.');
  const bookId = cleanStr(body.book_id, 120);
  // The report form no longer asks which field is wrong (2 boxes only:
  // book + what's wrong) — anything sent without a valid field is 'other'.
  const rawField = cleanStr(body.field, 20);
  const field = FIX_FIELDS.includes(rawField) ? rawField : 'other';
  const message = cleanStr(body.message, 2000);
  if (!bookId || !(await bookExists(env, bookId))) return err('Book not found.', 404);
  if (!message) return err('Please describe what is wrong.');
  const res = await env.DB.prepare(
    'INSERT INTO fix_reports (user_id, book_id, field, message, status, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).bind(user.id, bookId, field, message, 'open', now()).run();
  await awardPoints(env, user.id, 'fix', bookId);
  const book = await env.DB.prepare('SELECT title FROM books WHERE id = ?').bind(bookId).first();
  forwardReportToTelegram(env, `Boighar fix report\nBook: ${book?.title || bookId}\nLink: ${SITE_URL}/books/${bookId}/\nField: ${field}\nFrom: ${user.name} (${user.email})\n${message}`);
  return json({ ok: true, id: res.meta.last_row_id }, 201);
}

async function handleMyFixReports(env, user) {
  const rows = await env.DB.prepare(
    'SELECT f.id, f.book_id, b.title, f.field, f.message, f.status, f.created_at FROM fix_reports f JOIN books b ON b.id = f.book_id WHERE f.user_id = ? ORDER BY f.created_at DESC LIMIT 50'
  ).bind(user.id).all();
  return json({ reports: rows.results || [] });
}

async function handleSupport(request, env, user) {
  const body = await readBody(request);
  if (!body) return err('Invalid request.');
  const subject = cleanStr(body.subject, 120);
  const message = cleanStr(body.message, 3000);
  if (!message) return err('Please write your message.');
  await env.DB.prepare(
    'INSERT INTO support_messages (user_id, subject, message, created_at) VALUES (?, ?, ?, ?)'
  ).bind(user.id, subject || null, message, now()).run();
  forwardReportToTelegram(env, `Boighar support\nFrom: ${user.name} (${user.email})\nSubject: ${subject || '(none)'}\n${message}`);
  return json({ ok: true }, 201);
}

// ---------- native comments + Like (Like ONLY, no other reactions) ----------
// Tables are created by the Worker itself (CREATE TABLE IF NOT EXISTS) on
// the first request to these endpoints, so no manual D1 step is needed.
//   comments: id, book_id, user_id, name, text, created_at
//   likes:    book_id, user_id, created_at — PRIMARY KEY (book_id, user_id)
//             enforces one like per user per book (the UNIQUE(book_id, user_id)).
//   dislikes: same shape as likes; like and dislike are mutually exclusive
//             (enforced in the toggle handlers, not by the schema).
const COMMENT_MAX_LEN = 2000;
const COMMENTS_PER_HOUR = 10;
const OWNER_EMAIL = 'towfiqulislam1010@gmail.com';

async function ensureCommentsLikesTables(env) {
  await env.DB.prepare(
    'CREATE TABLE IF NOT EXISTS comments (id INTEGER PRIMARY KEY AUTOINCREMENT, book_id TEXT NOT NULL REFERENCES books(id), user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, name TEXT NOT NULL, text TEXT NOT NULL, created_at INTEGER NOT NULL)'
  ).run();
  await env.DB.prepare(
    'CREATE TABLE IF NOT EXISTS likes (book_id TEXT NOT NULL REFERENCES books(id), user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, created_at INTEGER NOT NULL, PRIMARY KEY (book_id, user_id))'
  ).run();
  // Dislikes: same shape as likes; one dislike per user per book.
  // Like and dislike are mutually exclusive (enforced in the toggles).
  await env.DB.prepare(
    'CREATE TABLE IF NOT EXISTS dislikes (book_id TEXT NOT NULL REFERENCES books(id), user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, created_at INTEGER NOT NULL, PRIMARY KEY (book_id, user_id))'
  ).run();
  await env.DB.prepare(
    'CREATE INDEX IF NOT EXISTS idx_comments_book ON comments(book_id, created_at DESC)'
  ).run();
  await env.DB.prepare(
    'CREATE INDEX IF NOT EXISTS idx_likes_book ON likes(book_id)'
  ).run();
  await env.DB.prepare(
    'CREATE INDEX IF NOT EXISTS idx_dislikes_book ON dislikes(book_id)'
  ).run();
}

async function handleGetComments(env, bookId, user) {
  await ensureCommentsLikesTables(env);
  const rows = await env.DB.prepare(
    'SELECT id, user_id, name, text, created_at FROM comments WHERE book_id = ? ORDER BY created_at DESC, id DESC LIMIT 200'
  ).bind(bookId).all();
  const countRow = await env.DB.prepare(
    'SELECT COUNT(*) AS n FROM likes WHERE book_id = ?'
  ).bind(bookId).first();
  // `liked` reflects the current user; false when signed out.
  let liked = false;
  if (user) {
    const row = await env.DB.prepare(
      'SELECT 1 AS x FROM likes WHERE book_id = ? AND user_id = ?'
    ).bind(bookId, user.id).first();
    liked = !!row;
  }
  const dislikeCountRow = await env.DB.prepare(
    'SELECT COUNT(*) AS n FROM dislikes WHERE book_id = ?'
  ).bind(bookId).first();
  // `disliked` reflects the current user; false when signed out.
  let disliked = false;
  if (user) {
    const row = await env.DB.prepare(
      'SELECT 1 AS x FROM dislikes WHERE book_id = ? AND user_id = ?'
    ).bind(bookId, user.id).first();
    disliked = !!row;
  }
  return json({
    comments: rows.results || [],
    likes: { count: countRow?.n || 0, liked },
    dislikes: { count: dislikeCountRow?.n || 0, disliked },
  });
}

async function handlePostComment(request, env, user, bookId) {
  await ensureCommentsLikesTables(env);
  if (!(await bookExists(env, bookId))) return err('Book not found.', 404);
  const body = await readBody(request);
  if (!body) return err('Invalid request.');
  // Name always comes from the session — any name the client sends is ignored.
  const text = cleanStr(body.text, COMMENT_MAX_LEN);
  if (!text) return err('Please write a comment.');
  // Light per-user rate limit: max 10 comments per user per hour.
  const recent = await env.DB.prepare(
    'SELECT COUNT(*) AS n FROM comments WHERE user_id = ? AND created_at > ?'
  ).bind(user.id, now() - 3600000).first();
  if ((recent?.n || 0) >= COMMENTS_PER_HOUR) {
    return err('You are commenting too fast. Please wait a while before posting again.', 429);
  }
  const t = now();
  const res = await env.DB.prepare(
    'INSERT INTO comments (book_id, user_id, name, text, created_at) VALUES (?, ?, ?, ?, ?)'
  ).bind(bookId, user.id, user.name, text, t).run();
  // +5 per comment. bookId is NOT passed, so awardPoints does not dedup
  // per book — every comment earns its points (the 10/hour cap above is
  // the only limit).
  await awardPoints(env, user.id, 'comment', null);
  return json({ id: res.meta.last_row_id, user_id: user.id, name: user.name, text, created_at: t }, 201);
}

async function handleToggleLike(env, user, bookId) {
  await ensureCommentsLikesTables(env);
  if (!(await bookExists(env, bookId))) return err('Book not found.', 404);
  const existing = await env.DB.prepare(
    'SELECT 1 AS x FROM likes WHERE book_id = ? AND user_id = ?'
  ).bind(bookId, user.id).first();
  let liked;
  if (existing) {
    await env.DB.prepare('DELETE FROM likes WHERE book_id = ? AND user_id = ?').bind(bookId, user.id).run();
    // Unliking removes the +2 like points for this book.
    await removePoints(env, user.id, 'like', bookId);
    liked = false;
  } else {
    await env.DB.prepare(
      'INSERT INTO likes (book_id, user_id, created_at) VALUES (?, ?, ?)'
    ).bind(bookId, user.id, now()).run();
    // Like and dislike are mutually exclusive: liking removes a dislike.
    await env.DB.prepare('DELETE FROM dislikes WHERE book_id = ? AND user_id = ?').bind(bookId, user.id).run();
    // +2 once per book per user (awardPoints dedups on reason+book).
    await awardPoints(env, user.id, 'like', bookId);
    liked = true;
  }
  const countRow = await env.DB.prepare(
    'SELECT COUNT(*) AS n FROM likes WHERE book_id = ?'
  ).bind(bookId).first();
  const dislikeCountRow = await env.DB.prepare(
    'SELECT COUNT(*) AS n FROM dislikes WHERE book_id = ?'
  ).bind(bookId).first();
  return json({ count: countRow?.n || 0, liked, dislikes: { count: dislikeCountRow?.n || 0, disliked: false } });
}

async function handleToggleDislike(env, user, bookId) {
  await ensureCommentsLikesTables(env);
  if (!(await bookExists(env, bookId))) return err('Book not found.', 404);
  const existing = await env.DB.prepare(
    'SELECT 1 AS x FROM dislikes WHERE book_id = ? AND user_id = ?'
  ).bind(bookId, user.id).first();
  let disliked;
  if (existing) {
    await env.DB.prepare('DELETE FROM dislikes WHERE book_id = ? AND user_id = ?').bind(bookId, user.id).run();
    disliked = false;
  } else {
    await env.DB.prepare(
      'INSERT INTO dislikes (book_id, user_id, created_at) VALUES (?, ?, ?)'
    ).bind(bookId, user.id, now()).run();
    // Disliking removes a like — and with it the +2 like points for
    // this book. Disliking itself awards no points.
    const hadLike = await env.DB.prepare(
      'SELECT 1 AS x FROM likes WHERE book_id = ? AND user_id = ?'
    ).bind(bookId, user.id).first();
    if (hadLike) {
      await env.DB.prepare('DELETE FROM likes WHERE book_id = ? AND user_id = ?').bind(bookId, user.id).run();
      await removePoints(env, user.id, 'like', bookId);
    }
    disliked = true;
  }
  const countRow = await env.DB.prepare(
    'SELECT COUNT(*) AS n FROM dislikes WHERE book_id = ?'
  ).bind(bookId).first();
  const likeCountRow = await env.DB.prepare(
    'SELECT COUNT(*) AS n FROM likes WHERE book_id = ?'
  ).bind(bookId).first();
  const likeRow = await env.DB.prepare(
    'SELECT 1 AS x FROM likes WHERE book_id = ? AND user_id = ?'
  ).bind(bookId, user.id).first();
  return json({ count: countRow?.n || 0, disliked, likes: { count: likeCountRow?.n || 0, liked: !!likeRow } });
}

async function handleDeleteComment(env, user, bookId, commentId) {
  await ensureCommentsLikesTables(env);
  const id = parseInt(commentId, 10);
  if (!Number.isFinite(id)) return err('Comment not found.', 404);
  const row = await env.DB.prepare(
    'SELECT user_id FROM comments WHERE id = ? AND book_id = ?'
  ).bind(id, bookId).first();
  if (!row) return err('Comment not found.', 404);
  const isOwner = String(user.email || '').toLowerCase() === OWNER_EMAIL;
  if (!isOwner && row.user_id !== user.id) {
    return err('You can only delete your own comments.', 403);
  }
  await env.DB.prepare('DELETE FROM comments WHERE id = ?').bind(id).run();
  return json({ ok: true });
}


// ---------- lending library (peer-to-peer single-copy lending) ----------
// Owners give finished books to the library for a set duration (or
// indefinitely, withdrawable anytime). Towfiqul confirms ownership from a
// photo of the book cover beside a phrase written on paper before a copy
// is listed. One copy = one borrower, max 7 days, online-only reading.
// Reading is monitored from progress sync: warning after 2 inactive days,
// auto-cancel after 3. Points: give 100, read-and-finish 50, create a
// requested ebook 200. Files live in R2 (binding LEND_R2); without the
// binding, uploads return a clear 503 and browsing still works.
const LEND_MAX_DAYS = 7;
const LEND_WARN_MS = 2 * DAY_MS;
const LEND_CANCEL_MS = 3 * DAY_MS;
const LEND_TELEGRAM = 'https://t.me/Our_Family_bd/9';
let lendTablesReady = false;
async function ensureLendTables(env) {
  if (lendTablesReady) return;
  await env.DB.prepare(
    'CREATE TABLE IF NOT EXISTS lend_copies (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, creator_id TEXT, request_id TEXT, book_key TEXT NOT NULL, title TEXT NOT NULL, author TEXT NOT NULL, language TEXT, category TEXT, file_key TEXT, file_size INTEGER, photo_key TEXT, phrase TEXT, status TEXT NOT NULL, available_until INTEGER, note TEXT, decided_at INTEGER, decided_by TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)'
  ).run();
  await env.DB.prepare(
    'CREATE TABLE IF NOT EXISTS lend_loans (id TEXT PRIMARY KEY, copy_id TEXT NOT NULL, book_key TEXT NOT NULL, borrower_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, borrowed_at INTEGER NOT NULL, due_at INTEGER NOT NULL, days INTEGER NOT NULL, returned_at INTEGER, status TEXT NOT NULL, last_read_at INTEGER NOT NULL, warned_at INTEGER, progress_pct REAL NOT NULL DEFAULT 0, progress_cfi TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)'
  ).run();
  await env.DB.prepare(
    'CREATE TABLE IF NOT EXISTS lend_waitlist (id TEXT PRIMARY KEY, book_key TEXT NOT NULL, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, status TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)'
  ).run();
  await env.DB.prepare(
    'CREATE TABLE IF NOT EXISTS lend_requests (id TEXT PRIMARY KEY, requester_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, title TEXT NOT NULL, author TEXT NOT NULL, book_key TEXT NOT NULL, status TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)'
  ).run();
  await env.DB.prepare(
    'CREATE TABLE IF NOT EXISTS lend_awards (user_id TEXT NOT NULL, reason TEXT NOT NULL, ref_id TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (user_id, reason, ref_id))'
  ).run();
  await env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_lend_copies_key ON lend_copies(book_key, status)').run();
  await env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_lend_copies_owner ON lend_copies(owner_id, status)').run();
  await env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_lend_loans_copy ON lend_loans(copy_id, returned_at)').run();
  await env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_lend_loans_borrower ON lend_loans(borrower_id, returned_at)').run();
  await env.DB.prepare('CREATE UNIQUE INDEX IF NOT EXISTS idx_lend_one_active_copy ON lend_loans(copy_id) WHERE returned_at IS NULL').run();
  await env.DB.prepare('CREATE UNIQUE INDEX IF NOT EXISTS idx_lend_one_active_borrower ON lend_loans(borrower_id) WHERE returned_at IS NULL').run();
  await env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_lend_wait_key ON lend_waitlist(book_key, status, created_at)').run();
  await env.DB.prepare('CREATE UNIQUE INDEX IF NOT EXISTS idx_lend_one_waiting ON lend_waitlist(user_id) WHERE status = \'waiting\'').run();
  const cols = await env.DB.prepare('PRAGMA table_info(lend_copies)').all();
  if (!(cols.results || []).some((c) => c.name === 'cover_key')) {
    await env.DB.prepare('ALTER TABLE lend_copies ADD COLUMN cover_key TEXT').run();
  }
  lendTablesReady = true;
}
function lendBookKey(title, author) {
  const norm = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N} ]+/gu, ' ').replace(/\s+/g, ' ').trim();
  return norm(title) + '|' + norm(author);
}
function lendPhrase() {
  const words = ['crescent', 'lantern', 'garden', 'river', 'star', 'pearl', 'olive', 'dawn', 'bridge', 'lamp'];
  const w = words[Math.floor(Math.random() * words.length)];
  return 'BOIGHAR-' + w.toUpperCase() + '-' + String(1000 + Math.floor(Math.random() * 9000));
}
function isLendAdmin(user) {
  return String(user.email || '').toLowerCase() === OWNER_EMAIL;
}
async function awardLendPoints(env, userId, reason, refId) {
  const pts = POINTS[reason];
  if (!pts) return;
  const seen = await env.DB.prepare(
    'SELECT ref_id FROM lend_awards WHERE user_id = ? AND reason = ? AND ref_id = ?'
  ).bind(userId, reason, refId).first();
  if (seen) return;
  await env.DB.prepare(
    'INSERT INTO lend_awards (user_id, reason, ref_id, created_at) VALUES (?, ?, ?, ?)'
  ).bind(userId, reason, refId, now()).run();
  await env.DB.prepare(
    'INSERT INTO points (user_id, reason, points, book_id, created_at) VALUES (?, ?, ?, NULL, ?)'
  ).bind(userId, reason, pts, now()).run();
}
function lendCopyAvailableAt(copy, t) {
  return copy.status === 'approved' && (!copy.available_until || copy.available_until > t);
}
async function lendAvailableCopy(env, bookKey, excludeCopyId) {
  const t = now();
  const rows = await env.DB.prepare(
    `SELECT c.* FROM lend_copies c WHERE c.book_key = ? AND c.status = 'approved'
       AND (c.available_until IS NULL OR c.available_until > ?)
       AND NOT EXISTS (SELECT 1 FROM lend_loans l WHERE l.copy_id = c.id AND l.returned_at IS NULL)
       ORDER BY c.created_at ASC`
  ).bind(bookKey, t).all();
  const list = (rows.results || []).filter((c) => c.id !== excludeCopyId);
  return list[0] || null;
}
async function lendActiveLoanFor(env, borrowerId) {
  return env.DB.prepare(
    'SELECT * FROM lend_loans WHERE borrower_id = ? AND returned_at IS NULL'
  ).bind(borrowerId).first();
}
async function lendEndLoan(env, loan, status, historyEvent) {
  const t = now();
  await env.DB.prepare(
    'UPDATE lend_loans SET returned_at = ?, status = ?, updated_at = ? WHERE id = ? AND returned_at IS NULL'
  ).bind(t, status, t, loan.id).run();
  const copy = await env.DB.prepare('SELECT title FROM lend_copies WHERE id = ?').bind(loan.copy_id).first();
  await logHistory(env, loan.borrower_id, null, historyEvent, copy ? copy.title : loan.book_key);
}
async function lendPromote(env, bookKey) {
  const copy = await lendAvailableCopy(env, bookKey, null);
  if (!copy) return;
  const waiting = await env.DB.prepare(
    "SELECT * FROM lend_waitlist WHERE book_key = ? AND status = 'waiting' ORDER BY created_at ASC"
  ).bind(bookKey).all();
  for (const w of waiting.results || []) {
    const busy = await lendActiveLoanFor(env, w.user_id);
    if (busy) continue;
    const t = now();
    let days = LEND_MAX_DAYS;
    let dueAt = t + days * DAY_MS;
    if (copy.available_until) {
      days = Math.max(1, Math.min(days, Math.ceil((copy.available_until - t) / DAY_MS)));
      dueAt = Math.min(dueAt, copy.available_until);
    }
    const loanId = crypto.randomUUID();
    await env.DB.prepare(
      'INSERT INTO lend_loans (id, copy_id, book_key, borrower_id, borrowed_at, due_at, days, returned_at, status, last_read_at, warned_at, progress_pct, progress_cfi, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, NULL, 0, NULL, ?, ?)'
    ).bind(loanId, copy.id, bookKey, w.user_id, t, dueAt, days, 'active', t, t, t).run();
    await env.DB.prepare(
      "UPDATE lend_waitlist SET status = 'promoted', updated_at = ? WHERE id = ?"
    ).bind(t, w.id).run();
    await logHistory(env, w.user_id, null, 'lend_borrowed', copy.title + ' (waiting list)');
    return;
  }
}
async function lendSweep(env) {
  await ensureLendTables(env);
  const t = now();
  // Expire copies whose giving duration ended (active loans are clamped
  // to the availability window at borrow time, so none outlive it).
  await env.DB.prepare(
    "UPDATE lend_copies SET status = 'expired', updated_at = ? WHERE status = 'approved' AND available_until IS NOT NULL AND available_until <= ? AND NOT EXISTS (SELECT 1 FROM lend_loans l WHERE l.copy_id = lend_copies.id AND l.returned_at IS NULL)"
  ).bind(t, t).run();
  const active = await env.DB.prepare(
    'SELECT * FROM lend_loans WHERE returned_at IS NULL ORDER BY due_at ASC'
  ).all();
  const freedKeys = new Set();
  for (const loan of active.results || []) {
    if (loan.due_at <= t) {
      await lendEndLoan(env, loan, 'returned', 'lend_returned_auto');
      freedKeys.add(loan.book_key);
    } else if (t - loan.last_read_at >= LEND_CANCEL_MS) {
      await lendEndLoan(env, loan, 'cancelled', 'lend_cancelled');
      freedKeys.add(loan.book_key);
    } else if (t - loan.last_read_at >= LEND_WARN_MS && !loan.warned_at) {
      await env.DB.prepare('UPDATE lend_loans SET warned_at = ?, updated_at = ? WHERE id = ?').bind(t, t, loan.id).run();
      const copy = await env.DB.prepare('SELECT title FROM lend_copies WHERE id = ?').bind(loan.copy_id).first();
      await logHistory(env, loan.borrower_id, null, 'lend_warning', copy ? copy.title : loan.book_key);
    }
  }
  for (const key of freedKeys) await lendPromote(env, key);
}
function publicLendLoan(loan, copy) {
  const t = now();
  return {
    id: loan.id, copy_id: loan.copy_id, book_key: loan.book_key,
    title: copy ? copy.title : loan.book_key, author: copy ? copy.author : '',
    borrowed_at: loan.borrowed_at, due_at: loan.due_at, days: loan.days,
    days_left: Math.max(0, Math.ceil((loan.due_at - t) / DAY_MS)),
    last_read_at: loan.last_read_at,
    inactive_days: Math.floor((t - loan.last_read_at) / DAY_MS),
    warned: !!loan.warned_at, progress_pct: loan.progress_pct || 0,
    status: loan.status, cover_copy_id: copy && copy.cover_key ? copy.id : null,
  };
}
async function handleLendCopies(env) {
  await lendSweep(env);
  const t = now();
  const rows = await env.DB.prepare(
    "SELECT * FROM lend_copies WHERE status = 'approved' ORDER BY title ASC, created_at ASC"
  ).all();
  const groups = new Map();
  for (const c of rows.results || []) {
    if (!groups.has(c.book_key)) {
      groups.set(c.book_key, { book_key: c.book_key, title: c.title, author: c.author, language: c.language || 'bn', copies_total: 0, copies_available: 0, next_free_at: null, waiting: 0, cover_copy_id: null, proof_copy_id: null, proofs: [], max_days: null, available_until: null });
    }
    const g = groups.get(c.book_key);
    if (!g.cover_copy_id && c.cover_key) g.cover_copy_id = c.id;
    if (c.photo_key) {
      if (!g.proof_copy_id) g.proof_copy_id = c.id;
      const giver = await env.DB.prepare('SELECT name FROM users WHERE id = ?').bind(c.owner_id).first();
      g.proofs.push({ copy_id: c.id, giver: giver ? giver.name : '' });
    }
    g.copies_total++;
    if (lendCopyAvailableAt(c, t)) {
      const busy = await env.DB.prepare('SELECT due_at FROM lend_loans WHERE copy_id = ? AND returned_at IS NULL').bind(c.id).first();
      if (!busy) {
        g.copies_available++;
        if (g.max_days === null) {
          // First available copy in borrow order decides what a borrower can take.
          g.available_until = c.available_until || null;
          g.max_days = c.available_until ? Math.max(1, Math.min(7, Math.ceil((c.available_until - t) / DAY_MS))) : 7;
        }
      }
      else if (!g.next_free_at || busy.due_at < g.next_free_at) g.next_free_at = busy.due_at;
    }
  }
  for (const g of groups.values()) {
    const w = await env.DB.prepare("SELECT COUNT(*) AS n FROM lend_waitlist WHERE book_key = ? AND status = 'waiting'").bind(g.book_key).first();
    g.waiting = w ? w.n : 0;
  }
  return json({ books: [...groups.values()] });
}
async function handleLendMe(env, user) {
  await lendSweep(env);
  const loan = await lendActiveLoanFor(env, user.id);
  let loanOut = null;
  if (loan) {
    const copy = await env.DB.prepare('SELECT * FROM lend_copies WHERE id = ?').bind(loan.copy_id).first();
    loanOut = publicLendLoan(loan, copy);
  }
  const waitRow = await env.DB.prepare(
    "SELECT * FROM lend_waitlist WHERE user_id = ? AND status = 'waiting'"
  ).bind(user.id).first();
  let waiting = null;
  if (waitRow) {
    const pos = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM lend_waitlist WHERE book_key = ? AND status = 'waiting' AND created_at <= ?"
    ).bind(waitRow.book_key, waitRow.created_at).first();
    const copy = await env.DB.prepare('SELECT title, author FROM lend_copies WHERE book_key = ? ORDER BY created_at ASC LIMIT 1').bind(waitRow.book_key).first();
    waiting = { book_key: waitRow.book_key, title: copy ? copy.title : waitRow.book_key, author: copy ? copy.author : '', position: pos ? pos.n : 1, since: waitRow.created_at };
  }
  const given = await env.DB.prepare(
    'SELECT * FROM lend_copies WHERE owner_id = ? ORDER BY created_at DESC'
  ).bind(user.id).all();
  const givenOut = [];
  for (const c of given.results || []) {
    const active = await env.DB.prepare('SELECT due_at FROM lend_loans WHERE copy_id = ? AND returned_at IS NULL').bind(c.id).first();
    givenOut.push({
      id: c.id, title: c.title, author: c.author, status: c.status, phrase: c.phrase,
      available_until: c.available_until, note: c.note || null, has_cover: !!c.cover_key,
      borrowed_until: active ? active.due_at : null, created_at: c.created_at,
    });
  }
  const myReq = await env.DB.prepare(
    'SELECT * FROM lend_requests WHERE requester_id = ? ORDER BY created_at DESC'
  ).bind(user.id).all();
  const openReq = await env.DB.prepare(
    "SELECT r.*, u.name AS requester_name FROM lend_requests r JOIN users u ON u.id = r.requester_id WHERE r.status = 'open' AND r.requester_id != ? ORDER BY r.created_at ASC"
  ).bind(user.id).all();
  return json({
    loan: loanOut, waiting, given: givenOut,
    my_requests: (myReq.results || []).map((r) => ({ id: r.id, title: r.title, author: canonicalAuthor(r.author), status: r.status, created_at: r.created_at })),
    open_requests: (openReq.results || []).map((r) => ({ id: r.id, title: r.title, author: canonicalAuthor(r.author), requester_name: r.requester_name, created_at: r.created_at })),
    telegram: LEND_TELEGRAM, is_admin: isLendAdmin(user),
    points: { give: POINTS.lend_give, read: POINTS.lend_read, create: POINTS.lend_create },
  });
}
async function handleLendStart(request, env, user) {
  await ensureLendTables(env);
  const body = await readBody(request);
  const title = cleanStr(body.title, 300);
  const author = cleanStr(body.author, 200);
  if (!title || !author) return err('Book title and author are required.', 400);
  const id = crypto.randomUUID();
  const phrase = lendPhrase();
  const t = now();
  await env.DB.prepare(
    'INSERT INTO lend_copies (id, owner_id, creator_id, request_id, book_key, title, author, language, category, file_key, file_size, photo_key, phrase, status, available_until, note, decided_at, decided_by, created_at, updated_at) VALUES (?, ?, NULL, NULL, ?, ?, ?, ?, ?, NULL, NULL, NULL, ?, ?, NULL, NULL, NULL, NULL, ?, ?)'
  ).bind(id, user.id, lendBookKey(title, author), title, author, cleanStr(body.language, 10) || 'bn', cleanStr(body.category, 80) || null, phrase, 'draft', t, t).run();
  return json({ copy_id: id, phrase });
}
async function lendStoreUpload(env, key, file, maxBytes, kinds) {
  if (!env.LEND_R2) return { error: 'Lending storage is not set up yet. Please try again later.', status: 503 };
  if (!file || typeof file.arrayBuffer !== 'function') return { error: 'A file is required.', status: 400 };
  if (file.size > maxBytes) return { error: 'File is too large.', status: 400 };
  const buf = await file.arrayBuffer();
  const head = new Uint8Array(buf.slice(0, 4));
  const isZip = head[0] === 0x50 && head[1] === 0x4b;
  const isJpeg = head[0] === 0xff && head[1] === 0xd8;
  const isPng = head[0] === 0x89 && head[1] === 0x50;
  const isWebp = head[0] === 0x52 && head[1] === 0x49;
  if (kinds === 'epub' && !isZip) return { error: 'The book file must be an EPUB.', status: 400 };
  if (kinds === 'photo' && !(isJpeg || isPng || isWebp)) return { error: 'The ownership photo must be a JPG, PNG or WebP image.', status: 400 };
  await env.LEND_R2.put(key, buf, { httpMetadata: { contentType: file.type || 'application/octet-stream' } });
  return { size: buf.byteLength };
}
async function handleLendSubmit(request, env, user) {
  await ensureLendTables(env);
  if (await rateLimited(env, request, 'lend-upload', 5)) return err('Too many uploads. Please wait a minute and try again.', 429);
  const form = await request.formData().catch(() => null);
  if (!form) return err('Invalid upload.', 400);
  const copyId = cleanStr(form.get('copy_id'), 80);
  const copy = await env.DB.prepare('SELECT * FROM lend_copies WHERE id = ?').bind(copyId).first();
  if (!copy) return err('Submission not found.', 404);
  if (copy.owner_id !== user.id) return err('This submission is not yours.', 403);
  if (copy.status !== 'draft') return err('This submission was already sent.', 409);
  const durRaw = parseInt(form.get('duration_days'), 10);
  const availableUntil = Number.isFinite(durRaw) && durRaw > 0 ? now() + Math.min(durRaw, 3650) * DAY_MS : null;
  const book = await lendStoreUpload(env, 'lend/' + copy.id + '.epub', form.get('file'), 25 * 1024 * 1024, 'epub');
  if (book.error) return err(book.error, book.status);
  const photo = await lendStoreUpload(env, 'lend/' + copy.id + '-photo', form.get('photo'), 5 * 1024 * 1024, 'photo');
  if (photo.error) return err(photo.error, photo.status);
  const t = now();
  await env.DB.prepare(
    "UPDATE lend_copies SET file_key = ?, file_size = ?, photo_key = ?, available_until = ?, status = 'pending', updated_at = ? WHERE id = ?"
  ).bind('lend/' + copy.id + '.epub', book.size, 'lend/' + copy.id + '-photo', availableUntil, t, copy.id).run();
  if (form.get('cover')) { try { await lendStoreCover(env, copy, form.get('cover')); } catch (e) { /* cover is optional */ } }
  await logHistory(env, user.id, null, 'lend_submitted', copy.title);
  return json({ ok: true, status: 'pending' });
}
async function handleLendRequestCreate(request, env, user) {
  await ensureLendTables(env);
  const body = await readBody(request);
  const title = cleanStr(body.title, 300);
  const author = cleanStr(body.author, 200);
  if (!title || !author) return err('Book title and author are required.', 400);
  const id = crypto.randomUUID();
  const t = now();
  await env.DB.prepare(
    'INSERT INTO lend_requests (id, requester_id, title, author, book_key, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).bind(id, user.id, title, author, lendBookKey(title, author), 'open', t, t).run();
  await logHistory(env, user.id, null, 'lend_requested', title);
  return json({ request_id: id, telegram: LEND_TELEGRAM });
}
async function handleLendRequestFulfill(request, env, user) {
  await ensureLendTables(env);
  if (await rateLimited(env, request, 'lend-upload', 5)) return err('Too many uploads. Please wait a minute and try again.', 429);
  const form = await request.formData().catch(() => null);
  if (!form) return err('Invalid upload.', 400);
  const reqId = cleanStr(form.get('request_id'), 80);
  const req = await env.DB.prepare('SELECT * FROM lend_requests WHERE id = ?').bind(reqId).first();
  if (!req) return err('Request not found.', 404);
  if (req.status !== 'open') return err('This request is no longer open.', 409);
  if (req.requester_id === user.id) return err('You cannot fulfill your own request.', 400);
  const copyId = crypto.randomUUID();
  const book = await lendStoreUpload(env, 'lend/' + copyId + '.epub', form.get('file'), 25 * 1024 * 1024, 'epub');
  if (book.error) return err(book.error, book.status);
  const t = now();
  const phrase = lendPhrase();
  await env.DB.prepare(
    'INSERT INTO lend_copies (id, owner_id, creator_id, request_id, book_key, title, author, language, category, file_key, file_size, photo_key, phrase, status, available_until, note, decided_at, decided_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, NULL, ?, ?, NULL, NULL, NULL, NULL, ?, ?)'
  ).bind(copyId, req.requester_id, user.id, req.id, req.book_key, req.title, req.author, 'bn', 'lend/' + copyId + '.epub', book.size, phrase, 'awaiting_photo', t, t).run();
  await env.DB.prepare("UPDATE lend_requests SET status = 'in_progress', updated_at = ? WHERE id = ?").bind(t, req.id).run();
  if (form.get('cover')) { try { await lendStoreCover(env, { id: copyId, cover_key: null }, form.get('cover')); } catch (e) { /* cover is optional */ } }
  await logHistory(env, user.id, null, 'lend_created', req.title);
  await logHistory(env, req.requester_id, null, 'lend_request_progress', req.title);
  return json({ ok: true, copy_id: copyId });
}
async function handleLendPhoto(request, env, user) {
  await ensureLendTables(env);
  if (await rateLimited(env, request, 'lend-upload', 5)) return err('Too many uploads. Please wait a minute and try again.', 429);
  const form = await request.formData().catch(() => null);
  if (!form) return err('Invalid upload.', 400);
  const copyId = cleanStr(form.get('copy_id'), 80);
  const copy = await env.DB.prepare('SELECT * FROM lend_copies WHERE id = ?').bind(copyId).first();
  if (!copy) return err('Submission not found.', 404);
  if (copy.owner_id !== user.id) return err('This submission is not yours.', 403);
  if (copy.status !== 'awaiting_photo') return err('This submission is not waiting for a photo.', 409);
  const durRaw = parseInt(form.get('duration_days'), 10);
  const availableUntil = Number.isFinite(durRaw) && durRaw > 0 ? now() + Math.min(durRaw, 3650) * DAY_MS : null;
  const photo = await lendStoreUpload(env, 'lend/' + copy.id + '-photo', form.get('photo'), 5 * 1024 * 1024, 'photo');
  if (photo.error) return err(photo.error, photo.status);
  const t = now();
  await env.DB.prepare(
    "UPDATE lend_copies SET photo_key = ?, available_until = ?, status = 'pending', updated_at = ? WHERE id = ?"
  ).bind('lend/' + copy.id + '-photo', availableUntil, t, copy.id).run();
  await logHistory(env, user.id, null, 'lend_submitted', copy.title);
  return json({ ok: true, status: 'pending' });
}
async function handleLendBorrow(request, env, user) {
  await lendSweep(env);
  const body = await readBody(request);
  const bookKey = cleanStr(body.book_key, 400);
  if (!bookKey) return err('Book is required.', 400);
  const busy = await lendActiveLoanFor(env, user.id);
  if (busy) return err('You already have a borrowed book. Return it before borrowing another.', 409);
  const copy = await lendAvailableCopy(env, bookKey, null);
  if (!copy) return json({ error: 'No copy is available right now. You can join the waiting list.', available: false }, 409);
  const t = now();
  let days = parseInt(body.days, 10);
  if (!Number.isFinite(days)) days = LEND_MAX_DAYS;
  days = Math.max(1, Math.min(LEND_MAX_DAYS, days));
  let dueAt = t + days * DAY_MS;
  if (copy.available_until) {
    if (copy.available_until <= t) return err('This copy is no longer available.', 409);
    days = Math.min(days, Math.ceil((copy.available_until - t) / DAY_MS));
    dueAt = Math.min(dueAt, copy.available_until);
  }
  const loanId = crypto.randomUUID();
  await env.DB.prepare(
    'INSERT INTO lend_loans (id, copy_id, book_key, borrower_id, borrowed_at, due_at, days, returned_at, status, last_read_at, warned_at, progress_pct, progress_cfi, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, NULL, 0, NULL, ?, ?)'
  ).bind(loanId, copy.id, bookKey, user.id, t, dueAt, days, 'active', t, t, t).run();
  await env.DB.prepare(
    "UPDATE lend_waitlist SET status = 'promoted', updated_at = ? WHERE user_id = ? AND book_key = ? AND status = 'waiting'"
  ).bind(t, user.id, bookKey).run();
  await logHistory(env, user.id, null, 'lend_borrowed', copy.title);
  const loan = await env.DB.prepare('SELECT * FROM lend_loans WHERE id = ?').bind(loanId).first();
  return json({ loan: publicLendLoan(loan, copy) });
}
async function handleLendWait(request, env, user) {
  await lendSweep(env);
  const body = await readBody(request);
  const bookKey = cleanStr(body.book_key, 400);
  if (!bookKey) return err('Book is required.', 400);
  const exists = await env.DB.prepare("SELECT id FROM lend_copies WHERE book_key = ? AND status = 'approved' LIMIT 1").bind(bookKey).first();
  if (!exists) return err('This book is not in the lending library.', 404);
  const mine = await env.DB.prepare("SELECT * FROM lend_waitlist WHERE user_id = ? AND status = 'waiting'").bind(user.id).first();
  if (mine) {
    if (mine.book_key === bookKey) return json({ ok: true, already: true });
    return err('You are already waiting for another book. Leave that list first.', 409);
  }
  const copy = await lendAvailableCopy(env, bookKey, null);
  if (copy) return json({ error: 'A copy is available — borrow it now instead of waiting.', available: true }, 409);
  const t = now();
  await env.DB.prepare(
    'INSERT INTO lend_waitlist (id, book_key, user_id, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).bind(crypto.randomUUID(), bookKey, user.id, 'waiting', t, t).run();
  const pos = await env.DB.prepare("SELECT COUNT(*) AS n FROM lend_waitlist WHERE book_key = ? AND status = 'waiting'").bind(bookKey).first();
  return json({ ok: true, position: pos ? pos.n : 1 });
}
async function handleLendWaitLeave(env, user) {
  await ensureLendTables(env);
  await env.DB.prepare(
    "UPDATE lend_waitlist SET status = 'cancelled', updated_at = ? WHERE user_id = ? AND status = 'waiting'"
  ).bind(now(), user.id).run();
  return json({ ok: true });
}
async function handleLendReturn(request, env, user) {
  await lendSweep(env);
  const body = await readBody(request);
  const loan = await lendActiveLoanFor(env, user.id);
  if (!loan) return err('You have no borrowed book to return.', 404);
  const finished = body.finished === true || body.finished === 'true';
  await lendEndLoan(env, loan, finished ? 'finished' : 'returned', finished ? 'lend_finished' : 'lend_returned');
  if (finished) await awardLendPoints(env, user.id, 'lend_read', loan.id);
  await lendPromote(env, loan.book_key);
  return json({ ok: true, finished });
}
async function handleLendWithdraw(request, env, user) {
  await lendSweep(env);
  const body = await readBody(request);
  const copyId = cleanStr(body.copy_id, 80);
  const copy = await env.DB.prepare('SELECT * FROM lend_copies WHERE id = ?').bind(copyId).first();
  if (!copy) return err('Copy not found.', 404);
  if (copy.owner_id !== user.id) return err('This copy is not yours.', 403);
  if (copy.status === 'withdrawn') return json({ ok: true, already: true });
  const t = now();
  await env.DB.prepare("UPDATE lend_copies SET status = 'withdrawn', updated_at = ? WHERE id = ?").bind(t, copy.id).run();
  const loan = await env.DB.prepare('SELECT * FROM lend_loans WHERE copy_id = ? AND returned_at IS NULL').bind(copy.id).first();
  let transferred = false;
  if (loan) {
    const other = await lendAvailableCopy(env, copy.book_key, copy.id);
    if (other) {
      await env.DB.prepare('UPDATE lend_loans SET copy_id = ?, updated_at = ? WHERE id = ?').bind(other.id, t, loan.id).run();
      await logHistory(env, loan.borrower_id, null, 'lend_transferred', copy.title);
      transferred = true;
    } else {
      await lendEndLoan(env, loan, 'withdrawn', 'lend_withdrawn');
    }
  }
  await logHistory(env, user.id, null, 'lend_withdrew', copy.title);
  return json({ ok: true, transferred });
}
async function handleLendRelist(request, env, user) {
  await ensureLendTables(env);
  const body = await readBody(request);
  const copy = await env.DB.prepare('SELECT * FROM lend_copies WHERE id = ?').bind(cleanStr(body.copy_id, 80)).first();
  if (!copy) return err('Copy not found.', 404);
  if (copy.owner_id !== user.id) return err('This copy is not yours.', 403);
  if (!['withdrawn', 'expired', 'rejected'].includes(copy.status)) return err('This book is already in the library flow.', 409);
  const durRaw = parseInt(body.duration_days, 10);
  const availableUntil = Number.isFinite(durRaw) && durRaw > 0 ? now() + Math.min(durRaw, 3650) * DAY_MS : null;
  const t = now();
  let status;
  if (!copy.file_key) {
    // Never finished uploading: back to draft so the owner can complete it.
    status = copy.creator_id && copy.creator_id !== copy.owner_id ? 'awaiting_photo' : 'draft';
    await env.DB.prepare('UPDATE lend_copies SET status = ?, available_until = NULL, updated_at = ? WHERE id = ?').bind(status, t, copy.id).run();
  } else if (copy.status === 'rejected' || !copy.decided_at) {
    // Ownership was never confirmed (or was rejected): review again with the same file + photo.
    status = 'pending';
    await env.DB.prepare("UPDATE lend_copies SET status = 'pending', available_until = ?, note = NULL, decided_at = NULL, decided_by = NULL, updated_at = ? WHERE id = ?").bind(availableUntil, t, copy.id).run();
  } else {
    // Previously approved: ownership already confirmed, list again at once.
    status = 'approved';
    await env.DB.prepare("UPDATE lend_copies SET status = 'approved', available_until = ?, updated_at = ? WHERE id = ?").bind(availableUntil, t, copy.id).run();
    await lendPromote(env, copy.book_key);
  }
  await logHistory(env, user.id, null, 'lend_relisted', copy.title);
  return json({ ok: true, status });
}
async function handleLendRemove(request, env, user) {
  await ensureLendTables(env);
  const body = await readBody(request);
  const copy = await env.DB.prepare('SELECT * FROM lend_copies WHERE id = ?').bind(cleanStr(body.copy_id, 80)).first();
  if (!copy) return err('Copy not found.', 404);
  if (copy.owner_id !== user.id) return err('This copy is not yours.', 403);
  const t = now();
  // An active borrow moves to another copy of the same book when one exists,
  // otherwise it ends — same rule as withdrawing.
  const loan = await env.DB.prepare('SELECT * FROM lend_loans WHERE copy_id = ? AND returned_at IS NULL').bind(copy.id).first();
  let transferred = false;
  if (loan) {
    const other = await lendAvailableCopy(env, copy.book_key, copy.id);
    if (other) {
      await env.DB.prepare('UPDATE lend_loans SET copy_id = ?, updated_at = ? WHERE id = ?').bind(other.id, t, loan.id).run();
      await logHistory(env, loan.borrower_id, null, 'lend_transferred', copy.title);
      transferred = true;
    } else {
      await lendEndLoan(env, loan, 'withdrawn', 'lend_withdrawn');
    }
  }
  if (env.LEND_R2) {
    if (copy.file_key) { try { await env.LEND_R2.delete(copy.file_key); } catch (e) { /* row deletion below is what matters */ } }
    if (copy.photo_key) { try { await env.LEND_R2.delete(copy.photo_key); } catch (e) { /* row deletion below is what matters */ } }
    if (copy.cover_key) { try { await env.LEND_R2.delete(copy.cover_key); } catch (e) { /* row deletion below is what matters */ } }
  }
  await env.DB.prepare('DELETE FROM lend_copies WHERE id = ?').bind(copy.id).run();
  await logHistory(env, user.id, null, 'lend_removed', copy.title);
  return json({ ok: true, transferred });
}
async function lendStoreCover(env, copy, file) {
  if (!file || !env.LEND_R2) return false;
  const buf = new Uint8Array(await file.arrayBuffer());
  if (!buf.length || buf.length > 2 * 1024 * 1024) return false;
  let ext = null, type = null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) { ext = 'jpg'; type = 'image/jpeg'; }
  else if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) { ext = 'png'; type = 'image/png'; }
  else if (buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46) { ext = 'webp'; type = 'image/webp'; }
  if (!ext) return false;
  const key = 'lend/' + copy.id + '-cover.' + ext;
  await env.LEND_R2.put(key, buf, { httpMetadata: { contentType: type } });
  if (copy.cover_key && copy.cover_key !== key) { try { await env.LEND_R2.delete(copy.cover_key); } catch (e) { /* replaced below */ } }
  await env.DB.prepare('UPDATE lend_copies SET cover_key = ?, updated_at = ? WHERE id = ?').bind(key, now(), copy.id).run();
  copy.cover_key = key;
  return true;
}
async function handleLendCoverSet(request, env, user) {
  await ensureLendTables(env);
  if (!env.LEND_R2) return err('Lending storage is not set up yet. Please try again later.', 503);
  const form = await request.formData().catch(() => null);
  if (!form) return err('Invalid upload.', 400);
  const copy = await env.DB.prepare('SELECT * FROM lend_copies WHERE id = ?').bind(cleanStr(form.get('copy_id'), 80)).first();
  if (!copy) return err('Copy not found.', 404);
  if (copy.owner_id !== user.id) return err('This copy is not yours.', 403);
  const file = form.get('cover');
  if (!file || typeof file.arrayBuffer !== 'function') return err('Choose a cover image first.', 400);
  const okCover = await lendStoreCover(env, copy, file);
  if (!okCover) return err('That cover image could not be used. Use a JPG or PNG under 2 MB.', 400);
  return json({ ok: true });
}
async function handleLendCoverGet(request, env) {
  await ensureLendTables(env);
  const url = new URL(request.url);
  const copyId = cleanStr(url.searchParams.get('copy_id'), 80);
  const copy = await env.DB.prepare('SELECT * FROM lend_copies WHERE id = ?').bind(copyId).first();
  if (!copy || !copy.cover_key || !env.LEND_R2) return err('Cover not found.', 404);
  const user = await getSessionUser(request, env);
  const allowed = copy.status === 'approved' || (user && (user.id === copy.owner_id || isLendAdmin(user)));
  if (!allowed) return err('Cover not found.', 404);
  const obj = await env.LEND_R2.get(copy.cover_key);
  if (!obj) return err('Cover not found.', 404);
  const type = copy.cover_key.endsWith('.png') ? 'image/png' : copy.cover_key.endsWith('.webp') ? 'image/webp' : 'image/jpeg';
  return new Response(obj.body, { headers: { 'Content-Type': type, 'Cache-Control': copy.status === 'approved' ? 'public, max-age=86400' : 'private, no-store', 'Access-Control-Allow-Origin': '*' } });
}
async function handleLendProofGet(request, env) {
  await ensureLendTables(env);
  const url = new URL(request.url);
  const copyId = cleanStr(url.searchParams.get('copy_id'), 80);
  const copy = await env.DB.prepare('SELECT * FROM lend_copies WHERE id = ?').bind(copyId).first();
  if (!copy || !copy.photo_key || !env.LEND_R2) return err('Proof not found.', 404);
  const user = await getSessionUser(request, env);
  const allowed = copy.status === 'approved' || (user && (user.id === copy.owner_id || isLendAdmin(user)));
  if (!allowed) return err('Proof not found.', 404);
  const obj = await env.LEND_R2.get(copy.photo_key);
  if (!obj) return err('Proof not found.', 404);
  const buf = new Uint8Array(await obj.arrayBuffer());
  let type = 'image/jpeg';
  if (buf[0] === 0x89 && buf[1] === 0x50) type = 'image/png';
  else if (buf[0] === 0x52 && buf[1] === 0x49) type = 'image/webp';
  return new Response(buf, { headers: { 'Content-Type': type, 'Cache-Control': copy.status === 'approved' ? 'public, max-age=86400' : 'private, no-store', 'Access-Control-Allow-Origin': '*' } });
}
async function handleLendProgress(request, env, user) {
  await ensureLendTables(env);
  const body = await readBody(request);
  const loan = await env.DB.prepare('SELECT * FROM lend_loans WHERE id = ? AND borrower_id = ? AND returned_at IS NULL').bind(cleanStr(body.loan_id, 80), user.id).first();
  if (!loan) return err('Borrow not found.', 404);
  const pct = Math.max(0, Math.min(100, Number(body.percent) || 0));
  const t = now();
  if (pct > (loan.progress_pct || 0)) {
    await env.DB.prepare(
      'UPDATE lend_loans SET progress_pct = ?, progress_cfi = ?, last_read_at = ?, warned_at = NULL, updated_at = ? WHERE id = ?'
    ).bind(pct, cleanStr(body.cfi, 500) || loan.progress_cfi, t, t, loan.id).run();
  } else {
    await env.DB.prepare('UPDATE lend_loans SET progress_cfi = ?, updated_at = ? WHERE id = ?')
      .bind(cleanStr(body.cfi, 500) || loan.progress_cfi, t, loan.id).run();
  }
  return json({ ok: true });
}
async function handleLendHeartbeat(request, env, user) {
  await ensureLendTables(env);
  const body = await readBody(request);
  const loan = await env.DB.prepare('SELECT * FROM lend_loans WHERE id = ? AND borrower_id = ? AND returned_at IS NULL').bind(cleanStr(body.loan_id, 80), user.id).first();
  if (!loan) return err('Borrow not found.', 404);
  const elapsed = Number(body.elapsed_sec) || 0;
  const t = now();
  if (elapsed >= 300 && t - loan.last_read_at >= 3600000) {
    await env.DB.prepare('UPDATE lend_loans SET last_read_at = ?, warned_at = NULL, updated_at = ? WHERE id = ?').bind(t, t, loan.id).run();
  }
  return json({ ok: true });
}
async function handleLendFile(request, env, user) {
  await lendSweep(env);
  const url = new URL(request.url);
  const loanId = url.searchParams.get('loan_id') || '';
  const loan = await env.DB.prepare('SELECT * FROM lend_loans WHERE id = ? AND borrower_id = ? AND returned_at IS NULL').bind(loanId, user.id).first();
  if (!loan) return err('This borrow is no longer active.', 403);
  if (loan.due_at <= now()) return err('This borrow has ended.', 403);
  const copy = await env.DB.prepare('SELECT * FROM lend_copies WHERE id = ?').bind(loan.copy_id).first();
  if (!copy || !copy.file_key) return err('Book file not found.', 404);
  if (!env.LEND_R2) return err('Lending storage is not set up yet.', 503);
  const obj = await env.LEND_R2.get(copy.file_key);
  if (!obj) return err('Book file not found.', 404);
  return new Response(obj.body, {
    headers: {
      'Content-Type': 'application/epub+zip',
      'Cache-Control': 'no-store, private',
      'Content-Disposition': 'inline; filename="book.epub"',
    },
  });
}
async function handleLendAdminPending(env, user) {
  if (!isLendAdmin(user)) return err('Only the library owner can review submissions.', 403);
  await ensureLendTables(env);
  const rows = await env.DB.prepare(
    `SELECT c.*, u.name AS owner_name, u.email AS owner_email, cu.name AS creator_name
       FROM lend_copies c JOIN users u ON u.id = c.owner_id
       LEFT JOIN users cu ON cu.id = c.creator_id
      WHERE c.status = 'pending' ORDER BY c.created_at ASC`
  ).all();
  return json({
    pending: (rows.results || []).map((c) => ({
      id: c.id, title: c.title, author: c.author, language: c.language, phrase: c.phrase,
      owner_name: c.owner_name, owner_email: c.owner_email, creator_name: c.creator_name || null,
      file_size: c.file_size, available_until: c.available_until, created_at: c.created_at,
      has_photo: !!c.photo_key,
    })),
  });
}
async function handleLendAdminPhoto(request, env, user) {
  if (!isLendAdmin(user)) return err('Only the library owner can view ownership photos.', 403);
  await ensureLendTables(env);
  const url = new URL(request.url);
  const copy = await env.DB.prepare('SELECT * FROM lend_copies WHERE id = ?').bind(url.searchParams.get('copy_id') || '').first();
  if (!copy || !copy.photo_key) return err('Photo not found.', 404);
  if (!env.LEND_R2) return err('Lending storage is not set up yet.', 503);
  const obj = await env.LEND_R2.get(copy.photo_key);
  if (!obj) return err('Photo not found.', 404);
  return new Response(obj.body, {
    headers: { 'Content-Type': (obj.httpMetadata && obj.httpMetadata.contentType) || 'image/jpeg', 'Cache-Control': 'no-store, private' },
  });
}
async function handleLendAdminDecide(request, env, user) {
  if (!isLendAdmin(user)) return err('Only the library owner can review submissions.', 403);
  await ensureLendTables(env);
  const body = await readBody(request);
  const copy = await env.DB.prepare('SELECT * FROM lend_copies WHERE id = ?').bind(cleanStr(body.copy_id, 80)).first();
  if (!copy) return err('Submission not found.', 404);
  if (copy.status !== 'pending') return err('This submission was already decided.', 409);
  const t = now();
  const approve = body.approve === true || body.approve === 'true';
  const note = cleanStr(body.note, 300) || null;
  if (approve) {
    await env.DB.prepare(
      "UPDATE lend_copies SET status = 'approved', decided_at = ?, decided_by = ?, note = ?, updated_at = ? WHERE id = ?"
    ).bind(t, user.id, note, t, copy.id).run();
    await awardLendPoints(env, copy.owner_id, 'lend_give', copy.id);
    await logHistory(env, copy.owner_id, null, 'lend_listed', copy.title);
    if (copy.creator_id && copy.creator_id !== copy.owner_id) {
      await awardLendPoints(env, copy.creator_id, 'lend_create', copy.id);
      await logHistory(env, copy.creator_id, null, 'lend_created_approved', copy.title);
    }
    if (copy.request_id) {
      await env.DB.prepare("UPDATE lend_requests SET status = 'fulfilled', updated_at = ? WHERE id = ?").bind(t, copy.request_id).run();
    }
    await lendPromote(env, copy.book_key);
  } else {
    await env.DB.prepare(
      "UPDATE lend_copies SET status = 'rejected', decided_at = ?, decided_by = ?, note = ?, updated_at = ? WHERE id = ?"
    ).bind(t, user.id, note, t, copy.id).run();
    await logHistory(env, copy.owner_id, null, 'lend_rejected', copy.title);
    if (copy.request_id) {
      await env.DB.prepare("UPDATE lend_requests SET status = 'open', updated_at = ? WHERE id = ?").bind(t, copy.request_id).run();
    }
  }
  return json({ ok: true, approved: approve });
}

// ---------- router ----------
// ---------- admin panel + book packages + quiz (2026-12-23) ----------
// Admin uploads a book package (see docs/book-package.md) from /admin/;
// files go to R2 (LEND_R2 bucket, books/ prefix), metadata + quiz +
// leaderboard to D1. Only OWNER_EMAIL may publish — checked server-side.
const ADMIN_MAX_EPUB = 50 * 1024 * 1024;
const ADMIN_MAX_COVER = 5 * 1024 * 1024;
const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,119}$/;

async function ensureAdminTables(env) {
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS published_books (
      slug TEXT PRIMARY KEY, title TEXT NOT NULL, title_en TEXT, author TEXT,
      translator TEXT, creator TEXT, category TEXT, categories TEXT,
      language TEXT, description TEXT, year INTEGER,
      full_key TEXT, summary_key TEXT, cover_key TEXT,
      full_size INTEGER, summary_size INTEGER, quiz_count INTEGER NOT NULL DEFAULT 0,
      chapters_json TEXT, cross_links_json TEXT, updated_at INTEGER NOT NULL,
      series TEXT, series_en TEXT, series_order INTEGER,
      publisher TEXT, publisher_en TEXT)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS quiz_questions (
      book_id TEXT NOT NULL, idx INTEGER NOT NULL, q TEXT NOT NULL,
      options_json TEXT NOT NULL, answer INTEGER NOT NULL,
      explain TEXT, ref TEXT, ref_type TEXT, section TEXT,
      PRIMARY KEY (book_id, idx))`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS quiz_leaderboard (
      id INTEGER PRIMARY KEY AUTOINCREMENT, book_id TEXT NOT NULL,
      user_id TEXT NOT NULL, display_name TEXT NOT NULL,
      score INTEGER NOT NULL, total INTEGER NOT NULL,
      time_seconds INTEGER NOT NULL, created_at INTEGER NOT NULL,
      section TEXT NOT NULL DEFAULT '')`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_quiz_lb ON quiz_leaderboard(book_id, score DESC, time_seconds ASC)'),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS admin_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT, admin_email TEXT NOT NULL,
      action TEXT NOT NULL, slug TEXT, detail TEXT, created_at INTEGER NOT NULL)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS removed_books (
      slug TEXT PRIMARY KEY, replaced_by TEXT, removed_at INTEGER NOT NULL)`),
    // Admin edit-information overlay: instant dynamic edits for any book
    // (static or package-published); static sync folds them into _books/*.md.
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS book_overrides (
      slug TEXT PRIMARY KEY, title TEXT, title_en TEXT, author TEXT,
      translator TEXT, category TEXT, categories TEXT, language TEXT,
      description TEXT, year INTEGER, updated_at INTEGER NOT NULL,
      series TEXT, series_en TEXT, series_order INTEGER,
      publisher TEXT, publisher_en TEXT)`),
  ]);
  // Section columns for quiz sections (2026-12-25); existing D1 tables
  // predate them, so add idempotently (duplicate-column errors ignored).
  for (const sql of [
    'ALTER TABLE quiz_questions ADD COLUMN section TEXT',
    "ALTER TABLE quiz_leaderboard ADD COLUMN section TEXT NOT NULL DEFAULT ''",
    'CREATE INDEX IF NOT EXISTS idx_quiz_lb_section ON quiz_leaderboard(book_id, section, score DESC, time_seconds ASC)',
    // Series profile fields (2026-12-25): package book.json series /
    // series_en / series_order, stored so /api/catalogue/dynamic can feed
    // the static series pages at sync time.
    'ALTER TABLE published_books ADD COLUMN series TEXT',
    'ALTER TABLE published_books ADD COLUMN series_en TEXT',
    'ALTER TABLE published_books ADD COLUMN series_order INTEGER',
    'ALTER TABLE book_overrides ADD COLUMN series TEXT',
    'ALTER TABLE book_overrides ADD COLUMN series_en TEXT',
    'ALTER TABLE book_overrides ADD COLUMN series_order INTEGER',
    // Publisher profile fields (2026-12-27): package book.json publisher /
    // publisher_en (print publisher), stored so /api/catalogue/dynamic can
    // feed the automatic publisher profiles like series.
    'ALTER TABLE published_books ADD COLUMN publisher TEXT',
    'ALTER TABLE published_books ADD COLUMN publisher_en TEXT',
    'ALTER TABLE book_overrides ADD COLUMN publisher TEXT',
    'ALTER TABLE book_overrides ADD COLUMN publisher_en TEXT',
  ]) { try { await env.DB.prepare(sql).run(); } catch (e) { /* already exists */ } }
}
function isAdminUser(user) {
  return !!user && String(user.email || '').toLowerCase() === OWNER_EMAIL;
}
async function adminLog(env, user, action, slug, detail) {
  try {
    await env.DB.prepare('INSERT INTO admin_log (admin_email, action, slug, detail, created_at) VALUES (?, ?, ?, ?, ?)')
      .bind(user.email, action, slug || null, String(detail || '').slice(0, 1000), now()).run();
  } catch (e) { /* log must never break publish */ }
}
function fileUrl(request, slug, kind, version) {
  // Real extension on purpose: reader.html only boots URLs ending in
  // .epub/.opf, so extension-less /full and /summary were rejected with
  // "preview not possible" even though the file itself served fine.
  const ext = kind === 'cover' ? '.jpg' : '.epub';
  let url = new URL(request.url).origin + '/api/files/' + slug + '/' + kind + ext;
  // Cover URLs are versioned by the publish timestamp: re-uploading a
  // package in the admin panel changes cover_url, so browsers, the
  // service worker and CDNs fetch the new cover.jpg immediately instead
  // of serving the previous edition's cover from cache. EPUB URLs stay
  // unversioned (reader.html checks the .epub suffix).
  if (kind === 'cover' && version) url += '?v=' + encodeURIComponent(version);
  return url;
}
function extrasPayload(request, row) {
  let cross = [], cats = [];
  try { cross = JSON.parse(row.cross_links_json || '[]'); } catch (e) {}
  try { cats = JSON.parse(row.categories || '[]'); } catch (e) {}
  if (!Array.isArray(cats) || !cats.length) cats = row.category ? [row.category] : [];
  return {
    slug: row.slug, title: row.title, title_en: row.title_en, author: row.author,
    translator: row.translator, creator: row.creator, category: row.category,
    categories: cats, edited: !!row.edited,
    language: row.language, description: row.description, year: row.year,
    series: row.series || null, series_en: row.series_en || null,
    series_order: (row.series_order === undefined ? null : row.series_order),
    publisher: row.publisher || null, publisher_en: row.publisher_en || null,
    has_summary: !!row.summary_key, has_quiz: row.quiz_count > 0,
    quiz_count: row.quiz_count,
    full_url: row.full_key ? fileUrl(request, row.slug, 'full') : null,
    summary_url: row.summary_key ? fileUrl(request, row.slug, 'summary') : null,
    cover_url: row.cover_key ? fileUrl(request, row.slug, 'cover', row.updated_at) : null,
    full_download_url: row.full_key ? fileUrl(request, row.slug, 'full') + '?download=1' : null,
    summary_download_url: row.summary_key ? fileUrl(request, row.slug, 'summary') + '?download=1' : null,
    full_size: row.full_size, summary_size: row.summary_size,
    cross_links: cross, removed: false, updated_at: row.updated_at,
  };
}
async function getPublished(env, slug) {
  await ensureAdminTables(env);
  return env.DB.prepare('SELECT * FROM published_books WHERE slug = ?').bind(slug).first();
}
function validateBookJson(b) {
  if (!b || typeof b !== 'object') return 'book.json is not an object.';
  if (!SLUG_RE.test(String(b.slug || ''))) return 'book.json: slug must be lowercase letters, digits, hyphens.';
  if (!cleanStr(b.title, 300)) return 'book.json: title is required.';
  if (!cleanStr(b.author, 300)) return 'book.json: author is required.';
  if (!cleanStr(b.category, 100)) return 'book.json: category is required.';
  if (b.series != null && !cleanStr(b.series, 300)) return 'book.json: series must be a non-empty string.';
  if (b.series_en != null && !cleanStr(b.series_en, 300)) return 'book.json: series_en must be a non-empty string.';
  if (b.series_en != null && !b.series) return 'book.json: series_en requires series.';
  if (b.series_order != null) {
    if (!Number.isInteger(b.series_order) || b.series_order < 1 || b.series_order > 999)
      return 'book.json: series_order must be an integer 1-999.';
    if (!b.series) return 'book.json: series_order requires series.';
  }
  if (b.publisher != null && !cleanStr(b.publisher, 300)) return 'book.json: publisher must be a non-empty string.';
  if (b.publisher_en != null && !cleanStr(b.publisher_en, 300)) return 'book.json: publisher_en must be a non-empty string.';
  if (b.publisher_en != null && !b.publisher) return 'book.json: publisher_en requires publisher.';
  const a = b.actions || {};
  if (a.replace_slug && !SLUG_RE.test(a.replace_slug)) return 'actions.replace_slug is invalid.';
  for (const s of (a.remove_slugs || [])) if (!SLUG_RE.test(s)) return 'actions.remove_slugs contains an invalid slug.';
  for (const c of (a.cross_links || [])) if (!c || !SLUG_RE.test(String(c.slug || ''))) return 'actions.cross_links contains an invalid slug.';
  return null;
}
function validateQuiz(qz) {
  if (!qz || !Array.isArray(qz.questions) || !qz.questions.length) return 'quiz.json: questions array is required.';
  if (qz.questions.length > 500) return 'quiz.json: too many questions (max 500).';
  for (let i = 0; i < qz.questions.length; i++) {
    const q = qz.questions[i];
    if (!q || !cleanStr(q.q, 1000)) return 'quiz.json question ' + (i + 1) + ': q is required.';
    if (!Array.isArray(q.options) || q.options.length !== 4 || q.options.some(o => !cleanStr(o, 500)))
      return 'quiz.json question ' + (i + 1) + ': exactly 4 non-empty options required.';
    if (!Number.isInteger(q.answer) || q.answer < 0 || q.answer > 3)
      return 'quiz.json question ' + (i + 1) + ': answer must be 0-3.';
    if (q.section != null && !cleanStr(q.section, 200))
      return 'quiz.json question ' + (i + 1) + ': section must be a non-empty string.';
  }
  return null;
}
async function checkEpub(file) {
  if (!file || typeof file.arrayBuffer !== 'function') return 'missing file';
  if (file.size > ADMIN_MAX_EPUB) return 'file over 50 MB limit';
  if (file.size < 1000) return 'file too small to be an EPUB';
  const head = new Uint8Array(await file.slice(0, 512).arrayBuffer());
  if (!(head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04)) return 'not a zip/EPUB file';
  const headText = new TextDecoder('latin1').decode(head);
  if (!headText.includes('mimetype') || !headText.includes('application/epub+zip'))
    return 'EPUB mimetype entry missing (mimetype must be first, stored)';
  return null;
}

// The admin panel itself is served ONLY by this Worker, ONLY to a session
// whose email is OWNER_EMAIL. Signed-out visitors and every other account
// get a plain 404 — the panel, its markup and its upload code do not exist
// as public static assets anywhere on the site.
const ADMIN_PANEL_HTML = "<!DOCTYPE html><html lang=\"bn\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"><meta name=\"robots\" content=\"noindex, nofollow\"><title>অ্যাডমিন — বই আপলোড — Our Boighar</title><style>body{margin:0;font-family:system-ui,-apple-system,'Segoe UI',sans-serif;background:#f7faf7}@media(prefers-color-scheme:dark){body{background:#141714}}\n  .ob-admin{--ob-green:#006400;--ob-bg:#fff;--ob-fg:#1a1a1a;--ob-muted:#5b6b5b;--ob-border:#d8e2d8;--ob-soft:#eef5ee;--ob-red:#b00020;max-width:760px;margin:0 auto;padding:20px 14px 48px;color:var(--ob-fg)}\n  html.dark .ob-admin{--ob-bg:#1c1f1c;--ob-fg:#ecefec;--ob-muted:#a9b8a9;--ob-border:#39423a;--ob-soft:#242b24;--ob-red:#ff8a80}\n  .ob-admin .ob-hidden{display:none!important}\n  .ob-admin h1{color:var(--ob-green);font-size:26px;margin:8px 0 4px;line-height:1.4}\n  html.dark .ob-admin h1{color:#7fc97f}\n  .ob-admin .ob-sub{color:var(--ob-muted);margin:0 0 18px;line-height:1.65}\n  .ob-admin .ob-card{border:1px solid var(--ob-border);background:var(--ob-bg);border-radius:16px;padding:18px;margin:0 0 16px}\n  .ob-admin .ob-card h2{font-size:18px;margin:0 0 10px;color:var(--ob-green)}\n  html.dark .ob-admin .ob-card h2{color:#7fc97f}\n  .ob-admin .ob-btn{display:inline-block;width:100%;box-sizing:border-box;text-align:center;padding:14px;border:0;border-radius:12px;background:var(--ob-green);color:#fff;font-size:16px;font-weight:700;cursor:pointer;text-decoration:none}\n  .ob-admin .ob-btn[disabled]{opacity:.45;cursor:not-allowed}\n  .ob-admin .ob-btn-alt{background:var(--ob-bg);color:var(--ob-green);border:2px solid var(--ob-green)}\n  html.dark .ob-admin .ob-btn-alt{color:#7fc97f;border-color:#7fc97f}\n  .ob-admin code{background:var(--ob-soft);padding:1px 6px;border-radius:6px;font-size:14px}\n  .ob-admin ul{margin:6px 0;padding-left:22px;line-height:1.7}\n  .ob-msg{border-radius:12px;padding:12px 16px;margin:0 0 14px;line-height:1.65;border:1px solid var(--ob-border)}\n  .ob-msg-err{border-color:var(--ob-red);color:var(--ob-red)}\n  .ob-msg-warn{background:var(--ob-soft)}\n  .ob-preview-head{display:flex;gap:16px;align-items:flex-start}\n  .ob-preview-head img{width:104px;border-radius:10px;box-shadow:0 4px 14px rgba(0,0,0,.22)}\n  .ob-preview-head h3{margin:0 0 2px;font-size:21px;line-height:1.45}\n  .ob-preview-head .ob-author{font-weight:700;margin:0}\n  .ob-preview-head .ob-meta{color:var(--ob-muted);font-size:14px;margin:2px 0 0}\n  .ob-preview-desc{line-height:1.75;margin:14px 0 0}\n  .ob-three{display:flex;flex-wrap:wrap;gap:10px;margin:16px 0 4px}\n  .ob-three .ob-btn{flex:1 1 150px;width:auto}\n  .ob-progress{height:12px;background:var(--ob-soft);border-radius:99px;overflow:hidden;margin:10px 0 6px}\n  .ob-progress i{display:block;height:100%;width:0;background:var(--ob-green);transition:width .25s}\n  .ob-file-label{display:block;border:2px dashed var(--ob-green);border-radius:14px;padding:22px 14px;text-align:center;cursor:pointer;font-weight:700;line-height:1.7}\n  .ob-file-label input{display:block;margin:10px auto 0;max-width:100%}\n  @media(max-width:520px){.ob-preview-head{flex-direction:column}.ob-preview-head img{width:132px}}\n</style></head><body><main class=\"ob-admin\">\n  <div id=\"ob-admin-loading\" class=\"ob-card\">লোড হচ্ছে…</div>\n\n  <div id=\"ob-admin-signed-out\" class=\"ob-card ob-hidden\">\n    <h2>সাইন ইন করুন</h2>\n    <p>চালিয়ে যেতে Google দিয়ে সাইন ইন করুন।</p>\n    <a id=\"ob-google-login\" class=\"ob-btn\" href=\"#\">Google দিয়ে সাইন ইন করুন</a>\n  </div>\n\n  <div id=\"ob-admin-denied\" class=\"ob-card ob-hidden\">\n    <h2>অ্যাক্সেস নেই</h2>\n    <p>এই অ্যাকাউন্টের জন্য অ্যাক্সেস নেই।</p>\n    <a class=\"ob-btn ob-btn-alt\" href=\"{{ '/' | relative_url }}\">বইঘরে ফিরুন</a>\n  </div>\n\n  <div id=\"ob-admin-main\" class=\"ob-hidden\">\n  <h1>অ্যাডমিন — বই আপলোড</h1>\n  <p class=\"ob-sub\">একটি জিপ ফাইলে পূর্ণ বই, সংক্ষেপ, কুইজ ও কভার দিয়ে প্রকাশ করুন।\n    জিপের মূলে (root) থাকবে: <code>book.json</code>, <code>full.epub</code>, <code>cover.jpg</code> (আবশ্যক);\n    <code>summary.epub</code>, <code>quiz.json</code>, <code>chapters.json</code> (ঐচ্ছিক)।</p>\n\n    <p id=\"ob-admin-who\" class=\"ob-sub\"></p>\n\n    <div class=\"ob-card\">\n      <h2>১. জিপ ফাইল বাছুন</h2>\n      <label class=\"ob-file-label\">\n        বইয়ের জিপ ফাইল বাছুন\n        <input type=\"file\" id=\"ob-zip-input\" accept=\".zip,application/zip\">\n      </label>\n      <p id=\"ob-zip-name\" class=\"ob-sub\" style=\"margin:10px 0 0\"></p>\n    </div>\n\n    <div id=\"ob-admin-messages\"></div>\n\n    <div id=\"ob-admin-preview\" class=\"ob-card ob-hidden\">\n      <h2>২. প্রিভিউ</h2>\n      <div class=\"ob-preview-head\">\n        <img id=\"ob-preview-cover\" alt=\"বইয়ের কভার\">\n        <div>\n          <h3 id=\"ob-preview-title\"></h3>\n          <p id=\"ob-preview-author\" class=\"ob-author\"></p>\n          <p id=\"ob-preview-meta\" class=\"ob-meta\"></p>\n        </div>\n      </div>\n      <p id=\"ob-preview-desc\" class=\"ob-preview-desc\"></p>\n      <div class=\"ob-three\">\n        <button type=\"button\" id=\"ob-btn-full\" class=\"ob-btn\">পূর্ণ বই পড়ুন</button>\n        <button type=\"button\" id=\"ob-btn-summary\" class=\"ob-btn ob-btn-alt\">সংক্ষেপ পড়ুন</button>\n        <button type=\"button\" id=\"ob-btn-quiz\" class=\"ob-btn ob-btn-alt\">কুইজ খেলুন</button>\n      </div>\n      <h2 style=\"margin-top:18px\">ফাইলসমূহ</h2>\n      <ul id=\"ob-preview-files\"></ul>\n      <h2 style=\"margin-top:14px\">প্রকাশের কাজ</h2>\n      <ul id=\"ob-preview-actions\"></ul>\n    </div>\n\n    <div class=\"ob-card\">\n      <h2>৩. প্রকাশ করুন</h2>\n      <button type=\"button\" id=\"ob-publish-btn\" class=\"ob-btn\" disabled>প্রকাশ করুন</button>\n      <div id=\"ob-upload-progress\" class=\"ob-hidden\">\n        <div class=\"ob-progress\"><i id=\"ob-upload-bar\"></i></div>\n        <p id=\"ob-upload-label\" class=\"ob-sub\" style=\"margin:0\">আপলোড হচ্ছে…</p>\n      </div>\n    </div>\n\n    <div id=\"ob-admin-result\" class=\"ob-card ob-hidden\">\n      <h2>ফলাফল</h2>\n      <div id=\"ob-result-body\"></div>\n    </div>\n  </div>\n</main><script>window.OB_CONFIG={apiBase:'https://our-boighar-api.towfiqulislam1010.workers.dev',baseurl:'/our-boighar'};</script><script>/* Our Boighar — admin zip upload (Chunk B frontend).\n   Parses the book zip in the browser (no CDN): central-directory reader +\n   DecompressionStream('deflate-raw'). Validates, previews, then POSTs\n   multipart to /api/admin/publish with the Bearer token (ob_api_token). */\n(function () {\n  'use strict';\n  var API_BASE = (window.OB_CONFIG && window.OB_CONFIG.apiBase) ||\n    'https://our-boighar-api.towfiqulislam1010.workers.dev';\n  var BASEURL = (window.OB_CONFIG && window.OB_CONFIG.baseurl) || '/our-boighar';\n  var ALLOWED = ['book.json', 'full.epub', 'summary.epub', 'quiz.json', 'chapters.json', 'cover.jpg'];\n  var REQUIRED = ['book.json', 'full.epub', 'cover.jpg'];\n  var LIMITS = { zip: 80 * 1024 * 1024, 'full.epub': 60 * 1024 * 1024, 'summary.epub': 60 * 1024 * 1024,\n                 'cover.jpg': 5 * 1024 * 1024, 'book.json': 2 * 1024 * 1024,\n                 'quiz.json': 2 * 1024 * 1024, 'chapters.json': 2 * 1024 * 1024 };\n  var BN = { '0': '০', '1': '১', '2': '২', '3': '৩', '4': '৪', '5': '৫', '6': '৬', '7': '৭', '8': '৮', '9': '৯' };\n  function bn(n) { return String(n).replace(/[0-9]/g, function (d) { return BN[d]; }); }\n  function esc(s) {\n    return String(s == null ? '' : s).replace(/[&<>\"]/g, function (c) {\n      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;' }[c];\n    });\n  }\n  function $(id) { return document.getElementById(id); }\n  function show(id, on) { var el = $(id); if (el) el.classList.toggle('ob-hidden', !on); }\n  function token() { try { return window.__OB_TOKEN || localStorage.getItem('ob_api_token') || ''; } catch (e) { return window.__OB_TOKEN || ''; } }\n  function fmtSize(n) {\n    if (n < 1024) return bn(n) + ' B';\n    if (n < 1024 * 1024) return bn((n / 1024).toFixed(1)) + ' KB';\n    return bn((n / 1048576).toFixed(2)) + ' MB';\n  }\n\n  /* Capture a token handed back by the Google login redirect, if present\n     (boighar-api.js normally does this; harmless if it already ran). */\n  (function captureToken() {\n    try {\n      var q = new URLSearchParams(location.search);\n      var h = new URLSearchParams(location.hash.replace(/^#/, ''));\n      var t = q.get('token') || q.get('auth_token') || h.get('token') || h.get('auth_token');\n      if (t && t.length > 20) {\n        localStorage.setItem('ob_api_token', t);\n        q.delete('token'); q.delete('auth_token');\n        history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : ''));\n      }\n    } catch (e) {}\n  })();\n\n  /* ---------- minimal zip reader ---------- */\n  var CRC_TABLE = null;\n  function crc32(bytes) {\n    if (!CRC_TABLE) {\n      CRC_TABLE = [];\n      for (var n = 0; n < 256; n++) {\n        var c = n;\n        for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);\n        CRC_TABLE[n] = c >>> 0;\n      }\n    }\n    var crc = 0xFFFFFFFF;\n    for (var i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);\n    return (crc ^ 0xFFFFFFFF) >>> 0;\n  }\n\n  function parseZip(buf) {\n    var view = new DataView(buf);\n    var bytes = new Uint8Array(buf);\n    if (buf.byteLength < 22) throw new Error('ফাইলটি জিপ নয় (খুব ছোট)।');\n    var eocd = -1, start = Math.max(0, buf.byteLength - 65557);\n    for (var i = buf.byteLength - 22; i >= start; i--) {\n      if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }\n    }\n    if (eocd < 0) throw new Error('জিপের শেষাংশ (EOCD) পাওয়া যায়নি — ফাইলটি নষ্ট বা জিপ নয়।');\n    var count = view.getUint16(eocd + 10, true);\n    var cdOff = view.getUint32(eocd + 16, true);\n    if (count === 0xFFFF || cdOff === 0xFFFFFFFF) throw new Error('ZIP64 এই পেজে সমর্থিত নয়।');\n    var entries = [], p = cdOff, totalUncomp = 0;\n    for (var e = 0; e < count; e++) {\n      if (p + 46 > buf.byteLength || view.getUint32(p, true) !== 0x02014b50)\n        throw new Error('জিপের কেন্দ্রীয় তালিকা নষ্ট।');\n      var method = view.getUint16(p + 10, true);\n      var crc = view.getUint32(p + 16, true);\n      var comp = view.getUint32(p + 20, true);\n      var uncomp = view.getUint32(p + 24, true);\n      var nameLen = view.getUint16(p + 28, true);\n      var extraLen = view.getUint16(p + 30, true);\n      var commentLen = view.getUint16(p + 32, true);\n      var localOff = view.getUint32(p + 42, true);\n      var name = new TextDecoder('utf-8').decode(bytes.subarray(p + 46, p + 46 + nameLen));\n      totalUncomp += uncomp;\n      if (totalUncomp > 200 * 1024 * 1024) throw new Error('জিপ খুললে অস্বাভাবিক বড় হয় — বাতিল করা হলো।');\n      entries.push({ name: name, method: method, crc: crc, comp: comp, uncomp: uncomp, localOff: localOff });\n      p += 46 + nameLen + extraLen + commentLen;\n    }\n    return { view: view, bytes: bytes, entries: entries };\n  }\n\n  function extract(zip, entry) {\n    var view = zip.view, p = entry.localOff;\n    if (p + 30 > zip.bytes.length || view.getUint32(p, true) !== 0x04034b50)\n      return Promise.reject(new Error('“' + entry.name + '” এর লোকাল হেডার নষ্ট।'));\n    var nameLen = view.getUint16(p + 26, true);\n    var extraLen = view.getUint16(p + 28, true);\n    var dataStart = p + 30 + nameLen + extraLen;\n    var raw = zip.bytes.subarray(dataStart, dataStart + entry.comp);\n    var done = function (out) {\n      if (out.length !== entry.uncomp) throw new Error('“' + entry.name + '” এর আকার মিলছে না।');\n      if (entry.crc && crc32(out) !== entry.crc) throw new Error('“' + entry.name + '” এর CRC মিলছে না — ফাইল নষ্ট।');\n      return out;\n    };\n    if (entry.method === 0) return Promise.resolve(done(new Uint8Array(raw)));\n    if (entry.method === 8) {\n      if (typeof DecompressionStream === 'undefined')\n        return Promise.reject(new Error('এই ব্রাউজারে DecompressionStream নেই — হালনাগাদ Chrome/Edge/Firefox ব্যবহার করুন।'));\n      var stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));\n      return new Response(stream).arrayBuffer().then(function (ab) { return done(new Uint8Array(ab)); });\n    }\n    return Promise.reject(new Error('“' + entry.name + '” এর কমপ্রেশন পদ্ধতি (' + entry.method + ') সমর্থিত নয়।'));\n  }\n\n  /* ---------- validation ---------- */\n  var SLUG_RE = /^[a-z0-9][a-z0-9-]*$/;\n  function isStr(v) { return typeof v === 'string' && v.trim().length > 0; }\n  function slugList(v) {\n    if (!v) return [];\n    var arr = Array.isArray(v) ? v : [v];\n    return arr.map(function (x) { return typeof x === 'string' ? x : (x && x.slug) || ''; }).filter(Boolean);\n  }\n\n  function validateBook(book, errors, warnings) {\n    if (!book || typeof book !== 'object' || Array.isArray(book)) { errors.push('book.json একটি অবজেক্ট হতে হবে।'); return; }\n    if (!isStr(book.title)) errors.push('book.json: title (বইয়ের নাম) আবশ্যক।');\n    if (!isStr(book.author)) errors.push('book.json: author (লেখক) আবশ্যক।');\n    var slug = book.slug || book.book_id || book.id || '';\n    if (!slug) warnings.push('book.json: slug নেই — সার্ভার title_en থেকে তৈরি করবে কিনা নিশ্চিত নন; slug দেওয়াই ভালো।');\n    else if (!SLUG_RE.test(slug)) errors.push('book.json: slug শুধু ছোট হাতের ইংরেজি অক্ষর, সংখ্যা ও হাইফেন হতে পারবে: ' + slug);\n    ['title_en', 'category', 'description', 'language', 'creator', 'series', 'series_en', 'publisher', 'publisher_en'].forEach(function (k) {\n      if (book[k] != null && typeof book[k] !== 'string') errors.push('book.json: ' + k + ' লেখা (string) হতে হবে।');\n    });\n    if (book.categories != null && !Array.isArray(book.categories)) errors.push('book.json: categories তালিকা হতে হবে।');\n    if (book.series_order != null && (!Number.isInteger(book.series_order) || book.series_order < 1 || book.series_order > 999))\n      errors.push('book.json: series_order ১–৯৯৯ এর মধ্যে পূর্ণসংখ্যা হতে হবে।');\n    if (book.publisher_en && !book.publisher)\n      errors.push('book.json: publisher_en দিলে publisher-ও দিতে হবে।');\n    if ((book.series_en || book.series_order != null) && !book.series)\n      errors.push('book.json: series_en/series_order দিলে series-ও দিতে হবে।');\n    slugList((book.actions || {}).replace_slug || book.replace || book.replaces).concat(slugList((book.actions || {}).remove_slugs || book.remove || book.removes)).forEach(function (s) {\n      if (!SLUG_RE.test(s)) errors.push('book.json: replace/remove-এ অবৈধ slug: ' + s);\n    });\n    ((book.actions && Array.isArray(book.actions.cross_links)) ? book.actions.cross_links : (Array.isArray(book.cross_links) ? book.cross_links : [])).forEach(function (c, i) {\n      var s = typeof c === 'string' ? c : c && c.slug;\n      if (!s || !SLUG_RE.test(s)) errors.push('book.json: cross_links[' + bn(i) + ']-এ বৈধ slug নেই।');\n    });\n    if (slug && slugList((book.actions || {}).remove_slugs || book.remove || book.removes).indexOf(slug) >= 0)\n      errors.push('book.json: নিজের slug-ই remove তালিকায় আছে।');\n  }\n\n  function validateQuiz(quiz, errors, warnings) {\n    var qs = Array.isArray(quiz) ? quiz : quiz && quiz.questions;\n    if (!Array.isArray(qs) || !qs.length) { errors.push('quiz.json: questions তালিকা খালি বা নেই।'); return 0; }\n    qs.forEach(function (q, i) {\n      var at = 'quiz.json প্রশ্ন ' + bn(i + 1) + ': ';\n      if (!q || !isStr(q.q || q.question)) errors.push(at + 'প্রশ্নের লেখা (q) নেই।');\n      if (!Array.isArray(q.options) || q.options.length < 2 || q.options.length > 6 ||\n          q.options.some(function (o) { return !isStr(o); }))\n        errors.push(at + 'options-এ ২–৬টি লেখা থাকতে হবে।');\n      var ans = (q.answer != null) ? q.answer : q.correct_index;\n      if (!Number.isInteger(ans) || !Array.isArray(q.options) || ans < 0 || ans >= q.options.length)\n        errors.push(at + 'answer সঠিক অপশনের নম্বর (০ থেকে) হতে হবে।');\n      if (!isStr(q.explain)) warnings.push(at + 'explain (ব্যাখ্যা) নেই।');\n      if (!isStr(q.ref)) warnings.push(at + 'ref (কুরআন/হাদিসের সূত্র) নেই।');\n    });\n    return qs.length;\n  }\n\n  function validateChapters(data, errors) {\n    var chs = Array.isArray(data) ? data : data && data.chapters;\n    if (!Array.isArray(chs) || !chs.length) { errors.push('chapters.json: chapters তালিকা খালি বা নেই।'); return 0; }\n    chs.forEach(function (c, i) {\n      var at = 'chapters.json অধ্যায় ' + bn(i + 1) + ': ';\n      if (!c || !isStr(c.title)) errors.push(at + 'title নেই।');\n      if (!isStr(c.summary)) errors.push(at + 'summary নেই।');\n      if (c.key_points != null && !Array.isArray(c.key_points) && typeof c.key_points !== 'string')\n        errors.push(at + 'key_points তালিকা বা লেখা হতে হবে।');\n    });\n    return chs.length;\n  }\n\n  function checkEpub(name, bytes, errors) {\n    try {\n      var zip = parseZip(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));\n      var mime = null;\n      zip.entries.forEach(function (e) { if (e.name === 'mimetype') mime = e; });\n      if (!mime) { errors.push(name + ': EPUB নয় — ভেতরে mimetype এন্ট্রি নেই।'); return Promise.resolve(); }\n      return extract(zip, mime).then(function (out) {\n        var text = new TextDecoder().decode(out).trim();\n        if (text.indexOf('application/epub+zip') !== 0)\n          errors.push(name + ': mimetype “application/epub+zip” নয় (' + esc(text.slice(0, 40)) + ')।');\n      }).catch(function (e) { errors.push(name + ': ' + e.message); });\n    } catch (e) {\n      errors.push(name + ': EPUB জিপ হিসেবে পড়া যায়নি — ' + e.message);\n      return Promise.resolve();\n    }\n  }\n\n  /* ---------- state + preview ---------- */\n  var state = null; // {files:{name:Uint8Array}, book, quizCount, chapterCount, coverUrl}\n\n  function renderMessages(errors, warnings) {\n    var box = $('ob-admin-messages');\n    var html = '';\n    if (errors.length) html += '<div class=\"ob-msg ob-msg-err\"><strong>সমস্যা (' + bn(errors.length) + 'টি) — ঠিক করে আবার জিপ বাছুন:</strong><ul>' +\n      errors.map(function (e) { return '<li>' + esc(e) + '</li>'; }).join('') + '</ul></div>';\n    if (warnings.length) html += '<div class=\"ob-msg ob-msg-warn\"><strong>সতর্কতা:</strong><ul>' +\n      warnings.map(function (e) { return '<li>' + esc(e) + '</li>'; }).join('') + '</ul></div>';\n    box.innerHTML = html;\n  }\n\n  function actionSummary(book) {\n    var items = [];\n    var rep = slugList((book.actions || {}).replace_slug || book.replace || book.replaces);\n    var rem = slugList((book.actions || {}).remove_slugs || book.remove || book.removes);\n    var cross = ((book.actions && Array.isArray(book.actions.cross_links)) ? book.actions.cross_links : (Array.isArray(book.cross_links) ? book.cross_links : [])).map(function (c) {\n      return typeof c === 'string' ? c : c.slug + (c.label ? ' (' + c.label + ')' : '');\n    });\n    if (rep.length) items.push('প্রতিস্থাপন (replace): ' + rep.join(', '));\n    if (rem.length) items.push('সরানো হবে (remove): ' + rem.join(', '));\n    if (cross.length) items.push('ক্রস-লিংক: ' + cross.join(', '));\n    if (book.publisher) items.push('প্রকাশক: ' + book.publisher + (book.publisher_en ? ' (' + book.publisher_en + ')' : ''));\n    if (book.series) items.push('সিরিজ: ' + book.series + (book.series_order ? ' — অংশ ' + bn(book.series_order) : ''));\n    return items.length ? items : ['কোনো replace/remove/cross-link নেই — নতুন বই হিসেবে যোগ হবে।'];\n  }\n\n  function renderPreview() {\n    var b = state.book;\n    var hasSummary = !!state.files['summary.epub'];\n    var hasQuiz = !!state.files['quiz.json'];\n    $('ob-preview-cover').src = state.coverUrl || '';\n    $('ob-preview-cover').style.display = state.coverUrl ? '' : 'none';\n    $('ob-preview-title').textContent = b.title || '';\n    $('ob-preview-author').textContent = b.author || '';\n    var cat = b.category || (Array.isArray(b.categories) ? b.categories.join(', ') : '');\n    $('ob-preview-meta').textContent = [cat, b.language, (b.slug || b.book_id || b.id || '')].filter(Boolean).join(' • ');\n    $('ob-preview-desc').textContent = b.description || '';\n    $('ob-btn-full').disabled = false;\n    $('ob-btn-summary').disabled = !hasSummary;\n    $('ob-btn-quiz').disabled = !hasQuiz;\n    $('ob-btn-quiz').textContent = hasQuiz ? 'কুইজ খেলুন (' + bn(state.quizCount) + 'টি প্রশ্ন)' : 'কুইজ খেলুন';\n    $('ob-preview-files').innerHTML = ALLOWED.filter(function (n) { return state.files[n]; }).map(function (n) {\n      return '<li>' + esc(n) + ' — ' + fmtSize(state.files[n].length) + '</li>';\n    }).join('') + (state.chapterCount ? '<li>অধ্যায় (সূচিপত্র): ' + bn(state.chapterCount) + 'টি</li>' : '');\n    $('ob-preview-actions').innerHTML = actionSummary(b).map(function (a) { return '<li>' + esc(a) + '</li>'; }).join('');\n    show('ob-admin-preview', true);\n    $('ob-publish-btn').disabled = false;\n  }\n\n  function handleZip(file) {\n    state = null;\n    show('ob-admin-preview', false);\n    show('ob-admin-result', false);\n    $('ob-publish-btn').disabled = true;\n    var errors = [], warnings = [];\n    if (!file) return;\n    if (file.size > LIMITS.zip) { renderMessages(['জিপ ফাইল ' + fmtSize(LIMITS.zip) + '-এর বেশি বড়।'], []); return; }\n    $('ob-zip-name').textContent = file.name + ' — ' + fmtSize(file.size);\n    file.arrayBuffer().then(function (buf) {\n      var zip = parseZip(buf);\n      var seen = {};\n      zip.entries.forEach(function (e) {\n        var name = e.name;\n        if (name.endsWith('/')) return; // directory entry\n        if (name.indexOf('__MACOSX/') === 0 || name === '.DS_Store') { warnings.push('অগ্রাহ্য করা হলো: ' + name); return; }\n        if (name.indexOf('..') >= 0 || name.indexOf('/') >= 0 || name.indexOf('\\\\') >= 0 || name.charAt(0) === '.') {\n          errors.push('অনুমোদিত নয় এমন পথ: ' + name + ' — সব ফাইল জিপের মূলেই (root) থাকতে হবে।'); return;\n        }\n        if (ALLOWED.indexOf(name) < 0) { errors.push('অনুমোদিত তালিকার বাইরের ফাইল: ' + name); return; }\n        if (seen[name]) { errors.push('একই ফাইল দুইবার আছে: ' + name); return; }\n        seen[name] = e;\n        if (e.uncomp > LIMITS[name]) errors.push(name + ' খুব বড় (' + fmtSize(e.uncomp) + ' > ' + fmtSize(LIMITS[name]) + ')।');\n        if (e.uncomp === 0) errors.push(name + ' খালি ফাইল।');\n      });\n      REQUIRED.forEach(function (n) { if (!seen[n]) errors.push('আবশ্যক ফাইল নেই: ' + n); });\n      if (errors.length) { renderMessages(errors, warnings); return null; }\n      var names = Object.keys(seen);\n      return Promise.all(names.map(function (n) {\n        return extract(zip, seen[n]).then(function (bytes) { return [n, bytes]; });\n      })).then(function (pairs) {\n        var files = {};\n        pairs.forEach(function (p) { files[p[0]] = p[1]; });\n        var dec = new TextDecoder('utf-8');\n        var book = null, quizCount = 0, chapterCount = 0;\n        try { book = JSON.parse(dec.decode(files['book.json'])); }\n        catch (e) { errors.push('book.json বৈধ JSON নয়: ' + e.message); }\n        if (book) validateBook(book, errors, warnings);\n        if (files['quiz.json']) {\n          try { quizCount = validateQuiz(JSON.parse(dec.decode(files['quiz.json'])), errors, warnings); }\n          catch (e) { errors.push('quiz.json বৈধ JSON নয়: ' + e.message); }\n        }\n        if (files['chapters.json']) {\n          try { chapterCount = validateChapters(JSON.parse(dec.decode(files['chapters.json'])), errors); }\n          catch (e) { errors.push('chapters.json বৈধ JSON নয়: ' + e.message); }\n        }\n        var cover = files['cover.jpg'];\n        if (!(cover[0] === 0xFF && cover[1] === 0xD8)) errors.push('cover.jpg আসল JPEG নয়।');\n        var epubChecks = [checkEpub('full.epub', files['full.epub'], errors)];\n        if (files['summary.epub']) epubChecks.push(checkEpub('summary.epub', files['summary.epub'], errors));\n        return Promise.all(epubChecks).then(function () {\n          renderMessages(errors, warnings);\n          if (errors.length) return;\n          state = { files: files, book: book, quizCount: quizCount, chapterCount: chapterCount,\n                    coverUrl: URL.createObjectURL(new Blob([cover], { type: 'image/jpeg' })) };\n          renderPreview();\n        });\n      });\n    }).catch(function (e) {\n      renderMessages([e.message || String(e)], warnings);\n    });\n  }\n\n  /* ---------- publish ---------- */\n  function publish() {\n    if (!state) return;\n    var btn = $('ob-publish-btn'), bar = $('ob-upload-bar'), wrap = $('ob-upload-progress');\n    btn.disabled = true;\n    show('ob-admin-result', false);\n    wrap.classList.remove('ob-hidden');\n    bar.style.width = '0%';\n    $('ob-upload-label').textContent = 'আপলোড হচ্ছে… ০%';\n    var dec = new TextDecoder('utf-8');\n    var fd = new FormData();\n    fd.append('book_json', dec.decode(state.files['book.json']));\n    fd.append('full', new Blob([state.files['full.epub']], { type: 'application/epub+zip' }), 'full.epub');\n    if (state.files['summary.epub'])\n      fd.append('summary', new Blob([state.files['summary.epub']], { type: 'application/epub+zip' }), 'summary.epub');\n    if (state.files['quiz.json']) fd.append('quiz', dec.decode(state.files['quiz.json']));\n    if (state.files['chapters.json']) fd.append('chapters', dec.decode(state.files['chapters.json']));\n    fd.append('cover', new Blob([state.files['cover.jpg']], { type: 'image/jpeg' }), 'cover.jpg');\n\n    var xhr = new XMLHttpRequest();\n    xhr.open('POST', API_BASE + '/api/admin/publish');\n    xhr.setRequestHeader('Authorization', 'Bearer ' + token());\n    xhr.upload.onprogress = function (ev) {\n      if (ev.lengthComputable) {\n        var pct = Math.round(ev.loaded / ev.total * 100);\n        bar.style.width = pct + '%';\n        $('ob-upload-label').textContent = 'আপলোড হচ্ছে… ' + bn(pct) + '%';\n      }\n    };\n    xhr.onload = function () {\n      btn.disabled = false;\n      var data = null;\n      try { data = JSON.parse(xhr.responseText); } catch (e) {}\n      if (xhr.status >= 200 && xhr.status < 300 && data && data.ok) {\n        bar.style.width = '100%';\n        $('ob-upload-label').textContent = 'সম্পন্ন হয়েছে।';\n        var urls = data.urls || {};\n        var link = function (label, url) {\n          if (!url) return '';\n          var href = /^https?:\\/\\//.test(url) ? url\n            : (url.indexOf('/api/') === 0 ? API_BASE + url : BASEURL + (url.charAt(0) === '/' ? url : '/' + url));\n          return '<li><a href=\"' + esc(href) + '\" target=\"_blank\" rel=\"noopener\">' + esc(label) + '</a></li>';\n        };\n        $('ob-result-body').innerHTML =\n          '<p><strong>প্রকাশিত হয়েছে:</strong> ' + esc(state.book.title || data.slug || '') +\n          (data.slug ? ' (<code>' + esc(data.slug) + '</code>)' : '') + '</p><ul>' +\n          link('বইয়ের পেজ', urls.page) + link('পূর্ণ বই (EPUB)', urls.full) +\n          link('সংক্ষেপ (EPUB)', urls.summary) + link('কভার', urls.cover) + '</ul>' +\n          (data.removed && data.removed.length ? '<p>সরানো হয়েছে: ' + esc(data.removed.join(', ')) + '</p>' : '') +\n          (data.cross_links && data.cross_links.length\n            ? '<p>ক্রস-লিংক: ' + esc(data.cross_links.map(function (c) { return typeof c === 'string' ? c : c.slug; }).join(', ')) + '</p>' : '');\n        show('ob-admin-result', true);\n      } else {\n        wrap.classList.add('ob-hidden');\n        var msg = (data && (data.error || data.message)) || ('সার্ভার ত্রুটি (' + bn(xhr.status) + ')');\n        renderMessages(['প্রকাশ করা যায়নি: ' + msg], []);\n      }\n    };\n    xhr.onerror = function () {\n      btn.disabled = false;\n      wrap.classList.add('ob-hidden');\n      renderMessages(['নেটওয়ার্ক সমস্যা — আবার চেষ্টা করুন।'], []);\n    };\n    xhr.send(fd);\n  }\n\n  /* ---------- auth gate ---------- */\n  function init() {\n    var login = $('ob-google-login');\n    if (login) login.href = API_BASE + '/api/auth/google?next=' + encodeURIComponent(location.pathname);\n    var input = $('ob-zip-input');\n    if (input) input.addEventListener('change', function () { handleZip(input.files[0]); });\n    var pub = $('ob-publish-btn');\n    if (pub) pub.addEventListener('click', publish);\n    fetch(API_BASE + '/api/admin/me', { headers: token() ? { 'Authorization': 'Bearer ' + token() } : {}, credentials: 'include' })\n      .then(function (r) {\n        show('ob-admin-loading', false);\n        if (r.status === 401) { show('ob-admin-signed-out', true); return null; }\n        if (r.status === 403 || r.status === 404) { show('ob-admin-denied', true); return null; }\n        return r.json().then(function (d) {\n          if (d && d.is_admin) {\n            show('ob-admin-main', true);\n            if (d.user && (d.user.name || d.user.email))\n              $('ob-admin-who').textContent = 'সাইন ইন: ' + (d.user.name || d.user.email);\n          } else show('ob-admin-denied', true);\n        });\n      })\n      .catch(function () {\n        show('ob-admin-loading', false);\n        renderMessages(['সার্ভারে পৌঁছানো যায়নি — ইন্টারনেট সংযোগ দেখে পেজটি আবার লোড করুন।'], []);\n        show('ob-admin-main', false);\n      });\n  }\n\n  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);\n  else init();\n})();\n</script></body></html>";
// Book manager (edit information + remove/restore) — injected into the
// owner-only panel above the upload card; never a public static asset.
const ADMIN_MANAGER_HTML = `<style>
.ob-mgr label{display:block;font-weight:700;margin:12px 0 5px}
.ob-mgr input[type=text],.ob-mgr input[type=search],.ob-mgr input[type=number],.ob-mgr textarea,.ob-mgr select{width:100%;box-sizing:border-box;padding:12px;border:1px solid var(--ob-border);border-radius:10px;background:var(--ob-bg);color:var(--ob-fg);font-size:16px;font-family:inherit}
.ob-mgr textarea{min-height:96px;line-height:1.65}
.ob-mgr-list{margin:12px 0 0;display:grid;gap:8px}
.ob-mgr-item{text-align:left;width:100%;box-sizing:border-box;padding:12px;border:1px solid var(--ob-border);border-radius:12px;background:var(--ob-bg);color:var(--ob-fg);cursor:pointer;font-family:inherit}
.ob-mgr-item strong{display:block;font-size:16px;line-height:1.45}
.ob-mgr-item span{display:block;color:var(--ob-muted);font-size:13px;margin-top:2px;line-height:1.5;word-break:break-all}
.ob-mgr-badge{display:inline-block!important;padding:1px 8px;border-radius:99px;background:var(--ob-soft);color:var(--ob-red)!important;font-weight:700}
.ob-btn-danger{background:var(--ob-red)!important;color:#fff!important}
.ob-mgr-row{display:flex;flex-wrap:wrap;gap:10px;margin-top:14px}
.ob-mgr-row .ob-btn{flex:1 1 150px;width:auto}
.ob-mgr-note{background:var(--ob-soft);border-radius:12px;padding:12px 14px;line-height:1.7;font-size:14px}
</style>
<div class="ob-card ob-mgr" id="ob-mgr">
  <h2>বই ব্যবস্থাপনা — তথ্য সম্পাদনা ও সরানো</h2>
  <p class="ob-sub">বই খুঁজে বাছুন, তারপর তথ্য বদলান অথবা বইটি সরান।</p>
  <div class="ob-mgr-note"><strong>সঙ্গে সঙ্গে কার্যকর:</strong> বইয়ের পেজে নতুন তথ্য / সরানো নোটিশ, কুইজ ও ডাইনামিক ক্যাটালগ।<br>
  <strong>পরের সিঙ্কে কার্যকর:</strong> স্ট্যাটিক পেজ, সার্চ, OPDS ও ফাইল মুছে ফেলা (sync-dynamic-catalogue)।</div>
  <label for="ob-mgr-search">বই খুঁজুন (নাম, লেখক বা slug)</label>
  <input type="search" id="ob-mgr-search" placeholder="যেমন: রিয়াদুস সালেহীন">
  <p id="ob-mgr-status" class="ob-sub" style="margin:10px 0 0">লোড হচ্ছে…</p>
  <div id="ob-mgr-list" class="ob-mgr-list"></div>

  <div id="ob-mgr-edit" class="ob-hidden">
    <h2 style="margin-top:22px">তথ্য সম্পাদনা</h2>
    <p class="ob-sub">Slug: <code id="ob-mgr-slug"></code> <span id="ob-mgr-removed-badge" class="ob-mgr-badge ob-hidden">সরানো হয়েছে</span></p>
    <label for="ob-mgr-title">বইয়ের নাম *</label>
    <input type="text" id="ob-mgr-title">
    <label for="ob-mgr-title-en">ইংরেজি নাম (title_en)</label>
    <input type="text" id="ob-mgr-title-en">
    <label for="ob-mgr-author">লেখক *</label>
    <input type="text" id="ob-mgr-author">
    <label for="ob-mgr-translator">অনুবাদক</label>
    <input type="text" id="ob-mgr-translator">
    <label for="ob-mgr-category">বিষয় / ক্যাটাগরি *</label>
    <input type="text" id="ob-mgr-category">
    <label for="ob-mgr-categories">সব ক্যাটাগরি (কমা দিয়ে আলাদা করুন)</label>
    <input type="text" id="ob-mgr-categories">
    <label for="ob-mgr-language">ভাষা</label>
    <select id="ob-mgr-language"><option value="bn">বাংলা (bn)</option><option value="en">English (en)</option></select>
    <label for="ob-mgr-year">প্রথম প্রকাশের বছর</label>
    <input type="number" id="ob-mgr-year" inputmode="numeric" placeholder="যেমন: 2010">
    <label for="ob-mgr-publisher">প্রকাশক (publisher)</label>
    <input type="text" id="ob-mgr-publisher" placeholder="যেমন: পিস পাবলিকেশন">
    <label for="ob-mgr-publisher-en">প্রকাশক ইংরেজিতে (publisher_en)</label>
    <input type="text" id="ob-mgr-publisher-en" placeholder="যেমন: Peace Publication">
    <label for="ob-mgr-series">সিরিজ (series)</label>
    <input type="text" id="ob-mgr-series">
    <label for="ob-mgr-series-en">সিরিজ ইংরেজিতে (series_en)</label>
    <input type="text" id="ob-mgr-series-en">
    <label for="ob-mgr-series-order">সিরিজের অংশ (series_order)</label>
    <input type="number" id="ob-mgr-series-order" inputmode="numeric" min="1" max="999">
    <label for="ob-mgr-description">বিবরণ</label>
    <textarea id="ob-mgr-description"></textarea>
    <div class="ob-mgr-row">
      <button type="button" id="ob-mgr-save" class="ob-btn">তথ্য সংরক্ষণ করুন</button>
      <a id="ob-mgr-page" class="ob-btn ob-btn-alt" href="#" target="_blank" rel="noopener">বইয়ের পেজ</a>
    </div>

    <h2 style="margin-top:26px;color:var(--ob-red)">বই সরান</h2>
    <p class="ob-sub">সরালে বইটি সঙ্গে সঙ্গে লুকিয়ে যাবে (পেজে সরানো নোটিশ, কুইজ/ফাইল বন্ধ)। তথ্য মুছে যাবে না — পরে ফিরিয়ে আনা যাবে। নিশ্চিত করতে slug টাইপ করুন: <code id="ob-mgr-confirm-hint"></code></p>
    <label for="ob-mgr-confirm">নিশ্চিতকরণ slug</label>
    <input type="text" id="ob-mgr-confirm" autocomplete="off" placeholder="slug টাইপ করুন">
    <div class="ob-mgr-row">
      <button type="button" id="ob-mgr-remove" class="ob-btn ob-btn-danger">বইটি সরান</button>
      <button type="button" id="ob-mgr-restore" class="ob-btn ob-btn-alt ob-hidden">বইটি ফিরিয়ে আনুন</button>
    </div>
  </div>
  <div id="ob-mgr-messages" style="margin-top:14px"></div>
</div>
<script>
(function () {
  'use strict';
  var API = 'https://our-boighar-api.towfiqulislam1010.workers.dev';
  var BN = {'0':'০','1':'১','2':'২','3':'৩','4':'৪','5':'৫','6':'৬','7':'৭','8':'৮','9':'৯'};
  function bn(n){return String(n).replace(/[0-9]/g,function(d){return BN[d];});}
  function $(id){return document.getElementById(id);}
  function esc(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];});}
  function token(){try{return localStorage.getItem('ob_api_token')||'';}catch(e){return '';}}
  var current = null, timer = null;
  function msg(text, err){
    $('ob-mgr-messages').innerHTML = text ? '<div class="ob-msg'+(err?' ob-msg-err':'')+'">'+esc(text)+'</div>' : '';
  }
  function api(path, opts){
    opts = opts || {};
    var headers = {'Content-Type':'application/json'};
    if (token()) headers['Authorization'] = 'Bearer ' + token();
    return fetch(API + path, {method: opts.method || 'GET', headers: headers,
      credentials: 'include', body: opts.body ? JSON.stringify(opts.body) : undefined})
      .then(function(r){ return r.json().catch(function(){return null;}).then(function(d){
        if (!r.ok) throw new Error((d && d.error) || ('HTTP ' + r.status));
        return d;
      });});
  }
  function render(books, total){
    $('ob-mgr-status').textContent = bn(total) + 'টি বই পাওয়া গেছে' + (total > books.length ? ' (প্রথম ' + bn(books.length) + 'টি দেখানো হচ্ছে)' : '');
    $('ob-mgr-list').innerHTML = books.map(function(b){
      return '<button type="button" class="ob-mgr-item" data-slug="'+esc(b.slug)+'"><strong>'+esc(b.title||b.slug)+
        (b.removed ? ' <span class="ob-mgr-badge">সরানো</span>' : '')+'</strong><span>'+
        esc([b.author, b.category, b.slug].filter(Boolean).join(' • '))+'</span></button>';
    }).join('') || '<p class="ob-sub">কোনো বই পাওয়া যায়নি।</p>';
    Array.prototype.forEach.call(document.querySelectorAll('.ob-mgr-item'), function(el){
      el.addEventListener('click', function(){
        var slug = el.getAttribute('data-slug');
        var b = books.filter(function(x){return x.slug===slug;})[0];
        if (b) select(b);
      });
    });
  }
  function load(q){
    $('ob-mgr-status').textContent = 'লোড হচ্ছে…';
    api('/api/admin/books' + (q ? '?q=' + encodeURIComponent(q) : ''))
      .then(function(d){ render(d.books || [], d.total || 0); })
      .catch(function(e){
        $('ob-mgr-status').textContent = '';
        msg('বইয়ের তালিকা আনা যায়নি: ' + e.message, true);
      });
  }
  function select(b){
    current = b;
    $('ob-mgr-edit').classList.remove('ob-hidden');
    $('ob-mgr-slug').textContent = b.slug;
    $('ob-mgr-confirm-hint').textContent = b.slug;
    $('ob-mgr-confirm').value = '';
    $('ob-mgr-removed-badge').classList.toggle('ob-hidden', !b.removed);
    $('ob-mgr-restore').classList.toggle('ob-hidden', !b.removed);
    $('ob-mgr-remove').classList.toggle('ob-hidden', !!b.removed);
    $('ob-mgr-title').value = b.title || '';
    $('ob-mgr-title-en').value = b.title_en || '';
    $('ob-mgr-author').value = b.author || '';
    $('ob-mgr-translator').value = b.translator || '';
    $('ob-mgr-category').value = b.category || '';
    $('ob-mgr-categories').value = (b.categories || []).join(', ');
    $('ob-mgr-language').value = b.language === 'en' ? 'en' : 'bn';
    $('ob-mgr-year').value = b.year == null ? '' : b.year;
    $('ob-mgr-description').value = b.description || '';
    $('ob-mgr-publisher').value = b.publisher || '';
    $('ob-mgr-publisher-en').value = b.publisher_en || '';
    $('ob-mgr-series').value = b.series || '';
    $('ob-mgr-series-en').value = b.series_en || '';
    $('ob-mgr-series-order').value = b.series_order == null ? '' : b.series_order;
    $('ob-mgr-page').href = b.page_url || '#';
    msg('');
    $('ob-mgr-edit').scrollIntoView({behavior:'smooth', block:'start'});
  }
  function init(){
    if (!$('ob-mgr')) return;
    $('ob-mgr-search').addEventListener('input', function(){
      clearTimeout(timer);
      var q = this.value.trim();
      timer = setTimeout(function(){ load(q); }, 350);
    });
    $('ob-mgr-save').addEventListener('click', function(){
      if (!current) return;
      var btn = this; btn.disabled = true;
      api('/api/admin/book/update', {method:'POST', body:{
        slug: current.slug,
        title: $('ob-mgr-title').value, title_en: $('ob-mgr-title-en').value,
        author: $('ob-mgr-author').value, translator: $('ob-mgr-translator').value,
        category: $('ob-mgr-category').value,
        categories: $('ob-mgr-categories').value.split(',').map(function(x){return x.trim();}).filter(Boolean),
        language: $('ob-mgr-language').value,
        year: $('ob-mgr-year').value === '' ? null : Number($('ob-mgr-year').value),
        description: $('ob-mgr-description').value,
        publisher: $('ob-mgr-publisher').value, publisher_en: $('ob-mgr-publisher-en').value,
        series: $('ob-mgr-series').value, series_en: $('ob-mgr-series-en').value,
        series_order: $('ob-mgr-series-order').value === '' ? null : Number($('ob-mgr-series-order').value)
      }}).then(function(d){
        btn.disabled = false;
        if (d.book) select(d.book);
        msg('তথ্য সংরক্ষিত হয়েছে। বইয়ের পেজে সঙ্গে সঙ্গে নতুন তথ্য দেখাবে; স্ট্যাটিক সার্চ/OPDS পরের সিঙ্কে হালনাগাদ হবে।');
        load($('ob-mgr-search').value.trim());
      }).catch(function(e){ btn.disabled = false; msg('সংরক্ষণ করা যায়নি: ' + e.message, true); });
    });
    $('ob-mgr-remove').addEventListener('click', function(){
      if (!current) return;
      if ($('ob-mgr-confirm').value.trim() !== current.slug){
        msg('নিশ্চিত করতে ঠিক slug টাইপ করুন: ' + current.slug, true); return;
      }
      var btn = this; btn.disabled = true;
      api('/api/admin/book/remove', {method:'POST', body:{slug: current.slug, confirm_slug: current.slug}})
        .then(function(){
          btn.disabled = false;
          current.removed = true; select(current);
          msg('বইটি সরানো হয়েছে। পেজে সরানো নোটিশ দেখাবে, কুইজ/ফাইল বন্ধ। স্ট্যাটিক ফাইল পরের সিঙ্কে মুছবে। ফিরিয়ে আনতে “বইটি ফিরিয়ে আনুন” চাপুন।');
          load($('ob-mgr-search').value.trim());
        }).catch(function(e){ btn.disabled = false; msg('সরানো যায়নি: ' + e.message, true); });
    });
    $('ob-mgr-restore').addEventListener('click', function(){
      if (!current) return;
      var btn = this; btn.disabled = true;
      api('/api/admin/book/restore', {method:'POST', body:{slug: current.slug}})
        .then(function(d){
          btn.disabled = false;
          if (d.book) select(d.book);
          msg('বইটি ফিরিয়ে আনা হয়েছে।');
          load($('ob-mgr-search').value.trim());
        }).catch(function(e){ btn.disabled = false; msg('ফিরিয়ে আনা যায়নি: ' + e.message, true); });
    });
    load('');
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
</script>
`;
function adminPanelHtml() {
  const marker = '<h2>১. জিপ ফাইল বাছুন</h2>';
  const at = ADMIN_PANEL_HTML.indexOf(marker);
  if (at < 0) return ADMIN_PANEL_HTML.replace('</main>', ADMIN_MANAGER_HTML + '</main>');
  const cardStart = ADMIN_PANEL_HTML.lastIndexOf('<div class="ob-card">', at);
  const insertAt = cardStart >= 0 ? cardStart : at;
  return ADMIN_PANEL_HTML.slice(0, insertAt) + ADMIN_MANAGER_HTML + ADMIN_PANEL_HTML.slice(insertAt);
}
async function handleAdminPanel(request, env) {
  const user = await getSessionUser(request, env);
  if (!isAdminUser(user)) return err('Not found.', 404);
  return new Response(adminPanelHtml(), {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex, nofollow',
      'Referrer-Policy': 'no-referrer',
    },
  });
}
async function handleAdminMe(request, env) {
  const user = await getSessionUser(request, env);
  if (!user) return err('Not signed in.', 401);
  if (!isAdminUser(user)) return err('Not found.', 404);
  return json({ user: publicUser(user), is_admin: true });
}
async function handleAdminPublish(request, env, user) {
  if (!isAdminUser(user)) return err('Not found.', 404);
  if (!env.LEND_R2) return err('Storage (R2) is not set up yet.', 503);
  await ensureAdminTables(env);
  let form;
  try { form = await request.formData(); } catch (e) { return err('Expected multipart form upload.'); }
  let book;
  try { book = JSON.parse(String(form.get('book_json') || '')); } catch (e) { return err('book_json is not valid JSON.'); }
  const bookErr = validateBookJson(book);
  if (bookErr) return err(bookErr);
  const slug = book.slug;
  const full = form.get('full'), summary = form.get('summary'), cover = form.get('cover');
  const fullErr = await checkEpub(full);
  if (fullErr) return err('full.epub: ' + fullErr);
  let summarySize = null;
  if (summary && summary.size) {
    const sErr = await checkEpub(summary);
    if (sErr) return err('summary.epub: ' + sErr);
    summarySize = summary.size;
  }
  if (!cover || !cover.size) return err('cover.jpg is required.');
  if (cover.size > ADMIN_MAX_COVER) return err('cover.jpg over 5 MB limit.');
  const coverHead = new Uint8Array(await cover.slice(0, 3).arrayBuffer());
  if (!(coverHead[0] === 0xff && coverHead[1] === 0xd8)) return err('cover.jpg must be a JPEG image.');
  let quiz = null;
  const quizRaw = form.get('quiz');
  if (quizRaw) {
    try { quiz = JSON.parse(String(quizRaw)); } catch (e) { return err('quiz.json is not valid JSON.'); }
    const qErr = validateQuiz(quiz);
    if (qErr) return err(qErr);
  }
  let chapters = [];
  const chaptersRaw = form.get('chapters');
  if (chaptersRaw) {
    try { chapters = JSON.parse(String(chaptersRaw)); } catch (e) { return err('chapters.json is not valid JSON.'); }
    if (!Array.isArray(chapters)) return err('chapters.json must be an array.');
    chapters = chapters.slice(0, 200).map(c => ({
      title: cleanStr(c && c.title, 300), summary: cleanStr(c && c.summary, 4000),
      key_points: Array.isArray(c && c.key_points) ? c.key_points.slice(0, 20).map(k => cleanStr(k, 500)) : [],
      action: cleanStr(c && c.action, 1000),
    })).filter(c => c.title);
  }
  const ts = now();
  const fullKey = 'books/' + slug + '/full-' + ts + '.epub';
  const summaryKey = summarySize ? 'books/' + slug + '/summary-' + ts + '.epub' : null;
  const coverKey = 'books/' + slug + '/cover-' + ts + '.jpg';
  await env.LEND_R2.put(fullKey, await full.arrayBuffer(), { httpMetadata: { contentType: 'application/epub+zip' } });
  if (summaryKey) await env.LEND_R2.put(summaryKey, await summary.arrayBuffer(), { httpMetadata: { contentType: 'application/epub+zip' } });
  await env.LEND_R2.put(coverKey, await cover.arrayBuffer(), { httpMetadata: { contentType: 'image/jpeg' } });
  const actions = book.actions || {};
  const crossLinks = (actions.cross_links || []).map(c => ({ slug: c.slug, label: cleanStr(c.label, 300) || c.slug }));
  await env.DB.prepare(`INSERT INTO published_books
    (slug,title,title_en,author,translator,creator,category,categories,language,description,year,
     full_key,summary_key,cover_key,full_size,summary_size,quiz_count,chapters_json,cross_links_json,updated_at,
     series,series_en,series_order,publisher,publisher_en)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(slug) DO UPDATE SET title=excluded.title,title_en=excluded.title_en,author=excluded.author,
     translator=excluded.translator,creator=excluded.creator,category=excluded.category,categories=excluded.categories,
     language=excluded.language,description=excluded.description,year=excluded.year,full_key=excluded.full_key,
     summary_key=excluded.summary_key,cover_key=excluded.cover_key,full_size=excluded.full_size,
     summary_size=excluded.summary_size,quiz_count=excluded.quiz_count,chapters_json=excluded.chapters_json,
     cross_links_json=excluded.cross_links_json,updated_at=excluded.updated_at,
     series=excluded.series,series_en=excluded.series_en,series_order=excluded.series_order,
     publisher=excluded.publisher,publisher_en=excluded.publisher_en`)
    .bind(slug, cleanStr(book.title, 300), cleanStr(book.title_en, 300) || null, canonicalAuthor(cleanStr(book.author, 300)),
      cleanStr(book.translator, 300) || null, cleanStr(book.creator, 300) || 'Our Boighar',
      cleanStr(book.category, 100), JSON.stringify(Array.isArray(book.categories) ? book.categories.slice(0, 10) : [book.category]),
      cleanStr(book.language, 10) || 'bn', cleanStr(book.description, 4000) || null,
      Number.isInteger(book.year) ? book.year : null,
      fullKey, summaryKey, coverKey, full.size, summarySize,
      quiz ? quiz.questions.length : 0, JSON.stringify(chapters), JSON.stringify(crossLinks), ts,
      cleanStr(book.series, 300) || null, cleanStr(book.series_en, 300) || null,
      Number.isInteger(book.series_order) ? book.series_order : null,
      cleanStr(book.publisher, 300) || null, cleanStr(book.publisher_en, 300) || null).run();
  // Keep the shared books table (library/shelves/comments FK target) in sync.
  await env.DB.prepare(`INSERT INTO books (id,title,writer,category,language) VALUES (?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET title=excluded.title,writer=excluded.writer,category=excluded.category,language=excluded.language`)
    .bind(slug, cleanStr(book.title, 300), canonicalAuthor(cleanStr(book.author, 300)), cleanStr(book.category, 100), cleanStr(book.language, 10) || 'bn').run();
  if (quiz) {
    const stmts = [env.DB.prepare('DELETE FROM quiz_questions WHERE book_id = ?').bind(slug)];
    quiz.questions.forEach((q, i) => {
      stmts.push(env.DB.prepare('INSERT INTO quiz_questions (book_id,idx,q,options_json,answer,explain,ref,ref_type,section) VALUES (?,?,?,?,?,?,?,?,?)')
        .bind(slug, i, cleanStr(q.q, 1000), JSON.stringify(q.options.map(o => cleanStr(o, 500))), q.answer,
          cleanStr(q.explain, 2000) || null, cleanStr(q.ref, 500) || null, cleanStr(q.refType, 20) || null,
          cleanStr(q.section, 200) || null));
    });
    await env.DB.batch(stmts);
  }
  const removed = [];
  for (const s of (actions.remove_slugs || [])) {
    if (s === slug) continue;
    await env.DB.prepare('INSERT INTO removed_books (slug,replaced_by,removed_at) VALUES (?,?,?) ON CONFLICT(slug) DO UPDATE SET replaced_by=excluded.replaced_by,removed_at=excluded.removed_at')
      .bind(s, slug, ts).run();
    // Flag only (not delete): quiz/leaderboard/files stay hidden behind
    // removed_books and Restore can bring the book back whole.
    removed.push(s);
  }
  await env.DB.prepare('DELETE FROM removed_books WHERE slug = ?').bind(slug).run();
  await adminLog(env, user, 'publish', slug, JSON.stringify({ removed, cross_links: crossLinks, quiz: quiz ? quiz.questions.length : 0 }));
  const row = await getPublished(env, slug);
  return json({ ok: true, slug, urls: { page: SITE_URL + '/books/' + slug + '/', full: fileUrl(request, slug, 'full'),
    summary: summaryKey ? fileUrl(request, slug, 'summary') : null, cover: fileUrl(request, slug, 'cover', ts) },
    removed, cross_links: crossLinks, book: extrasPayload(request, row) });
}

// ---------- admin book manager: edit information + remove/restore ----------
// Instant layer: book_overrides + removed_books in D1. Book page overlay
// (assets/js/book-overlay.js), extras and /api/catalogue/dynamic reflect
// edits/removals immediately. Static files (_books/*.md, search.json, OPDS,
// EPUB/cover binaries) are folded in later by scripts/sync-dynamic-catalogue.py.
// Removal is a flag, not a destroy: published_books, quiz questions and
// leaderboard rows are kept (hidden) so Restore brings everything back.
async function getRemoved(env, slug) {
  await ensureAdminTables(env);
  return env.DB.prepare('SELECT slug,replaced_by,removed_at FROM removed_books WHERE slug = ?').bind(slug).first();
}
async function getOverride(env, slug) {
  await ensureAdminTables(env);
  return env.DB.prepare('SELECT * FROM book_overrides WHERE slug = ?').bind(slug).first();
}
function applyOverride(row, ov) {
  if (!ov) return row;
  const out = Object.assign({}, row || { slug: ov.slug, quiz_count: 0 });
  for (const k of ['title','title_en','author','translator','category','categories','language','description','year','series','series_en','series_order','publisher','publisher_en'])
    if (ov[k] !== null && ov[k] !== undefined && ov[k] !== '') out[k] = ov[k];
  out.edited = true;
  out.updated_at = Math.max(out.updated_at || 0, ov.updated_at || 0);
  return out;
}
function managerBook(request, base, ov, removed) {
  const r = applyOverride(base, ov);
  let cats = [];
  try { cats = JSON.parse(r.categories || '[]'); } catch (e) {}
  if (!Array.isArray(cats) || !cats.length) cats = r.category ? [r.category] : [];
  return {
    slug: r.slug, title: r.title || '', title_en: r.title_en || '',
    author: canonicalAuthor(r.author || ''), translator: r.translator || '',
    creator: r.creator || '', category: r.category || '', categories: cats,
    language: r.language || 'bn', description: r.description || '',
    year: (r.year === undefined ? null : r.year),
    series: r.series || '', series_en: r.series_en || '',
    series_order: (r.series_order === undefined ? null : r.series_order),
    publisher: r.publisher || '', publisher_en: r.publisher_en || '',
    quiz_count: r.quiz_count || 0, has_summary: !!r.summary_key,
    published: !!base && !!base.full_key, edited: !!ov,
    removed: !!removed, replaced_by: removed ? removed.replaced_by : null,
    page_url: SITE_URL + '/books/' + r.slug + '/',
  };
}
async function allManagerBooks(request, env) {
  await ensureAdminTables(env);
  const map = new Map();
  try {
    const rows = await env.DB.prepare('SELECT id,title,writer,category,language FROM books').all();
    for (const r of (rows.results || []))
      map.set(r.id, { slug: r.id, title: r.title, author: r.writer, category: r.category, language: r.language, quiz_count: 0 });
  } catch (e) { /* books table is seeded separately; published/overrides still work */ }
  const pub = await env.DB.prepare('SELECT * FROM published_books').all();
  for (const r of (pub.results || [])) map.set(r.slug, Object.assign({}, map.get(r.slug) || {}, r));
  const ovs = await env.DB.prepare('SELECT * FROM book_overrides').all();
  const ovMap = new Map((ovs.results || []).map(o => [o.slug, o]));
  for (const o of (ovs.results || [])) if (!map.has(o.slug)) map.set(o.slug, { slug: o.slug, quiz_count: 0 });
  const rem = await env.DB.prepare('SELECT slug,replaced_by,removed_at FROM removed_books').all();
  const remMap = new Map((rem.results || []).map(r => [r.slug, r]));
  for (const r of (rem.results || [])) if (!map.has(r.slug)) map.set(r.slug, { slug: r.slug, quiz_count: 0 });
  return [...map.values()].map(b => managerBook(request, b, ovMap.get(b.slug), remMap.get(b.slug)))
    .sort((a, b) => String(a.title).localeCompare(String(b.title), 'bn'));
}
async function handleAdminBooks(request, env, user) {
  if (!isAdminUser(user)) return err('Not found.', 404);
  const url = new URL(request.url);
  const q = cleanStr(url.searchParams.get('q') || '', 200).toLowerCase();
  let books = await allManagerBooks(request, env);
  if (q) books = books.filter(b => [b.slug, b.title, b.title_en, b.author, b.category]
    .some(v => String(v || '').toLowerCase().includes(q)));
  const total = books.length;
  books = books.slice(0, 10);
  return json({ ok: true, total, books });
}
function parseCategories(body, category) {
  let cats = body.categories;
  if (typeof cats === 'string') cats = cats.split(',').map(x => x.trim()).filter(Boolean);
  if (!Array.isArray(cats)) cats = [];
  cats = cats.map(c => cleanStr(c, 100)).filter(Boolean).slice(0, 10);
  if (category && !cats.includes(category)) cats.unshift(category);
  return cats.length ? cats : (category ? [category] : []);
}
async function handleAdminBookUpdate(request, env, user) {
  if (!isAdminUser(user)) return err('Not found.', 404);
  const body = await readBody(request);
  if (!body) return err('JSON body is required.');
  const slug = cleanStr(body.slug, 120);
  if (!SLUG_RE.test(slug)) return err('slug is invalid.');
  const title = cleanStr(body.title, 300), author = cleanStr(body.author, 300);
  const category = cleanStr(body.category, 100);
  if (!title) return err('title is required.');
  if (!author) return err('author is required.');
  if (!category) return err('category is required.');
  const language = cleanStr(body.language, 10) || 'bn';
  if (!['bn', 'en'].includes(language)) return err('language must be bn or en.');
  let year = null;
  if (body.year !== null && body.year !== undefined && body.year !== '') {
    year = Number(body.year);
    if (!Number.isInteger(year) || year < 0 || year > 2200) return err('year is invalid.');
  }
  const cats = parseCategories(body, category);
  await ensureAdminTables(env);
  const prevPub = await getPublished(env, slug);
  const prevOv = await getOverride(env, slug);
  const prev = applyOverride(prevPub || { slug }, prevOv);
  const keep = (key) => body[key] === undefined ? (prev[key] || null) : undefined;
  const fields = {
    title, title_en: cleanStr(body.title_en, 300) || null, author,
    translator: cleanStr(body.translator, 300) || null, category,
    categories: JSON.stringify(cats), language,
    description: cleanStr(body.description, 4000) || null, year,
    series: keep('series') !== undefined ? keep('series') : (cleanStr(body.series, 300) || null),
    series_en: keep('series_en') !== undefined ? keep('series_en') : (cleanStr(body.series_en, 300) || null),
    series_order: body.series_order === undefined ? (prev.series_order || null)
      : (Number.isInteger(Number(body.series_order)) && Number(body.series_order) >= 1 && Number(body.series_order) <= 999
        ? Number(body.series_order) : null),
    publisher: keep('publisher') !== undefined ? keep('publisher') : (cleanStr(body.publisher, 300) || null),
    publisher_en: keep('publisher_en') !== undefined ? keep('publisher_en') : (cleanStr(body.publisher_en, 300) || null),
  };
  await ensureAdminTables(env);
  const ts = now();
  await env.DB.prepare(`INSERT INTO book_overrides
    (slug,title,title_en,author,translator,category,categories,language,description,year,updated_at,
     series,series_en,series_order,publisher,publisher_en)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(slug) DO UPDATE SET title=excluded.title,title_en=excluded.title_en,
     author=excluded.author,translator=excluded.translator,category=excluded.category,
     categories=excluded.categories,language=excluded.language,
     description=excluded.description,year=excluded.year,updated_at=excluded.updated_at,
     series=excluded.series,series_en=excluded.series_en,series_order=excluded.series_order,
     publisher=excluded.publisher,publisher_en=excluded.publisher_en`)
    .bind(slug, fields.title, fields.title_en, fields.author, fields.translator,
      fields.category, fields.categories, fields.language, fields.description, fields.year, ts,
      fields.series, fields.series_en, fields.series_order, fields.publisher, fields.publisher_en).run();
  // Keep package-published row + shared books table in sync too.
  await env.DB.prepare(`UPDATE published_books SET title=?,title_en=?,author=?,translator=?,
     category=?,categories=?,language=?,description=?,year=?,updated_at=?,
     series=?,series_en=?,series_order=?,publisher=?,publisher_en=? WHERE slug=?`)
    .bind(fields.title, fields.title_en, fields.author, fields.translator, fields.category,
      fields.categories, fields.language, fields.description, fields.year, ts,
      fields.series, fields.series_en, fields.series_order, fields.publisher, fields.publisher_en, slug).run();
  try {
    await env.DB.prepare('UPDATE books SET title=?,writer=?,category=?,language=? WHERE id=?')
      .bind(title, author, category, language, slug).run();
  } catch (e) {}
  await adminLog(env, user, 'book_update', slug, JSON.stringify(fields));
  const books = await allManagerBooks(request, env);
  return json({ ok: true, book: books.find(b => b.slug === slug) || null,
    instant: 'Book page overlay, extras and dynamic catalogue now show the edit.',
    sync: 'Static _books/search/OPDS fold in at the next sync-dynamic-catalogue run.' });
}
async function handleAdminBookRemove(request, env, user) {
  if (!isAdminUser(user)) return err('Not found.', 404);
  const body = await readBody(request);
  if (!body) return err('JSON body is required.');
  const slug = cleanStr(body.slug, 120);
  if (!SLUG_RE.test(slug)) return err('slug is invalid.');
  if (cleanStr(body.confirm_slug, 120) !== slug)
    return err('Confirmation slug does not match.');
  await ensureAdminTables(env);
  await env.DB.prepare(`INSERT INTO removed_books (slug,replaced_by,removed_at) VALUES (?,NULL,?)
    ON CONFLICT(slug) DO UPDATE SET replaced_by=NULL,removed_at=excluded.removed_at`)
    .bind(slug, now()).run();
  await adminLog(env, user, 'book_remove', slug, 'flagged removed; data kept for restore');
  return json({ ok: true, slug, removed: true,
    instant: 'Extras/quiz/files/dynamic catalogue exclude it now; book page shows removed notice and hides read/download actions.',
    sync: 'Static page/EPUB/cover/search/OPDS are deleted at the next sync-dynamic-catalogue run + PR.' });
}
async function handleAdminBookRestore(request, env, user) {
  if (!isAdminUser(user)) return err('Not found.', 404);
  const body = await readBody(request);
  if (!body) return err('JSON body is required.');
  const slug = cleanStr(body.slug, 120);
  if (!SLUG_RE.test(slug)) return err('slug is invalid.');
  await ensureAdminTables(env);
  await env.DB.prepare('DELETE FROM removed_books WHERE slug = ?').bind(slug).run();
  await adminLog(env, user, 'book_restore', slug, '');
  const books = await allManagerBooks(request, env);
  return json({ ok: true, slug, removed: false, book: books.find(b => b.slug === slug) || null });
}

async function handleBookExtras(request, env, slug) {
  if (!SLUG_RE.test(slug)) return err('Invalid book slug.', 404);
  const rem = await getRemoved(env, slug);
  if (rem) return json({ slug, removed: true, replaced_by: rem.replaced_by, has_summary: false, has_quiz: false });
  const row = await getPublished(env, slug);
  const ov = await getOverride(env, slug);
  if (!row && !ov) return err('No published extras for this book.', 404);
  if (!row) {
    const r = applyOverride({ slug, quiz_count: 0 }, ov);
    return json({ slug, title: r.title, title_en: r.title_en, author: canonicalAuthor(r.author),
      translator: r.translator, category: r.category,
      categories: JSON.parse(r.categories || '[]'), language: r.language,
      description: r.description, year: r.year, edited: true, removed: false,
      series: r.series || null, series_en: r.series_en || null,
      series_order: (r.series_order === undefined ? null : r.series_order),
      publisher: r.publisher || null, publisher_en: r.publisher_en || null,
      has_summary: false, has_quiz: false, quiz_count: 0, cross_links: [] });
  }
  return json(extrasPayload(request, applyOverride(row, ov)));
}
async function handleDynamicCatalogue(request, env) {
  await ensureAdminTables(env);
  const rows = await env.DB.prepare('SELECT * FROM published_books ORDER BY updated_at DESC').all();
  const rem = await env.DB.prepare('SELECT slug FROM removed_books').all();
  const removedSlugs = (rem.results || []).map(r => r.slug);
  const removedSet = new Set(removedSlugs);
  const ovs = await env.DB.prepare('SELECT * FROM book_overrides').all();
  const ovMap = new Map((ovs.results || []).map(o => [o.slug, o]));
  const books = [];
  const seen = new Set();
  for (const r of (rows.results || [])) {
    if (removedSet.has(r.slug)) continue;
    seen.add(r.slug);
    books.push(extrasPayload(request, applyOverride(r, ovMap.get(r.slug))));
  }
  // Edit-only books (static catalogue books with an admin edit): sync folds
  // these fields into the existing _books/<slug>.md, preserving file/cover.
  for (const o of (ovs.results || [])) {
    if (seen.has(o.slug) || removedSet.has(o.slug)) continue;
    const r = applyOverride({ slug: o.slug, quiz_count: 0 }, o);
    books.push({ slug: o.slug, title: r.title, title_en: r.title_en, author: canonicalAuthor(r.author),
      translator: r.translator, category: r.category,
      categories: JSON.parse(r.categories || '[]'), language: r.language,
      description: r.description, year: r.year, edited: true, removed: false,
      series: r.series || null, series_en: r.series_en || null,
      series_order: (r.series_order === undefined ? null : r.series_order),
      publisher: r.publisher || null, publisher_en: r.publisher_en || null,
      has_summary: false, has_quiz: false, quiz_count: 0,
      full_url: null, summary_url: null, cover_url: null, cross_links: [] });
  }
  return json({ books, removed_slugs: removedSlugs });
}
async function handleBookFile(request, env, slug, kindRaw) {
  // Accept both /full and /full.epub (old links have no extension).
  const kind = String(kindRaw || '').replace(/\.(epub|jpe?g)$/i, '');
  if (!SLUG_RE.test(slug) || !['full', 'summary', 'cover'].includes(kind)) return err('Not found.', 404);
  const row = await getPublished(env, slug);
  if (!row || !env.LEND_R2) return err('Not found.', 404);
  const key = kind === 'full' ? row.full_key : kind === 'summary' ? row.summary_key : row.cover_key;
  if (!key) return err('Not found.', 404);
  const url = new URL(request.url);
  const download = url.searchParams.get('download') === '1';
  const type = kind === 'cover' ? 'image/jpeg' : 'application/epub+zip';
  const filename = slug + (kind === 'summary' ? '-summary' : kind === 'cover' ? '-cover' : '') + (kind === 'cover' ? '.jpg' : '.epub');
  const etag = '"' + key + '"';
  if (request.headers.get('If-None-Match') === etag)
    return new Response(null, { status: 304, headers: { 'ETag': etag } });
  const headers = {
    'Content-Type': type,
    // Versioned cover URLs (?v=<publish ts>) are immutable; unversioned
    // file URLs must revalidate so a re-uploaded package is never masked
    // by a cached previous edition.
    'Cache-Control': kind === 'cover' && url.searchParams.get('v')
      ? 'public, max-age=31536000, immutable'
      : 'public, max-age=0, must-revalidate',
    'ETag': etag,
    'Accept-Ranges': 'bytes',
    // Inline by default so the in-site reader (epub.js fetch) and cover
    // <img> can use it; ?download=1 forces a save-as download instead.
    'Content-Disposition': (download ? 'attachment' : 'inline') + '; filename="' + filename + '"',
  };
  // Range support (reader / download managers may ask for a slice).
  const range = request.headers.get('Range');
  const m = range && /^bytes=(\d*)-(\d*)$/.exec(range.trim());
  if (m && (m[1] || m[2])) {
    const head = await env.LEND_R2.head(key);
    if (!head) return err('Not found.', 404);
    const size = head.size;
    let start = m[1] ? parseInt(m[1], 10) : Math.max(0, size - parseInt(m[2], 10));
    let end = m[1] && m[2] ? Math.min(parseInt(m[2], 10), size - 1) : size - 1;
    if (start > end || start >= size) {
      return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + size } });
    }
    const obj = await env.LEND_R2.get(key, { range: { offset: start, length: end - start + 1 } });
    if (!obj) return err('Not found.', 404);
    headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + size;
    headers['Content-Length'] = String(end - start + 1);
    return new Response(request.method === 'HEAD' ? null : obj.body, { status: 206, headers });
  }
  const obj = await env.LEND_R2.get(key);
  if (!obj) return err('Not found.', 404);
  if (obj.size != null) headers['Content-Length'] = String(obj.size);
  return new Response(request.method === 'HEAD' ? null : obj.body, { headers });
}
async function handleQuizGet(request, env, slug) {
  if (await getRemoved(env, slug)) return err('No quiz for this book.', 404);
  const row = await getPublished(env, slug);
  if (!row || !row.quiz_count) return err('No quiz for this book.', 404);
  const qs = await env.DB.prepare('SELECT idx,q,options_json,ref,ref_type,section FROM quiz_questions WHERE book_id = ? ORDER BY idx').bind(slug).all();
  let chapters = [];
  try { chapters = JSON.parse(row.chapters_json || '[]'); } catch (e) {}
  const questions = (qs.results || []).map(r => ({ index: r.idx, q: r.q, options: JSON.parse(r.options_json),
    ref: r.ref, refType: r.ref_type, section: r.section || null }));
  // Sections in first-appearance order; questions without a section are
  // only in the full run (সব প্রশ্ন). No sections = single full quiz.
  const sections = [];
  for (const q of questions) {
    if (!q.section) continue;
    const found = sections.find(x => x.name === q.section);
    if (found) found.count++; else sections.push({ name: q.section, count: 1 });
  }
  return json({ slug, title: row.title, author: row.author, chapters, sections, questions });
}
async function handleQuizCheck(request, env, slug) {
  const body = await readBody(request);
  if (!body || !Number.isInteger(body.index) || !Number.isInteger(body.answer)) return err('index and answer are required.');
  if (await getRemoved(env, slug)) return err('Question not found.', 404);
  await ensureAdminTables(env);
  const r = await env.DB.prepare('SELECT answer,explain,ref,ref_type FROM quiz_questions WHERE book_id = ? AND idx = ?').bind(slug, body.index).first();
  if (!r) return err('Question not found.', 404);
  return json({ correct: body.answer === r.answer, correct_index: r.answer, explain: r.explain, ref: r.ref, refType: r.ref_type });
}
async function leaderboardRows(env, slug, userId, section) {
  const rows = await env.DB.prepare(
    "SELECT user_id,display_name,score,total,time_seconds,created_at FROM quiz_leaderboard WHERE book_id = ? AND COALESCE(section,'') = ? ORDER BY score DESC, time_seconds ASC, created_at ASC LIMIT 50"
  ).bind(slug, section || '').all();
  return (rows.results || []).map((r, i) => ({ rank: i + 1, display_name: r.display_name, score: r.score,
    total: r.total, time_seconds: r.time_seconds, created_at: r.created_at, is_you: !!userId && r.user_id === userId }));
}
async function handleQuizLeaderboard(request, env, slug) {
  if (await getRemoved(env, slug)) return err('No quiz for this book.', 404);
  await ensureAdminTables(env);
  const user = await getSessionUser(request, env);
  const section = cleanStr(new URL(request.url).searchParams.get('section'), 200);
  return json({ slug, section, leaderboard: await leaderboardRows(env, slug, user && user.id, section) });
}
async function handleQuizSubmit(request, env, user, slug) {
  if (await rateLimited(env, request, 'quiz-submit', 10)) return err('Too many submissions. Please wait a minute.', 429);
  const body = await readBody(request);
  if (!body || !Array.isArray(body.answers)) return err('answers array is required.');
  if (await getRemoved(env, slug)) return err('No quiz for this book.', 404);
  const row = await getPublished(env, slug);
  if (!row || !row.quiz_count) return err('No quiz for this book.', 404);
  // section '' = full run (all questions, existing behaviour); a named
  // section scores only that section's questions, answers in section order.
  const section = cleanStr(body.section, 200);
  const time = Number(body.time_seconds);
  if (!Number.isFinite(time) || time < 5 || time > 86400) return err('time_seconds out of range.');
  const qs = section
    ? await env.DB.prepare('SELECT idx,answer FROM quiz_questions WHERE book_id = ? AND section = ? ORDER BY idx').bind(slug, section).all()
    : await env.DB.prepare('SELECT idx,answer FROM quiz_questions WHERE book_id = ? ORDER BY idx').bind(slug).all();
  const rows = qs.results || [];
  if (!rows.length) return err('Section not found.', 404);
  if (body.answers.length !== rows.length) return err('answers must cover every question.');
  let score = 0;
  rows.forEach((r, i) => { if (body.answers[i] === r.answer) score++; });
  const name = cleanStr(body.display_name, 40) || cleanStr(user.name, 40) || 'পাঠক';
  const t = now();
  await env.DB.prepare('INSERT INTO quiz_leaderboard (book_id,user_id,display_name,score,total,time_seconds,created_at,section) VALUES (?,?,?,?,?,?,?,?)')
    .bind(slug, user.id, name, score, rows.length, Math.round(time), t, section).run();
  const better = await env.DB.prepare(
    "SELECT COUNT(*) AS c FROM quiz_leaderboard WHERE book_id = ? AND COALESCE(section,'') = ? AND (score > ? OR (score = ? AND time_seconds < ?))"
  ).bind(slug, section, score, score, Math.round(time)).first();
  return json({ score, total: rows.length, section, time_seconds: Math.round(time), rank: (better ? better.c : 0) + 1,
    leaderboard: await leaderboardRows(env, slug, user.id, section) });
}


function route(path) {
  // returns [handler-group, params]
  const parts = path.split('/').filter(Boolean);
  if (parts[0] !== 'api') return null;
  return parts.slice(1);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const method = request.method;
    // CORS preflight
    if (method === 'OPTIONS') {
      return withCors(request, env, new Response(null, { status: 204 }));
    }
    const finish = (res) => withCors(request, env, res);
    try {
      // Health / root
      if (url.pathname === '/' || url.pathname === '/api/health') {
        return finish(json({ ok: true, service: 'our-boighar-api', time: new Date().toISOString() }));
      }
      const parts = route(url.pathname);
      if (!parts) return finish(err('Not found.', 404));

      // Rate limits: stricter on auth writes.
      const isAuthWrite = parts[0] === 'auth' && (parts[1] === 'register' || parts[1] === 'login') && method === 'POST';
      if (isAuthWrite && (await rateLimited(env, request, 'auth', 5))) {
        return finish(json({ error: 'Too many attempts. Please wait a minute and try again.' }, 429, { 'Retry-After': '60' }));
      }
      if (await rateLimited(env, request, 'general', 60)) {
        return finish(json({ error: 'Too many requests. Please slow down.' }, 429, { 'Retry-After': '60' }));
      }

      // --- public auth routes ---
      if (parts[0] === 'auth') {
        // NOTE: these two MUST use `await` (unlike a bare `return handler()`,
        // which lets a rejection escape this try/catch as an uncaught
        // exception → Cloudflare Error 1101 instead of a clean error page).
        if (parts[1] === 'google' && method === 'GET' && !parts[2]) return await handleGoogleStart(request, env);
        if (parts[1] === 'google' && parts[2] === 'callback' && method === 'GET') return await handleGoogleCallback(request, env);
        if (parts[1] === 'register' && method === 'POST') return finish(await handleRegister(request, env));
        if (parts[1] === 'login' && method === 'POST') return finish(await handleLogin(request, env));
        if (parts[1] === 'logout' && method === 'POST') return finish(await handleLogout(request, env));
        if (parts[1] === 'me' && method === 'GET') {
          const user = await getSessionUser(request, env);
          if (!user) return finish(err('Not signed in.', 401));
          return finish(json({ user: publicUser(user) }));
        }
        if (parts[1] === 'change-password' && method === 'POST') {
          const user = await getSessionUser(request, env);
          if (!user) return finish(err('Not signed in.', 401));
          return finish(await handleChangePassword(request, env, user));
        }
        if (parts[1] === 'delete' && method === 'POST') {
          const user = await getSessionUser(request, env);
          if (!user) return finish(err('Not signed in.', 401));
          return finish(await handleDeleteAccount(request, env, user));
        }
        return finish(err('Not found.', 404));
      }

      // --- admin panel + book packages + quiz (2026-12-23) ---
      if (parts[0] === 'admin' && parts[1] === 'me' && method === 'GET') return finish(await handleAdminMe(request, env));
      if (parts[0] === 'admin' && parts[1] === 'panel' && method === 'GET') return finish(await handleAdminPanel(request, env));
      if (parts[0] === 'control' && parts[1] === 'panel' && method === 'GET') return finish(await handleAdminPanel(request, env));
      if (parts[0] === 'books' && parts[2] === 'extras' && parts.length === 3 && method === 'GET') return finish(await handleBookExtras(request, env, decodeURIComponent(parts[1] || '')));
      if (parts[0] === 'catalogue' && parts[1] === 'dynamic' && method === 'GET') return finish(await handleDynamicCatalogue(request, env));
      if (parts[0] === 'files' && parts.length === 3 && (method === 'GET' || method === 'HEAD')) return finish(await handleBookFile(request, env, decodeURIComponent(parts[1] || ''), parts[2]));
      if (parts[0] === 'quiz' && parts.length === 2 && method === 'GET') return finish(await handleQuizGet(request, env, decodeURIComponent(parts[1] || '')));
      if (parts[0] === 'quiz' && parts[2] === 'check' && method === 'POST') return finish(await handleQuizCheck(request, env, decodeURIComponent(parts[1] || '')));
      if (parts[0] === 'quiz' && parts[2] === 'leaderboard' && method === 'GET') return finish(await handleQuizLeaderboard(request, env, decodeURIComponent(parts[1] || '')));

      // --- public ranking ---
      if (parts[0] === 'ranking' && method === 'GET') return finish(await handleRanking(request, env));

      // --- public rank tiers (user tier included when signed in) ---
      if (parts[0] === 'ranks' && method === 'GET') {
        const ranksUser = await getSessionUser(request, env); // null when signed out
        return finish(await handleRanks(env, ranksUser));
      }

      // --- public OPDS search (no sign-in; Our Reader's search box calls this) ---
      if (parts[0] === 'opds' && parts[1] === 'search' && method === 'GET') return finish(await handleOpdsSearch(request, env));

      // --- personal OPDS (revocable per-user token; KOReader / Our Reader) ---
      if (parts[0] === 'opds' && parts[1] === 'library' && method === 'GET') {
        if (parts.length === 2) return finish(await handlePersonalOpds(request, env, 'all', null));
        if (parts.length === 3 && parts[2] === 'shelves') return finish(await handlePersonalOpds(request, env, 'shelves', null));
        if (parts.length === 3 && parts[2] === 'search') return finish(await handlePersonalOpds(request, env, 'search', null));
        if (parts.length === 4 && parts[2] === 'shelf') return finish(await handlePersonalOpds(request, env, 'shelf', decodeURIComponent(parts[3])));
        return finish(err('Not found.', 404));
      }

      // --- public book comments + likes (works signed out; liked=false then) ---
      if (parts[0] === 'books' && parts[2] === 'comments' && parts.length === 3 && method === 'GET') {
        const bookId = decodeURIComponent(parts[1] || '');
        const user = await getSessionUser(request, env); // null when signed out
        return finish(await handleGetComments(env, bookId, user));
      }

      // --- public lending-library browse (no sign-in needed to look) ---
      if (parts[0] === 'lend' && parts[1] === 'copies' && method === 'GET') return finish(await handleLendCopies(env));
      if (parts[0] === 'lend' && parts[1] === 'cover' && method === 'GET') return finish(await handleLendCoverGet(request, env));
      if (parts[0] === 'lend' && parts[1] === 'proof' && method === 'GET') return finish(await handleLendProofGet(request, env));

      // --- everything below needs a signed-in user ---
      const user = await getSessionUser(request, env);
      if (!user) return finish(err('Please sign in first.', 401));

      if (parts[0] === 'books') {
        const bookId = decodeURIComponent(parts[1] || '');
        if (parts[2] === 'comments' && parts.length === 3 && method === 'POST') return finish(await handlePostComment(request, env, user, bookId));
        if (parts[2] === 'comments' && parts.length === 4 && method === 'DELETE') return finish(await handleDeleteComment(env, user, bookId, parts[3]));
        if (parts[2] === 'like' && parts.length === 3 && method === 'POST') return finish(await handleToggleLike(env, user, bookId));
        if (parts[2] === 'dislike' && parts.length === 3 && method === 'POST') return finish(await handleToggleDislike(env, user, bookId));
        return finish(err('Not found.', 404));
      }
      if (parts[0] === 'shelves') {
        if (parts.length === 1 && method === 'GET') return finish(await handleListShelves(env, user));
        if (parts.length === 1 && method === 'POST') return finish(await handleCreateShelf(request, env, user));
        if (parts.length === 2 && method === 'PATCH') return finish(await handleRenameShelf(request, env, user, parts[1]));
        if (parts.length === 2 && method === 'DELETE') return finish(await handleDeleteShelf(env, user, parts[1]));
        if (parts.length === 3 && parts[2] === 'books' && method === 'POST') return finish(await handleAddShelfBook(request, env, user, parts[1]));
        if (parts.length === 4 && parts[2] === 'books' && method === 'DELETE') return finish(await handleRemoveShelfBook(env, user, parts[1], decodeURIComponent(parts[3])));
        return finish(err('Not found.', 404));
      }
      if (parts[0] === 'library') {
        if (parts.length === 1 && method === 'GET') return finish(await handleGetLibrary(request, env, user));
        if (parts.length === 1 && method === 'POST') return finish(await handleAddLibrary(request, env, user));
        if (parts.length === 2 && parts[1] === 'toggle' && method === 'POST') return finish(await handleToggleLibrary(request, env, user));
        if (parts.length === 2 && parts[1] === 'state' && method === 'GET') return finish(await handleLibraryState(request, env, user));
        if (parts.length === 2 && parts[1] === 'opds-token' && method === 'GET') return finish(await handleGetOpdsToken(env, user));
        if (parts.length === 2 && parts[1] === 'opds-token' && method === 'POST') return finish(await handleCreateOpdsToken(request, env, user));
        if (parts.length === 2 && parts[1] === 'opds-token' && method === 'DELETE') return finish(await handleDeleteOpdsToken(env, user));
        if (parts.length === 2 && method === 'DELETE') return finish(await handleRemoveLibrary(env, user, decodeURIComponent(parts[1])));
        return finish(err('Not found.', 404));
      }
      if (parts[0] === 'progress') {
        if (method === 'POST') return finish(await handleProgress(request, env, user));
        if (method === 'GET') return finish(await handleGetProgress(request, env, user));
        return finish(err('Not found.', 404));
      }
      if (parts[0] === 'history' && method === 'GET') return finish(await handleHistory(request, env, user));
      if (parts[0] === 'loans') {
        if (parts.length === 1 && method === 'GET') return finish(await handleListLoans(env, user));
        if (parts[1] === 'status' && method === 'GET') return finish(await handleLoanStatus(request, env, user));
        if (parts[1] === 'borrow' && method === 'POST') return finish(await handleBorrow(request, env, user));
        if (parts[1] === 'return' && method === 'POST') return finish(await handleReturnLoan(request, env, user));
        if (parts[1] === 'renew' && method === 'POST') return finish(await handleRenewLoan(request, env, user));
        return finish(err('Not found.', 404));
      }
      if (parts[0] === 'lend') {
        if (parts[1] === 'me' && method === 'GET') return finish(await handleLendMe(env, user));
        if (parts[1] === 'start' && method === 'POST') return finish(await handleLendStart(request, env, user));
        if (parts[1] === 'submit' && method === 'POST') return finish(await handleLendSubmit(request, env, user));
        if (parts[1] === 'photo' && method === 'POST') return finish(await handleLendPhoto(request, env, user));
        if (parts[1] === 'relist' && method === 'POST') return finish(await handleLendRelist(request, env, user));
        if (parts[1] === 'remove' && method === 'POST') return finish(await handleLendRemove(request, env, user));
        if (parts[1] === 'cover' && method === 'POST') return finish(await handleLendCoverSet(request, env, user));
        if (parts[1] === 'requests' && parts.length === 2 && method === 'POST') return finish(await handleLendRequestCreate(request, env, user));
        if (parts[1] === 'requests' && parts[2] === 'fulfill' && method === 'POST') return finish(await handleLendRequestFulfill(request, env, user));
        if (parts[1] === 'borrow' && method === 'POST') return finish(await handleLendBorrow(request, env, user));
        if (parts[1] === 'wait' && parts.length === 2 && method === 'POST') return finish(await handleLendWait(request, env, user));
        if (parts[1] === 'wait' && parts[2] === 'leave' && method === 'POST') return finish(await handleLendWaitLeave(env, user));
        if (parts[1] === 'return' && method === 'POST') return finish(await handleLendReturn(request, env, user));
        if (parts[1] === 'withdraw' && method === 'POST') return finish(await handleLendWithdraw(request, env, user));
        if (parts[1] === 'progress' && method === 'POST') return finish(await handleLendProgress(request, env, user));
        if (parts[1] === 'heartbeat' && method === 'POST') return finish(await handleLendHeartbeat(request, env, user));
        if (parts[1] === 'file' && method === 'GET') return finish(await handleLendFile(request, env, user));
        if (parts[1] === 'admin' && parts[2] === 'pending' && method === 'GET') return finish(await handleLendAdminPending(env, user));
        if (parts[1] === 'admin' && parts[2] === 'photo' && method === 'GET') return finish(await handleLendAdminPhoto(request, env, user));
        if (parts[1] === 'admin' && parts[2] === 'decide' && method === 'POST') return finish(await handleLendAdminDecide(request, env, user));
        return finish(err('Not found.', 404));
      }
      if (parts[0] === 'admin' && parts[1] === 'publish' && method === 'POST') return finish(await handleAdminPublish(request, env, user));
      if (parts[0] === 'admin' && parts[1] === 'books' && method === 'GET') return finish(await handleAdminBooks(request, env, user));
      if (parts[0] === 'admin' && parts[1] === 'book' && parts[2] === 'update' && method === 'POST') return finish(await handleAdminBookUpdate(request, env, user));
      if (parts[0] === 'admin' && parts[1] === 'book' && parts[2] === 'remove' && method === 'POST') return finish(await handleAdminBookRemove(request, env, user));
      if (parts[0] === 'admin' && parts[1] === 'book' && parts[2] === 'restore' && method === 'POST') return finish(await handleAdminBookRestore(request, env, user));
      if (parts[0] === 'quiz' && parts[2] === 'submit' && method === 'POST') return finish(await handleQuizSubmit(request, env, user, decodeURIComponent(parts[1] || '')));
      if (parts[0] === 'stats' && method === 'GET') return finish(await handleStats(env, user));
      if (parts[0] === 'fix') {
        if (method === 'POST') return finish(await handleFixReport(request, env, user));
        if (parts[1] === 'mine' && method === 'GET') return finish(await handleMyFixReports(env, user));
        return finish(err('Not found.', 404));
      }
      if (parts[0] === 'support' && method === 'POST') return finish(await handleSupport(request, env, user));

      return finish(err('Not found.', 404));
    } catch (e) {
      console.error(e);
      return finish(err('Something went wrong. Please try again.', 500));
    }
  },
};
