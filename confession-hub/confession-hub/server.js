'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const db = require('./src/db');
const q = require('./src/queries');
const views = require('./src/views');
const { screen, normalise } = require('./src/moderation');
const { CATEGORIES, REACTIONS, REPORT_REASONS, LIMITS } = require('./src/config');

const PORT = Number(process.env.PORT || 3000);
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const BASE_URL = (process.env.BASE_URL || `http://localhost:${PORT}`).replace(/\/$/, '');
const TRUST_PROXY = process.env.TRUST_PROXY === '1';
const RATE_SCALE = Number(process.env.RATE_SCALE || 1);
const HIDE_AFTER_REPORTS = 3;

// Kept in a file so reaction de-duplication survives restarts.
const secretFile = path.join(process.env.DATA_DIR || path.join(__dirname, 'data'), 'secret');
if (!fs.existsSync(secretFile)) fs.writeFileSync(secretFile, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
const SECRET = process.env.SECRET || fs.readFileSync(secretFile, 'utf8');
const hmac = (s) => crypto.createHmac('sha256', SECRET).update(s).digest('hex');

// Rate limits live in memory only, keyed by a hash that changes on every restart.
const salt = crypto.randomBytes(16);
const hits = new Map();
setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (v.reset < now) hits.delete(k); }, 60_000).unref();

function clientKey(req) {
  // Use the address added by your own proxy (the last one); earlier entries can be forged.
  const ip = (TRUST_PROXY && req.headers['x-forwarded-for']?.split(',').pop().trim()) || req.socket.remoteAddress;
  return crypto.createHmac('sha256', salt).update(String(ip)).digest('base64');
}
function limited(req, action, max, minutes) {
  const key = action + clientKey(req);
  let entry = hits.get(key);
  if (!entry || entry.reset < Date.now()) hits.set(key, (entry = { n: 0, reset: Date.now() + minutes * 60_000 }));
  return ++entry.n > max * RATE_SCALE;
}

