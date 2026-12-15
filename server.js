import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import dns from 'node:dns/promises';
import db from './server/db.js';
import { putImage, getImage } from './server/storage.js';
import { sendCode, mailEnabled } from './server/mail.js';
import { analyze, aiEnabled } from './server/ai.js';
import { analyzePhotos, SLOTS } from './server/vision.js';
import { scoreSurvey, streetKey, SECTIONS, QUESTIONS, QUESTION_IDS, JOIN_ROLES } from './public/js/questions.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT) || 3000;
const SESSION_AGE = 60 * 60 * 24 * 30; // 30 days

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.ico': 'image/x-icon', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
};

class HttpError extends Error { constructor(status, code, extra) { super(code); this.status = status; this.code = code; this.extra = extra; } }
const fail = (status, code, extra) => { throw new HttpError(status, code, extra); };

// ---------- rate limiting (in the database, so every server instance shares it) ----------
// Each key counts events inside a time window. Once the limit is reached, the key is blocked until the window ends.
let lastSweep = 0;
const limiter = {
  async hit(key, windowMs) {
    const t = Date.now();
    await db.run(`INSERT INTO rate_limits (key, count, reset_at) VALUES (?, 1, ?)
                  ON CONFLICT (key) DO UPDATE SET
                    count = CASE WHEN rate_limits.reset_at <= ? THEN 1 ELSE rate_limits.count + 1 END,
                    reset_at = CASE WHEN rate_limits.reset_at <= ? THEN excluded.reset_at ELSE rate_limits.reset_at END`,
      key, t + windowMs, t, t);
    if (t - lastSweep > 10 * MIN) { lastSweep = t; await db.run('DELETE FROM rate_limits WHERE reset_at <= ?', t); }
  },
  async wait(key, limit) { // seconds left if blocked, else 0
    const b = await db.get('SELECT count, reset_at FROM rate_limits WHERE key = ?', key);
    return b && b.reset_at > Date.now() && b.count >= limit ? Math.ceil((b.reset_at - Date.now()) / 1000) : 0;
  },
  async left(key, limit) {
    const b = await db.get('SELECT count, reset_at FROM rate_limits WHERE key = ?', key);
    return b && b.reset_at > Date.now() ? Math.max(0, limit - b.count) : limit;
  },
  async clear(key) { await db.run('DELETE FROM rate_limits WHERE key = ?', key); },
};

const MIN = 60 * 1000;
const LIMITS = {
  loginAccount: { limit: 5, window: 15 * MIN },  // wrong passwords for one email
  loginIp:      { limit: 20, window: 15 * MIN }, // wrong passwords from one network, any email
  password:     { limit: 5, window: 15 * MIN },  // password confirmations (change password, delete account)
  codeIp:       { limit: 30, window: 15 * MIN }, // code guesses from one network
  mailIp:       { limit: 10, window: 60 * MIN }, // code emails requested from one network
  vision:       { limit: 15, window: 60 * MIN }, // photo analyses per user (protects the Gemini quota)
};
const tooMany = seconds => fail(429, 'too_many_attempts', { retryAfter: seconds });
async function guard(key, rule) { const w = await limiter.wait(key, LIMITS[rule].limit); if (w) tooMany(w); }
async function count(key, rule) { await limiter.hit(key, LIMITS[rule].window); }
// Behind a reverse proxy (hosting), set TRUST_PROXY=1 so the real visitor address is used.
const clientIp = req => (process.env.TRUST_PROXY && String(req.headers['x-forwarded-for'] || '').split(',')[0].trim()) || req.socket?.remoteAddress || 'unknown';
async function mailQuota(req) { const k = 'mail:' + clientIp(req); await guard(k, 'mailIp'); await count(k, 'mailIp'); }
async function checkPasswordLimited(user, password) {
  const k = 'pw:' + user.id;
  await guard(k, 'password');
  if (!checkPassword(password || '', user.pass)) {
    await count(k, 'password');
    const w = await limiter.wait(k, LIMITS.password.limit);
    if (w) tooMany(w);
    fail(401, 'bad_password', { left: await limiter.left(k, LIMITS.password.limit) });
  }
  await limiter.clear(k);
}

