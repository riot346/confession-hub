'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const db = require('./src/db');
const q = require('./src/queries');
const views = require('./src/views');
const { normalise } = require('./src/text');
const { CATEGORIES, REACTIONS, LIMITS } = require('./src/config');

const PORT = Number(process.env.PORT || 3000);
const BASE_URL = (process.env.BASE_URL || `http://localhost:${PORT}`).replace(/\/$/, '');
const TRUST_PROXY = process.env.TRUST_PROXY === '1';
const RATE_SCALE = Number(process.env.RATE_SCALE || 1);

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
'Content-Security-Policy': "default-src 'self'; script-src 'self' https://bicea.org/ https://afders.org/ 'sha256-wNwz+Y9w5l4/vg5h+UwbZ+3IDePtGf7vhmhX//7evhk=' 'sha256-d+VYdko5dS1buM5jc5TVtUzONx/xnXA2DAyjEZtp1oU='; img-src 'self' data: blob: https://www.kyotoanimation.co.jp/; style-src 'self' 'unsafe-inline'; frame-src 'self' https://bicea.org/ https://%2A.bicea.org/; connect-src 'self' https://bicea.org/ https://%2A.bicea.org/; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
'X-Content-Type-Options': 'nosniff',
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

const STATIC = { '/style.css': 'text/css', '/app.js': 'text/javascript', '/icon.png': 'image/png', '/og.png': 'image/png', '/fonts/lora.ttf': 'font/ttf', '/fonts/inter.otf': 'font/otf', '/fonts/inter-bold.otf': 'font/otf' };

function readJson(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; if (raw.length > 8000) { reject(new Error('too big')); req.destroy(); } });
    req.on('end', () => { try { const v = JSON.parse(raw || '{}'); resolve(v && typeof v === 'object' ? v : {}); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}

const approved = (id) => db.prepare('SELECT id FROM confessions WHERE id=?').get(id);

function submit(req, res, data, kind, confessionId) {
  const isComment = kind === 'comment';
  if (data.website) return json(req, res, 200, { ok: true }); // honeypot: bots get a fake success
  if (limited(req, kind, isComment ? 10 : 5, 10)) return json(req, res, 429, { error: 'You’re posting very fast. Try again in a few minutes.' });
  const body = normalise(data.body);
  const min = isComment ? LIMITS.commentMin : LIMITS.confessionMin;
  const max = isComment ? LIMITS.commentMax : LIMITS.confessionMax;
  if (body.length < min || body.length > max) return json(req, res, 400, { error: `Write between ${min} and ${max} characters.` });
  if (!isComment && !Object.hasOwn(CATEGORIES, data.category)) return json(req, res, 400, { error: 'Pick a category.' });
  if (isComment) {
    db.prepare("INSERT INTO comments (confession_id, body, status, flags, created_at) VALUES (?,?, 'approved', '', ?)").run(confessionId, body, Date.now());
    return json(req, res, 201, { ok: true });
  }
  // The raw one-time owner token is returned to the author's browser; only its HMAC is stored.
  const deleteToken = crypto.randomBytes(32).toString('hex');
  const result = db.prepare("INSERT INTO confessions (body, category, status, flags, delete_token_hash, created_at) VALUES (?, ?, 'approved', '', ?, ?)").run(body, data.category, hmac(`delete:confession:${deleteToken}`), Date.now());
  return json(req, res, 201, { ok: true, id: Number(result.lastInsertRowid), deleteToken });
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
  if ((m = url.pathname.match(/^\/api\/confessions\/(\d+)\/delete$/))) {
    const id = +m[1];
    if (typeof data.deleteToken !== 'string' || !/^[a-f0-9]{64}$/.test(data.deleteToken)) return json(req, res, 400, { error: 'Invalid deletion code.' });
    if (limited(req, 'delete', 20, 10)) return json(req, res, 429, { error: 'Too many deletion attempts. Try again later.' });
    const row = db.prepare('SELECT delete_token_hash FROM confessions WHERE id=?').get(id);
    const supplied = hmac(`delete:confession:${data.deleteToken}`);
    const stored = row?.delete_token_hash || '';
    const valid = stored.length === supplied.length && crypto.timingSafeEqual(Buffer.from(stored), Buffer.from(supplied));
    if (!valid) return json(req, res, 403, { error: 'This deletion code does not match this confession.' });
    db.prepare('DELETE FROM confessions WHERE id=?').run(id); // comments and reactions cascade automatically
    return json(req, res, 200, { ok: true });
  }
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
  return json(req, res, 404, { error: 'Not found.' });
}

function sitemap() {
  const urls = ['/', '/trending', '/confess', '/guidelines', ...Object.keys(CATEGORIES).map((c) => `/c/${c}`),
    ...db.prepare("SELECT id FROM confessions WHERE is_sample=0 ORDER BY id DESC LIMIT 5000").all().map((r) => `/confession/${r.id}`)];
  return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map((u) => `<url><loc>${views.esc(BASE_URL + u)}</loc></url>`).join('')}</urlset>`;
}

async function handle(req, res) {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  const base = BASE_URL;

  if (req.method === 'POST' && p.startsWith('/api/')) {
    if (!String(req.headers['content-type']).startsWith('application/json')) return json(req, res, 415, { error: 'JSON only.' });
    if (req.headers['sec-fetch-site'] === 'cross-site') return json(req, res, 403, { error: 'Forbidden.' });
    return publicApi(req, res, url);
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return json(req, res, 405, { error: 'Method not allowed.' });

  if (p === '/api/latest') {
    const since = Number(url.searchParams.get('since')) || 0;
    const row = db.prepare("SELECT COALESCE(MAX(id),0) latest, COALESCE(SUM(id>?),0) fresh FROM confessions").get(since);
    return json(req, res, 200, row);
  }
  if (Object.hasOwn(STATIC, p)) return send(req, res, 200, fs.readFileSync(path.join(__dirname, 'public', p)), STATIC[p], { 'Cache-Control': 'public, max-age=3600' });
  if (p === '/robots.txt') return send(req, res, 200, `User-agent: *\nDisallow: /api/\nSitemap: ${base}/sitemap.xml\n`, 'text/plain');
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
  return send(req, res, 404, views.notFound({ base }));
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((err) => {
    console.error(err.message); // never log request bodies or addresses
    if (!res.headersSent) json(req, res, 400, { error: 'Something went wrong.' });
  });
});

server.listen(PORT, () => console.log(`Confession Hub running on ${BASE_URL}`));