const SECURITY = {
'Content-Security-Policy': "default-src 'self'; script-src 'self' 'unsafe-inline' https:; img-src 'self' data: blob: https:; style-src 'self' 'unsafe-inline' https:; connect-src 'self' https:; frame-src 'self' https:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

function send(req, res, status, body, type = 'text/html; charset=utf-8', extra = {}) {
  const headers = { ...SECURITY, 'Content-Type': type, 'Cache-Control': 'no-store', ...extra };
  let out = Buffer.from(body);
  if (out.length > 1024 && /text|json|javascript|xml/.test(type) && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
    out = zlib.gzipSync(out);
    headers['Content-Encoding'] = 'gzip';
    headers.Vary = 'Accept-Encoding';
  }
  headers['Content-Length'] = out.length;
  res.writeHead(status, headers);
  res.end(req.method === 'HEAD' ? undefined : out);
}
const json = (req, res, status, data) => send(req, res, status, JSON.stringify(data), 'application/json');

const STATIC = { '/style.css': 'text/css', '/app.js': 'text/javascript', '/admin.js': 'text/javascript', '/icon.png': 'image/png', '/og.png': 'image/png', '/fonts/lora.ttf': 'font/ttf', '/fonts/inter.otf': 'font/otf', '/fonts/inter-bold.otf': 'font/otf' };

function readJson(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; if (raw.length > 8000) { reject(new Error('too big')); req.destroy(); } });
    req.on('end', () => { try { const v = JSON.parse(raw || '{}'); resolve(v && typeof v === 'object' ? v : {}); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}

const approved = (id) => db.prepare("SELECT id FROM confessions WHERE id=? AND status='approved'").get(id);

function submit(req, res, data, kind, confessionId) {
  const isComment = kind === 'comment';
  if (data.website) return json(req, res, 200, { ok: true }); // honeypot: bots get a fake success
  if (limited(req, kind, isComment ? 10 : 5, 10)) return json(req, res, 429, { error: 'You’re posting very fast. Try again in a few minutes.' });
  const body = normalise(data.body);
  const min = isComment ? LIMITS.commentMin : LIMITS.confessionMin;
  const max = isComment ? LIMITS.commentMax : LIMITS.confessionMax;
  if (body.length < min || body.length > max) return json(req, res, 400, { error: `Write between ${min} and ${max} characters.` });
  if (!isComment && !Object.hasOwn(CATEGORIES, data.category)) return json(req, res, 400, { error: 'Pick a category.' });
  const { blocked, flags, crisis } = screen(body);
  if (blocked) return json(req, res, 422, { error: `This looks like it contains ${blocked}. Please edit it and try again.`, crisis });
  if (isComment) {
  db.prepare("INSERT INTO comments (confession_id, body, flags, created_at, status) VALUES (?,?,?,?,'approved')").run(confessionId, body, flags.join(', '), Date.now());
} else {
  db.prepare("INSERT INTO confessions (body, category, flags, created_at, status) VALUES (?,?,?,?,'approved')").run(body, data.category, flags.join(', '), Date.now());
}
  return json(req, res, 201, { ok: true, crisis });
}

async function publicApi(req, res, url) {
  const data = await readJson(req);
  let m;
  if (url.pathname === '/api/confessions') return submit(req, res, data, 'confession');
  if ((m = url.pathname.match(/^\/api\/confessions\/(\d+)\/comments$/))) {
    if (!approved(+m[1])) return json(req, res, 404, { error: 'Confession not found.' });
    return submit(req, res, data, 'comment', +m[1]);
  }
  const token = typeof data.token === 'string' && /^[\w-]{16,64}$/.test(data.token) ? data.token : null;
  if ((m = url.pathname.match(/^\/api\/confessions\/(\d+)\/react$/))) {
    const id = +m[1];
    if (!token || !Object.hasOwn(REACTIONS, data.kind)) return json(req, res, 400, { error: 'Bad request.' });
    if (!approved(id)) return json(req, res, 404, { error: 'Confession not found.' });
    if (limited(req, 'react', 120, 10)) return json(req, res, 429, { error: 'Slow down a little.' });
    const voter = hmac(`${token}:${id}`);
    const removed = db.prepare('DELETE FROM reactions WHERE confession_id=? AND kind=? AND voter=?').run(id, data.kind, voter).changes;
    if (!removed) db.prepare('INSERT INTO reactions VALUES (?,?,?)').run(id, data.kind, voter);
    const n = db.prepare('SELECT COUNT(*) n FROM reactions WHERE confession_id=? AND kind=?').get(id, data.kind).n;
    return json(req, res, 200, { active: !removed, count: n });
  }
  if (url.pathname === '/api/report') {
    const { type, reason } = data;
    const id = Number(data.id);
    const table = { confession: 'confessions', comment: 'comments' }[type];
    if (!token || !Object.hasOwn({ confession: 1, comment: 1 }, type) || !Object.hasOwn(REPORT_REASONS, reason) || !Number.isInteger(id)) return json(req, res, 400, { error: 'Bad request.' });
    if (!db.prepare(`SELECT 1 FROM ${table} WHERE id=? AND status='approved'`).get(id)) return json(req, res, 404, { error: 'Post not found.' });
    if (limited(req, 'report', 10, 60)) return json(req, res, 429, { error: 'Too many reports. Try later.' });
    // One report per network per post, so clearing the browser token can't hide a post alone.
    const reporter = hmac(`report:${clientKey(req)}:${type}:${id}`);
    db.prepare('INSERT OR IGNORE INTO reports VALUES (?,?,?,?,?)').run(type, id, reason, reporter, Date.now());
    const n = db.prepare('SELECT COUNT(*) n FROM reports WHERE target_type=? AND target_id=?').get(type, id).n;
    if (n >= HIDE_AFTER_REPORTS) db.prepare(`UPDATE ${table} SET status='pending', flags='hidden by reports' WHERE id=?`).run(id);
    return json(req, res, 200, { ok: true });
  }
  return json(req, res, 404, { error: 'Not found.' });
}

function isAdmin(req) {
  const given = String(req.headers.authorization || '').replace(/^Bearer /, '');
  const a = crypto.createHash('sha256').update(given).digest();
  const b = crypto.createHash('sha256').update(ADMIN_PASSWORD).digest();
  return ADMIN_PASSWORD.length >= 10 && crypto.timingSafeEqual(a, b);
}

async function adminApi(req, res, url) {
  if (!isAdmin(req)) {
    if (limited(req, 'login', 10, 15)) return json(req, res, 429, { error: 'Too many attempts. Wait 15 minutes.' });
    return json(req, res, 401, { error: ADMIN_PASSWORD.length >= 10 ? 'Wrong password.' : 'Set ADMIN_PASSWORD (10+ characters) on the server first.' });
  }
  if (req.method === 'GET' && url.pathname === '/api/admin/queue') {
    const items = db.prepare(`
      SELECT 'confession' type, c.id, c.body, c.status, c.flags, c.created_at,
        (SELECT group_concat(reason, ', ') FROM reports WHERE target_type='confession' AND target_id=c.id) reports
      FROM confessions c
      UNION ALL
      SELECT 'comment', m.id, m.body, m.status, m.flags, m.created_at,
        (SELECT group_concat(reason, ', ') FROM reports WHERE target_type='comment' AND target_id=m.id)
      FROM comments m`);
    const queue = db.prepare(`SELECT * FROM (${items.sourceSQL}) WHERE status='pending' OR (status='approved' AND reports IS NOT NULL)
      ORDER BY (flags LIKE '%crisis%' OR flags LIKE '%minor%') DESC, reports IS NOT NULL DESC, created_at LIMIT 100`).all();
    return json(req, res, 200, { queue });
  }
  const m = url.pathname.match(/^\/api\/admin\/(confession|comment)\/(\d+)$/);
  if (req.method === 'POST' && m) {
    const { action } = await readJson(req);
    const table = m[1] === 'confession' ? 'confessions' : 'comments';
    const id = +m[2];
    if (action === 'approve') db.prepare(`UPDATE ${table} SET status='approved' WHERE id=?`).run(id);
    else if (action === 'delete') {
      if (m[1] === 'confession') db.prepare("DELETE FROM reports WHERE target_type='comment' AND target_id IN (SELECT id FROM comments WHERE confession_id=?)").run(id);
      db.prepare(`DELETE FROM ${table} WHERE id=?`).run(id);
    } else return json(req, res, 400, { error: 'Unknown action.' });
    db.prepare('DELETE FROM reports WHERE target_type=? AND target_id=?').run(m[1], id);
    return json(req, res, 200, { ok: true });
  }
  return json(req, res, 404, { error: 'Not found.' });
}

function sitemap() {
  const urls = ['/', '/trending', '/confess', '/guidelines', ...Object.keys(CATEGORIES).map((c) => `/c/${c}`),
    ...db.prepare("SELECT id FROM confessions WHERE status='approved' AND is_sample=0 ORDER BY id DESC LIMIT 5000").all().map((r) => `/confession/${r.id}`)];
  return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map((u) => `<url><loc>${views.esc(BASE_URL + u)}</loc></url>`).join('')}</urlset>`;
}

async function handle(req, res) {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  const base = BASE_URL;

  if (p.startsWith('/api/admin/')) return adminApi(req, res, url);
  if (req.method === 'POST' && p.startsWith('/api/')) {
    if (!String(req.headers['content-type']).startsWith('application/json')) return json(req, res, 415, { error: 'JSON only.' });
    if (req.headers['sec-fetch-site'] === 'cross-site') return json(req, res, 403, { error: 'Forbidden.' });
    return publicApi(req, res, url);
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return json(req, res, 405, { error: 'Method not allowed.' });

  if (p === '/api/latest') {
    const since = Number(url.searchParams.get('since')) || 0;
    const row = db.prepare("SELECT COALESCE(MAX(id),0) latest, COALESCE(SUM(id>?),0) fresh FROM confessions WHERE status='approved'").get(since);
    return json(req, res, 200, row);
  }
  if (Object.hasOwn(STATIC, p)) return send(req, res, 200, fs.readFileSync(path.join(__dirname, 'public', p)), STATIC[p], { 'Cache-Control': 'public, max-age=3600' });
  if (p === '/robots.txt') return send(req, res, 200, `User-agent: *\nDisallow: /admin\nDisallow: /api/\nSitemap: ${base}/sitemap.xml\n`, 'text/plain');
  if (p === '/sitemap.xml') return send(req, res, 200, sitemap(), 'application/xml');

  const sort = url.searchParams.get('sort') === 'popular' ? 'popular' : 'new';
  const page = Math.min(500, Math.max(1, parseInt(url.searchParams.get('page'), 10) || 1));
  const feed = (category) => views.feedPage({ base, path: p, category, sort, page, ...q.feed({ sort, category, page }), trend: q.trending(), talks: q.discussions() });
  let m;
  if (p === '/') return send(req, res, 200, feed(null));
  if ((m = p.match(/^\/c\/([a-z]+)$/)) && Object.hasOwn(CATEGORIES, m[1])) return send(req, res, 200, feed(m[1]));
  if ((m = p.match(/^\/confession\/(\d+)$/))) {
    const c = q.one(+m[1]);
    if (c) return send(req, res, 200, views.confessionPage({ base, c, comments: q.commentsFor(c.id) }));
  }
  if (p === '/confess') return send(req, res, 200, views.submitPage({ base }));
  if (p === '/trending') return send(req, res, 200, views.trendingPage({ base, trend: q.trending(20), talks: q.discussions() }));
  if (p === '/guidelines') return send(req, res, 200, views.guidelinesPage({ base }));
  if (p === '/admin') return send(req, res, 200, views.adminPage({ base }));
  return send(req, res, 404, views.notFound({ base }));
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((err) => {
    console.error(err.message); // never log request bodies or addresses
    if (!res.headersSent) json(req, res, 400, { error: 'Something went wrong.' });
  });
});

server.listen(PORT, () => console.log(`Confession Hub running on ${BASE_URL}`));