// ---------- helpers ----------
const now = () => Date.now();
const str = (v, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function hashPassword(p) {
  const salt = crypto.randomBytes(16);
  return salt.toString('hex') + ':' + crypto.scryptSync(p, salt, 64).toString('hex');
}
function checkPassword(p, stored) {
  const [salt, hash] = String(stored).split(':');
  if (!salt || !hash) return false;
  const a = Buffer.from(hash, 'hex');
  const b = crypto.scryptSync(String(p), Buffer.from(salt, 'hex'), 64);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function cookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
const sessionCookie = (token, age) => `sid=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${age}`;
// Over HTTPS the cookie also gets `Secure`. Behind a proxy the protocol comes from X-Forwarded-Proto (TRUST_PROXY=1).
const isHttps = req => Boolean(req.socket?.encrypted) || (Boolean(process.env.TRUST_PROXY) && String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https');
async function newSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  await db.run('INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)', token, userId, now());
  return token;
}
async function getUser(req) {
  const t = cookies(req).sid;
  if (!t) return null;
  return (await db.get('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ? AND u.email_verified = 1', t)) || null;
}
const userById = id => db.get('SELECT * FROM users WHERE id = ?', id);
const userByEmail = email => db.get('SELECT * FROM users WHERE lower(email) = ?', email);

// ---------- email checks ----------
// "Real" email = its domain accepts mail (has MX, or at least an address record). Network trouble never blocks sign-up.
async function domainReceivesMail(email) {
  const domain = email.split('@')[1];
  try {
    const mx = await dns.resolveMx(domain);
    if (mx.some(r => r.exchange && r.exchange !== '.')) return true;
    return false; // "null MX": the domain explicitly accepts no mail
  } catch (e) {
    if (!['ENOTFOUND', 'ENODATA'].includes(e.code)) return true;
    try { await dns.resolve(domain); return true; } catch (e2) { return !['ENOTFOUND', 'ENODATA'].includes(e2.code); }
  }
}

const CODE_TTL = 15 * 60 * 1000, CODE_COOLDOWN = 60 * 1000, CODE_TRIES = 5;
const hashCode = c => crypto.createHash('sha256').update(String(c)).digest('hex');

async function issueCode(user, purpose, email) {
  const prev = await db.get('SELECT sent_at FROM email_codes WHERE user_id = ? AND purpose = ?', user.id, purpose);
  if (prev && now() - prev.sent_at < CODE_COOLDOWN) fail(429, 'code_wait');
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
  await db.run(`INSERT INTO email_codes (user_id, purpose, email, code_hash, expires_at, attempts, sent_at) VALUES (?, ?, ?, ?, ?, 0, ?)
              ON CONFLICT (user_id, purpose) DO UPDATE SET email = excluded.email, code_hash = excluded.code_hash,
              expires_at = excluded.expires_at, attempts = 0, sent_at = excluded.sent_at`,
    user.id, purpose, email, hashCode(code), now() + CODE_TTL, now());
  try { await sendCode(email, code, user.lang, purpose); }
  catch (e) {
    console.error('[email] send failed:', e.message);
    await db.run('DELETE FROM email_codes WHERE user_id = ? AND purpose = ?', user.id, purpose);
    fail(502, 'mail_failed');
  }
}

async function useCode(userId, purpose, code) {
  const row = await db.get('SELECT * FROM email_codes WHERE user_id = ? AND purpose = ?', userId, purpose);
  if (!row || row.expires_at < now()) fail(400, 'code_expired');
  if (row.attempts >= CODE_TRIES) fail(429, 'code_tries');
  const given = Buffer.from(hashCode(String(code || '').replace(/\D/g, ''))), real = Buffer.from(row.code_hash);
  if (!crypto.timingSafeEqual(given, real)) {
    await db.run('UPDATE email_codes SET attempts = attempts + 1 WHERE user_id = ? AND purpose = ?', userId, purpose);
    fail(400, 'code_wrong');
  }
  await db.run('DELETE FROM email_codes WHERE user_id = ? AND purpose = ?', userId, purpose);
  return row;
}
// Code checks are also limited per network, on top of the 5 tries each code allows.
async function useCodeLimited(req, userId, purpose, code) {
  const k = 'code:' + clientIp(req);
  await guard(k, 'codeIp');
  try { return await useCode(userId, purpose, code); }
  catch (e) { if (e.code === 'code_wrong') await count(k, 'codeIp'); throw e; }
}

async function teamOf(u) {
  return u.team_id ? (await db.get('SELECT * FROM teams WHERE id = ?', u.team_id)) || null : null;
}
async function publicUser(u) {
  const team = await teamOf(u);
  return {
    id: u.id, name: u.name, email: u.email, pendingEmail: u.pending_email || null, avatar: u.avatar, lang: u.lang,
    team: team ? { id: team.id, name: team.name, code: team.code, role: u.team_role, isLeader: team.leader_id === u.id } : null,
  };
}
const publicUserById = async id => publicUser(await userById(id));

// 12 letters + 1 symbol + 1 digit, e.g. "KdPqRtXmBnWz#7"
async function teamCode() {
  const L = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz', S = '#@$%&*!?';
  for (;;) {
    let c = '';
    for (let i = 0; i < 12; i++) c += L[crypto.randomInt(L.length)];
    c += S[crypto.randomInt(S.length)] + crypto.randomInt(10);
    if (!await db.get('SELECT 1 FROM teams WHERE code = ?', c)) return c;
  }
}

// Older surveys stored one `photo` per answer; now it is a `photos` list.
function normalizeAnswers(answers) {
  for (const a of Object.values(answers)) {
    if (a.photo) { a.photos = [...(a.photos || []), a.photo]; delete a.photo; }
  }
  return answers;
}

function rowToSurvey(r, full = true) {
  const s = {
    id: r.id, street: r.street, place: r.place, period: r.period, score: r.score, scope: r.scope,
    ownerId: r.owner_id, ownerName: r.owner_name, teamId: r.team_id, createdAt: r.created_at,
  };
  if (full) Object.assign(s, {
    geometry: JSON.parse(r.geometry), lengthM: r.length_m, answers: normalizeAnswers(JSON.parse(r.answers)), notes: r.notes,
    sections: JSON.parse(r.section_scores), ai: r.ai ? JSON.parse(r.ai) : null,
    method: r.method || 'manual', streetPhotos: r.photos ? JSON.parse(r.photos) : [], photoConsent: Boolean(r.photo_consent),
  });
  return s;
}
const surveyById = id => db.get('SELECT * FROM surveys WHERE id = ?', id);
// All surveys a team can see (made for the team, or personal ones shared with it).
const teamRows = teamId => db.all("SELECT * FROM surveys WHERE team_id = ? AND scope != 'personal' ORDER BY created_at DESC", teamId);
const avg = nums => { const v = nums.filter(n => n != null); return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null; };

// Group a team's surveys by street; only streets surveyed more than once count as "shared".
async function streetGroups(teamId) {
  const groups = new Map();
  for (const r of await teamRows(teamId)) {
    const key = streetKey(r.street);
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  return [...groups].filter(([, rows]) => rows.length > 1).map(([key, rows]) => ({
    key, street: rows[rows.length - 1].street, count: rows.length,
    average: avg(rows.map(r => r.score)),
    people: [...new Set(rows.map(r => r.owner_name))],
    lastAt: rows[0].created_at,
  }));
}

function canView(u, r) {
  return r.owner_id === u.id || (r.team_id && r.team_id === u.team_id && r.scope !== 'personal');
}
async function loadSurvey(u, id) {
  const n = Number(id);
  const r = Number.isSafeInteger(n) && n > 0 && n < 2 ** 31 ? await surveyById(n) : null;
  if (!r || !canView(u, r)) fail(404, 'not_found');
  return r;
}

// When a user leaves a team (or deletes their account): hand leadership on, or close the team.
async function leaveTeam(u) {
  const team = await teamOf(u);
  if (!team) return;
  await db.run('UPDATE users SET team_id = NULL, team_role = NULL, team_joined_at = NULL WHERE id = ?', u.id);
  if (team.leader_id !== u.id) return;
  const next = await db.get('SELECT id FROM users WHERE team_id = ? ORDER BY team_joined_at LIMIT 1', team.id);
  if (next) {
    await db.run('UPDATE teams SET leader_id = ? WHERE id = ?', next.id, team.id);
    await db.run("UPDATE users SET team_role = 'leader' WHERE id = ?", next.id);
  } else {
    await closeTeam(team.id);
  }
}
async function closeTeam(teamId) {
  await db.run("UPDATE surveys SET scope = 'personal', team_id = NULL WHERE team_id = ? AND owner_id IS NOT NULL", teamId);
  await db.run('DELETE FROM surveys WHERE team_id = ? AND owner_id IS NULL', teamId);
  await db.run('UPDATE users SET team_id = NULL, team_role = NULL, team_joined_at = NULL WHERE team_id = ?', teamId);
  await db.run('DELETE FROM teams WHERE id = ?', teamId);
}

const MAX_PHOTOS = 6;
const UPLOAD_URL = /^\/uploads\/[a-f0-9]{32}\.(jpg|png|webp)$/;
function cleanAnswers(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [id, a] of Object.entries(raw)) {
    if (!QUESTION_IDS.has(id) || !a || !['yes', 'no', 'na'].includes(a.v)) continue;
    out[id] = { v: a.v };
    const photos = [...(Array.isArray(a.photos) ? a.photos : []), ...(a.photo ? [a.photo] : [])]
      .filter(p => typeof p === 'string' && UPLOAD_URL.test(p));
    if (photos.length) out[id].photos = [...new Set(photos)].slice(0, MAX_PHOTOS);
    // What the photo analysis suggested (kept for display and to measure its accuracy later; never used for the score).
    if (a.ai && ['yes', 'no'].includes(a.ai.v)) {
      out[id].ai = { v: a.ai.v, c: ['high', 'medium', 'low'].includes(a.ai.c) ? a.ai.c : 'low', why: str(a.ai.why, 240) };
    }
  }
  return out;
}

// The guided street photos of a photo survey: [{slot, url}], up to 3 per known slot and 12 in all
// (same limits as the photo screen in public/js/app.js).
const PER_SLOT = 3, MAX_STREET_PHOTOS = 12;
function cleanStreetPhotos(raw) {
  const out = [];
  for (const p of Array.isArray(raw) ? raw : []) {
    if (out.length >= MAX_STREET_PHOTOS) break;
    if (p && SLOTS[p.slot] && typeof p.url === 'string' && UPLOAD_URL.test(p.url) && !out.some(x => x.url === p.url)
      && out.filter(x => x.slot === p.slot).length < PER_SLOT) out.push({ slot: p.slot, url: p.url });
  }
  return out;
}

// Read an uploaded photo for Gemini. Returns null when the file is missing or Storage cannot be reached.
async function readUpload(url) {
  if (!UPLOAD_URL.test(url)) return null;
  try {
    const im = await getImage(path.basename(url));
    return im && { mime: im.mime, data: im.data.toString('base64') };
  } catch (e) { console.warn('[storage]', e.message); return null; }
}

// ---------- routes ----------
const routes = [];
const route = (method, pattern, handler, { auth = true } = {}) =>
  routes.push({ method, re: new RegExp('^' + pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), handler, auth });

route('GET', '/api/config', () => ({ ai: aiEnabled(), mail: mailEnabled() }), { auth: false });

// Sign-up creates an unverified account and emails a 6-digit code. No session until the code is confirmed.
route('POST', '/api/auth/register', async ({ req, body }) => {
  const name = str(body.name, 60), email = str(body.email, 120).toLowerCase(), password = String(body.password || '');
  if (name.length < 2) fail(400, 'name_short');
  if (!EMAIL.test(email)) fail(400, 'email_invalid');
  if (password.length < 6) fail(400, 'password_short');
  const lang = body.lang === 'en' ? 'en' : 'ar';
  const existing = await userByEmail(email);
  if (existing?.email_verified) fail(409, 'email_taken');
  if (!await domainReceivesMail(email)) fail(400, 'email_unreal');
  await mailQuota(req);
  let id;
  if (existing) { // an earlier sign-up that was never confirmed: start over with the new details
    await db.run('UPDATE users SET name = ?, pass = ?, lang = ? WHERE id = ?', name, hashPassword(password), lang, existing.id);
    id = existing.id;
  } else {
    id = (await db.run('INSERT INTO users (name, email, pass, lang, created_at) VALUES (?, ?, ?, ?, ?) RETURNING id',
      name, email, hashPassword(password), lang, now())).id;
  }
  try { await issueCode(await userById(id), 'verify', email); }
  catch (e) { if (e.code !== 'code_wait') throw e; } // a code was sent less than a minute ago: still valid
  return { verify: true, email };
}, { auth: false });

route('POST', '/api/auth/verify', async ({ req, body, setCookie }) => {
  const u = await userByEmail(str(body.email, 120).toLowerCase());
  if (!u || u.email_verified) fail(400, 'code_expired'); // already confirmed accounts sign in with their password
  await useCodeLimited(req, u.id, 'verify', body.code);
  await db.run('UPDATE users SET email_verified = 1 WHERE id = ?', u.id);
  setCookie(sessionCookie(await newSession(u.id), SESSION_AGE));
  return publicUserById(u.id);
}, { auth: false });

route('POST', '/api/auth/resend', async ({ req, body }) => {
  const u = await userByEmail(str(body.email, 120).toLowerCase());
  if (u && !u.email_verified) { await mailQuota(req); await issueCode(u, 'verify', u.email); }
  return { ok: true };
}, { auth: false });

// Forgot password, step 1: email a reset code. The answer is the same whether or not the email has an account.
route('POST', '/api/auth/forgot', async ({ req, body }) => {
  const email = str(body.email, 120).toLowerCase();
  if (!EMAIL.test(email)) fail(400, 'email_invalid');
  await mailQuota(req);
  const u = await userByEmail(email);
  if (u) {
    try { await issueCode(u, 'reset', u.email); }
    catch (e) { if (e.code !== 'code_wait') throw e; } // a code went out less than a minute ago: it is still valid
  }
  return { ok: true, email };
}, { auth: false });

// Forgot password, step 2: code + new password. Signs out every other session and signs this one in.
route('POST', '/api/auth/reset', async ({ req, body, setCookie }) => {
  const email = str(body.email, 120).toLowerCase(), password = String(body.password || '');
  if (password.length < 6) fail(400, 'password_short');
  const u = await userByEmail(email);
  if (!u) fail(400, 'code_expired');
  await useCodeLimited(req, u.id, 'reset', body.code);
  // the code arrived by email, so the address is proven as well
  await db.run('UPDATE users SET pass = ?, email_verified = 1 WHERE id = ?', hashPassword(password), u.id);
  await db.run('DELETE FROM sessions WHERE user_id = ?', u.id);
  await limiter.clear('login:' + email);
  setCookie(sessionCookie(await newSession(u.id), SESSION_AGE));
  return publicUserById(u.id);
}, { auth: false });

route('POST', '/api/auth/login', async ({ req, body, setCookie }) => {
  const email = str(body.email, 120).toLowerCase();
  const kAcc = 'login:' + email, kIp = 'loginip:' + clientIp(req);
  await guard(kAcc, 'loginAccount'); await guard(kIp, 'loginIp');
  const u = await userByEmail(email);
  if (!u || !checkPassword(body.password || '', u.pass)) {
    await count(kAcc, 'loginAccount'); await count(kIp, 'loginIp');
    const w = Math.max(await limiter.wait(kAcc, LIMITS.loginAccount.limit), await limiter.wait(kIp, LIMITS.loginIp.limit));
    if (w) tooMany(w);
    fail(401, 'bad_login', { left: await limiter.left(kAcc, LIMITS.loginAccount.limit) });
  }
  await limiter.clear(kAcc);
  if (!u.email_verified) {
    try { await issueCode(u, 'verify', u.email); } catch (e) { if (e.code !== 'code_wait') throw e; }
    fail(403, 'not_verified');
  }
  setCookie(sessionCookie(await newSession(u.id), SESSION_AGE));
  return publicUser(u);
}, { auth: false });

route('POST', '/api/auth/logout', async ({ req, setCookie }) => {
  const t = cookies(req).sid;
  if (t) await db.run('DELETE FROM sessions WHERE token = ?', t);
  setCookie(sessionCookie('', 0));
  return { ok: true };
}, { auth: false });

route('GET', '/api/me', ({ user }) => publicUser(user));

route('PATCH', '/api/me', async ({ req, user, body }) => {
  if (body.name !== undefined) {
    const name = str(body.name, 60);
    if (name.length < 2) fail(400, 'name_short');
    await db.run('UPDATE users SET name = ? WHERE id = ?', name, user.id);
    await db.run('UPDATE surveys SET owner_name = ? WHERE owner_id = ?', name, user.id);
  }
  if (body.email !== undefined) {
    const email = str(body.email, 120).toLowerCase();
    if (email !== user.email.toLowerCase()) { // new address only takes effect after its code is confirmed
      if (!EMAIL.test(email)) fail(400, 'email_invalid');
      if (await db.get('SELECT 1 FROM users WHERE lower(email) = ? AND id != ? AND email_verified = 1', email, user.id)) fail(409, 'email_taken');
      if (!await domainReceivesMail(email)) fail(400, 'email_unreal');
      await mailQuota(req);
      await issueCode(user, 'change', email);
      await db.run('UPDATE users SET pending_email = ? WHERE id = ?', email, user.id);
    }
  }
  if (body.lang !== undefined) await db.run('UPDATE users SET lang = ? WHERE id = ?', body.lang === 'en' ? 'en' : 'ar', user.id);
  if (body.avatar !== undefined) {
    const a = body.avatar === null ? null : str(body.avatar, 80);
    if (a !== null && !/^\/uploads\/[a-f0-9]{32}\.(jpg|png|webp)$/.test(a)) fail(400, 'bad_input');
    await db.run('UPDATE users SET avatar = ? WHERE id = ?', a, user.id);
  }
  return publicUserById(user.id);
});

route('POST', '/api/me/email/verify', async ({ req, user, body }) => {
  const row = await useCodeLimited(req, user.id, 'change', body.code);
  const other = await db.get('SELECT * FROM users WHERE lower(email) = ? AND id != ?', row.email, user.id);
  if (other?.email_verified) fail(409, 'email_taken');
  if (other) await db.run('DELETE FROM users WHERE id = ?', other.id); // abandoned, never-confirmed sign-up
  await db.run('UPDATE users SET email = ?, pending_email = NULL WHERE id = ?', row.email, user.id);
  return publicUserById(user.id);
});

route('POST', '/api/me/email/resend', async ({ req, user }) => {
  if (!user.pending_email) fail(400, 'code_expired');
  await mailQuota(req);
  await issueCode(user, 'change', user.pending_email);
  return { ok: true };
});

route('DELETE', '/api/me/email/pending', async ({ user }) => {
  await db.run('UPDATE users SET pending_email = NULL WHERE id = ?', user.id);
  await db.run("DELETE FROM email_codes WHERE user_id = ? AND purpose = 'change'", user.id);
  return publicUserById(user.id);
});

route('POST', '/api/me/password', async ({ user, body, req }) => {
  await checkPasswordLimited(user, body.current);
  const next = String(body.next || '');
  if (next.length < 6) fail(400, 'password_short');
  await db.run('UPDATE users SET pass = ? WHERE id = ?', hashPassword(next), user.id);
  await db.run('DELETE FROM sessions WHERE user_id = ? AND token != ?', user.id, cookies(req).sid);
  return { ok: true };
});

route('DELETE', '/api/me', async ({ user, body, setCookie }) => {
  await checkPasswordLimited(user, body.password);
  await leaveTeam(user);
  await db.run("DELETE FROM surveys WHERE owner_id = ? AND scope = 'personal'", user.id);
  await db.run('UPDATE surveys SET owner_id = NULL WHERE owner_id = ?', user.id); // team work stays with the team
  await db.run('DELETE FROM users WHERE id = ?', user.id);
  setCookie(sessionCookie('', 0));
  return { ok: true };
});

route('POST', '/api/upload', async ({ body }) => {
  const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(body.data || ''));
  if (!m) fail(400, 'bad_image');
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 5 * 1024 * 1024) fail(413, 'too_large');
  const name = crypto.randomBytes(16).toString('hex') + '.' + (m[1] === 'jpeg' ? 'jpg' : m[1]);
  await putImage(name, buf);
  return { url: '/uploads/' + name };
});

// ----- surveys -----
route('GET', '/api/surveys', async ({ user }) =>
  (await db.all('SELECT * FROM surveys WHERE owner_id = ? ORDER BY created_at DESC', user.id)).map(r => rowToSurvey(r, false)));

route('POST', '/api/surveys', async ({ user, body }) => {
  const street = str(body.street, 120);
  if (!street) fail(400, 'street_required');
  const geometry = Array.isArray(body.geometry) ? body.geometry
    .filter(p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite))
    .slice(0, 1000).map(([a, b]) => [Math.round(a * 1e6) / 1e6, Math.round(b * 1e6) / 1e6]) : [];
  if (!geometry.length) fail(400, 'geometry_required');
  const answers = cleanAnswers(body.answers);
  const { score, sections } = scoreSurvey(answers);
  const scope = body.scope === 'team' && user.team_id ? 'team' : 'personal';
  const streetPhotos = cleanStreetPhotos(body.streetPhotos);
  const method = body.method === 'photos' && streetPhotos.length ? 'photos' : 'manual';
  const { id } = await db.run(`INSERT INTO surveys
      (owner_id, owner_name, team_id, scope, street, place, period, geometry, length_m, answers, notes, score, section_scores, created_at,
       method, photos, photo_consent)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    user.id, user.name, scope === 'team' ? user.team_id : null, scope, street, str(body.place, 200) || null,
    body.period === 'night' ? 'night' : 'day', JSON.stringify(geometry),
    Number.isFinite(body.lengthM) ? Math.round(body.lengthM) : null, JSON.stringify(answers),
    str(body.notes, 2000) || null, score, JSON.stringify(sections), now(),
    method, streetPhotos.length ? JSON.stringify(streetPhotos) : null, body.consent === true ? 1 : 0);
  return rowToSurvey(await surveyById(id));
});

route('GET', '/api/surveys/:id', async ({ user, params }) => {
  const r = await loadSurvey(user, params.id);
  const s = rowToSurvey(r);
  if (r.team_id && r.scope !== 'personal' && r.team_id === user.team_id) {
    const g = (await streetGroups(r.team_id)).find(g => g.key === streetKey(r.street));
    if (g) s.group = { key: g.key, count: g.count, average: g.average };
  }
  return s;
});

route('DELETE', '/api/surveys/:id', async ({ user, params }) => {
  const r = await loadSurvey(user, params.id);
  const team = await teamOf(user);
  if (r.owner_id !== user.id && !(team && team.leader_id === user.id && r.team_id === team.id)) fail(403, 'forbidden');
  await db.run('DELETE FROM surveys WHERE id = ?', r.id);
  return { ok: true };
});

route('POST', '/api/surveys/:id/share', async ({ user, params, body }) => {
  const r = await loadSurvey(user, params.id);
  if (r.owner_id !== user.id) fail(403, 'forbidden');
  if (body.share === false) {
    if (r.scope === 'shared') await db.run("UPDATE surveys SET scope = 'personal', team_id = NULL WHERE id = ?", r.id);
  } else {
    if (!user.team_id) fail(400, 'no_team');
    if (r.scope === 'personal') await db.run("UPDATE surveys SET scope = 'shared', team_id = ? WHERE id = ?", user.team_id, r.id);
  }
  return rowToSurvey(await surveyById(r.id));
});

// Photo survey: suggest answers from the guided street photos. Nothing is stored; the answers come back with the survey.
route('POST', '/api/vision', async ({ user, body }) => {
  if (!aiEnabled()) fail(503, 'ai_off');
  if (body.consent !== true) fail(400, 'consent_required');
  const list = cleanStreetPhotos(body.photos);
  if (list.length < 3) fail(400, 'photos_few');
  const k = 'vision:' + user.id;
  await guard(k, 'vision');
  const images = [];
  for (const p of list) { const im = await readUpload(p.url); if (im) images.push({ ...im, slot: p.slot, url: p.url }); }
  if (images.length < 3) fail(400, 'photos_few');
  await count(k, 'vision');
  try {
    return await analyzePhotos({
      street: str(body.street, 120), place: str(body.place, 200),
      lengthM: Number.isFinite(body.lengthM) ? Math.round(body.lengthM) : null,
      period: body.period === 'night' ? 'night' : 'day', images,
    }, body.lang);
  } catch (e) {
    console.warn('[vision] failed:', e.message);
    fail(502, 'ai_failed');
  }
});

// Photos sent with the recommendations, only when the surveyor agreed: photos attached to failed items first, then the street photos.
async function recommendationImages(s) {
  if (!s.photoConsent) return [];
  const wanted = [];
  for (const q of QUESTIONS) {
    const a = s.answers[q.id];
    if (a?.v === 'no') for (const url of a.photos || []) wanted.push({ url, label: `attached by the surveyor to the failed item "${q.en}"` });
  }
  for (const p of s.streetPhotos) wanted.push({ url: p.url, label: `street photo: ${SLOTS[p.slot]}` });
  const out = [];
  for (const w of wanted) {
    if (out.length >= 8 || out.some(o => o.url === w.url)) continue;
    const im = await readUpload(w.url);
    if (im) out.push({ ...im, url: w.url, label: w.label });
  }
  return out;
}

route('POST', '/api/surveys/:id/analyze', async ({ user, params, body }) => {
  const r = await loadSurvey(user, params.id);
  const s = rowToSurvey(r);
  const ai = await analyze({
    street: s.street, place: s.place, period: s.period, length_m: s.lengthM, notes: s.notes,
    score: s.score, section_scores: s.sections, answers: s.answers,
    images: await recommendationImages(s),
  }, body.lang);
  await db.run('UPDATE surveys SET ai = ? WHERE id = ?', JSON.stringify(ai), r.id);
  return ai;
});

// ----- team -----
route('GET', '/api/team', async ({ user }) => {
  const team = await teamOf(user);
  if (!team) return { team: null };
  const members = await db.all('SELECT id, name, avatar, team_role AS role FROM users WHERE team_id = ? ORDER BY team_joined_at', team.id);
  return {
    team: { id: team.id, name: team.name, code: team.code, leaderId: team.leader_id },
    members, surveys: (await teamRows(team.id)).map(r => rowToSurvey(r, false)), streets: await streetGroups(team.id),
  };
});

// Map of every street the user can see (their own surveys + the team's), one entry per street.
// A street surveyed several times shows the average score; weakest streets come first.
route('GET', '/api/map', async ({ user }) => {
  const rows = await db.all(`SELECT * FROM surveys WHERE owner_id = ?
                           OR (team_id IS NOT NULL AND team_id = ? AND scope != 'personal')
                           ORDER BY created_at DESC`, user.id, user.team_id ?? -1);
  const groups = new Map();
  for (const r of rows) {
    const key = streetKey(r.street) || 'id:' + r.id;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  const streets = [...groups].map(([key, list]) => {
    const latest = list[0];
    return {
      key, street: latest.street, place: latest.place,
      average: avg(list.map(r => r.score)), count: list.length,
      mine: list.some(r => r.owner_id === user.id), team: list.some(r => r.team_id && r.scope !== 'personal'),
      lastAt: latest.created_at,
      lines: list.map(r => JSON.parse(r.geometry)), // every surveyed stretch of this street
      surveys: list.map(r => ({ id: r.id, score: r.score, ownerName: r.owner_name, mine: r.owner_id === user.id, createdAt: r.created_at, period: r.period })),
    };
  }).sort((a, b) => (a.average ?? 101) - (b.average ?? 101) || b.count - a.count);
  return { streets, inTeam: !!user.team_id };
});

// One street surveyed by several team members: every survey, its author and score, plus the averages.
route('GET', '/api/team/streets/:key', async ({ user, params }) => {
  if (!user.team_id) fail(400, 'no_team');
  const key = decodeURIComponent(params.key);
  const rows = (await teamRows(user.team_id)).filter(r => streetKey(r.street) === key);
  if (!rows.length) fail(404, 'not_found');
  const surveys = rows.map(r => rowToSurvey(r));
  const sections = {};
  for (const s of SECTIONS) sections[s.id] = avg(surveys.map(x => x.sections[s.id]));
  return {
    key, street: rows[rows.length - 1].street,
    average: avg(rows.map(r => r.score)), sections,
    surveys: surveys.map(s => ({
      id: s.id, ownerId: s.ownerId, ownerName: s.ownerName, score: s.score, period: s.period,
      createdAt: s.createdAt, street: s.street, geometry: s.geometry,
    })),
  };
});

route('POST', '/api/team', async ({ user, body }) => {
  if (user.team_id) fail(409, 'already_in_team');
  const name = str(body.name, 50);
  if (name.length < 2) fail(400, 'team_name_short');
  const { id } = await db.run('INSERT INTO teams (name, code, leader_id, created_at) VALUES (?, ?, ?, ?) RETURNING id',
    name, await teamCode(), user.id, now());
  await db.run("UPDATE users SET team_id = ?, team_role = 'leader', team_joined_at = ? WHERE id = ?", id, now(), user.id);
  return publicUserById(user.id);
});

route('POST', '/api/team/join', async ({ user, body }) => {
  if (user.team_id) fail(409, 'already_in_team');
  const team = await db.get('SELECT * FROM teams WHERE code = ?', str(body.code, 20));
  if (!team) fail(404, 'team_not_found');
  if (!JOIN_ROLES.includes(body.role)) fail(400, 'role_required');
  await db.run('UPDATE users SET team_id = ?, team_role = ?, team_joined_at = ? WHERE id = ?', team.id, body.role, now(), user.id);
  return publicUserById(user.id);
});

route('PATCH', '/api/team/role', async ({ user, body }) => {
  const team = await teamOf(user);
  if (!team) fail(400, 'no_team');
  if (team.leader_id === user.id) fail(400, 'leader_fixed');
  if (!JOIN_ROLES.includes(body.role)) fail(400, 'role_required');
  await db.run('UPDATE users SET team_role = ? WHERE id = ?', body.role, user.id);
  return publicUserById(user.id);
});

route('POST', '/api/team/leave', async ({ user }) => {
  await leaveTeam(user);
  return publicUserById(user.id);
});

route('DELETE', '/api/team', async ({ user }) => {
  const team = await teamOf(user);
  if (!team || team.leader_id !== user.id) fail(403, 'forbidden');
  await closeTeam(team.id);
  return publicUserById(user.id);
});

route('DELETE', '/api/team/members/:id', async ({ user, params }) => {
  const team = await teamOf(user);
  if (!team || team.leader_id !== user.id) fail(403, 'forbidden');
  const id = Number(params.id);
  if (!Number.isSafeInteger(id) || id === user.id) fail(400, 'bad_input');
  await db.run('UPDATE users SET team_id = NULL, team_role = NULL, team_joined_at = NULL WHERE id = ? AND team_id = ?', id, team.id);
  return { ok: true };
});

// ---------- server ----------
async function readBody(req, limit = 8 * 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > limit) fail(413, 'too_large');
    chunks.push(c);
  }
  if (!size) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { fail(400, 'bad_json'); }
}

async function serveFile(res, file, cache) {
  try {
    const s = await stat(file);
    if (!s.isFile()) return false;
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': cache });
    res.end(await readFile(file));
    return true;
  } catch { return false; }
}

function safeJoin(base, p) {
  const full = path.normalize(path.join(base, decodeURIComponent(p)));
  return full.startsWith(base) ? full : null;
}

// One handler for both `npm start` (node:http, below) and Vercel (api/index.js).
// On Vercel, static files in public/ are served by Vercel itself; /api/* and /uploads/* come here.
export async function handler(req, res) {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  try {
    if (p.startsWith('/api/')) {
      const r = routes.find(r => r.method === req.method && r.re.test(p));
      if (!r) fail(404, 'not_found');
      const user = await getUser(req);
      if (r.auth && !user) fail(401, 'unauthorized');
      const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
      const secure = isHttps(req);
      const body = ['POST', 'PATCH', 'DELETE', 'PUT'].includes(req.method) ? await readBody(req) : {};
      const data = await r.handler({ req, user, body, params: r.re.exec(p).groups || {}, setCookie: c => (headers['Set-Cookie'] = secure ? c + '; Secure' : c) });
      res.writeHead(200, headers);
      return res.end(JSON.stringify(data));
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') fail(405, 'method');
    if (p.startsWith('/uploads/')) {
      // Photos live in the private Storage bucket; the URL stays the same as when they were files on disk.
      if (!UPLOAD_URL.test(p)) fail(404, 'not_found');
      const im = await getImage(path.basename(p));
      if (!im) fail(404, 'not_found');
      res.writeHead(200, { 'Content-Type': im.mime, 'Content-Length': im.data.length, 'Cache-Control': 'private, max-age=31536000, immutable' });
      return res.end(req.method === 'HEAD' ? undefined : im.data);
    }
    const f = safeJoin(PUBLIC, p === '/' ? 'index.html' : p.slice(1));
    if (f && await serveFile(res, f, 'no-cache')) return;
    await serveFile(res, path.join(PUBLIC, 'index.html'), 'no-cache'); // SPA fallback
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 500;
    if (status === 500) console.error(e);
    if (!res.headersSent) res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      ...(e instanceof HttpError && e.extra?.retryAfter ? { 'Retry-After': String(e.extra.retryAfter) } : {}),
    });
    res.end(JSON.stringify({ error: e instanceof HttpError ? e.code : 'server_error', ...(e instanceof HttpError ? e.extra : {}) }));
  }
}

// Vercel detects server.js at the project root as its entry point and needs a default export.
export default handler;

// `npm start` / `node server.js`: run a normal web server. On Vercel: do nothing here.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  http.createServer(handler).listen(PORT, () => {
    console.log(`Masar is running → http://localhost:${PORT}`);
    console.log(aiEnabled() ? `Recommendations: Gemini (${process.env.GEMINI_MODEL || 'default model list'}), local rules if unavailable` : 'Recommendations: local rules (set GEMINI_API_KEY in .env to use Gemini)');
    console.log(mailEnabled() ? `Email codes: sent from ${process.env.SMTP_USER}` : 'Email codes: printed here (SMTP not configured)');
  });
}
