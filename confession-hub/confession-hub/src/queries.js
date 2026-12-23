'use strict';
const db = require('./db');
const PAGE = 12;

const COUNTS = `
  (SELECT COUNT(*) FROM reactions r WHERE r.confession_id = c.id) AS rcount,
  (SELECT COUNT(*) FROM comments m WHERE m.confession_id = c.id AND m.status='approved') AS ccount`;

function withReactions(rows) {
  if (!rows.length) return rows;
  const marks = rows.map(() => '?').join(',');
  const counts = db.prepare(
    `SELECT confession_id id, kind, COUNT(*) n FROM reactions WHERE confession_id IN (${marks}) GROUP BY 1,2`
  ).all(...rows.map((r) => r.id));
  for (const row of rows) {
    row.reactions = Object.fromEntries(counts.filter((c) => c.id === row.id).map((c) => [c.kind, c.n]));
  }
  return rows;
}

function feed({ sort = 'new', category = null, page = 1 } = {}) {
  const order = sort === 'popular' ? '(rcount + 2*ccount) DESC, c.created_at DESC, c.id DESC' : 'c.created_at DESC, c.id DESC';
  const where = category ? 'AND c.category = ?' : '';
  const args = category ? [category] : [];
  const rows = db.prepare(
    `SELECT c.*, ${COUNTS} FROM confessions c WHERE c.status='approved' ${where} ORDER BY ${order} LIMIT ? OFFSET ?`
  ).all(...args, PAGE + 1, (page - 1) * PAGE);
  return { items: withReactions(rows.slice(0, PAGE)), hasMore: rows.length > PAGE };
}

// Engagement from the last 7 days, decayed by the post's age.
function trending(limit = 5) {
  const now = Date.now();
  const rows = db.prepare(
    `SELECT c.*, ${COUNTS} FROM confessions c WHERE c.status='approved' AND c.created_at > ?`
  ).all(now - 7 * 864e5);
  const score = (r) => (r.rcount + 2 * r.ccount) / Math.pow((now - r.created_at) / 36e5 + 2, 1.2);
  return withReactions(rows.filter((r) => r.rcount + r.ccount > 0).sort((a, b) => score(b) - score(a)).slice(0, limit));
}

function discussions(limit = 5) {
  return db.prepare(
    `SELECT c.id, c.body, c.category, COUNT(m.id) recent FROM confessions c
     JOIN comments m ON m.confession_id = c.id AND m.status='approved' AND m.created_at > ?
     WHERE c.status='approved' GROUP BY c.id ORDER BY recent DESC, MAX(m.created_at) DESC LIMIT ?`
  ).all(Date.now() - 3 * 864e5, limit);
}

function one(id) {
  const row = db.prepare(`SELECT c.*, ${COUNTS} FROM confessions c WHERE c.id=? AND c.status='approved'`).get(id);
  return row ? withReactions([row])[0] : null;
}

const commentsFor = (id) =>
  db.prepare(`SELECT id, body, created_at FROM comments WHERE confession_id=? AND status='approved' ORDER BY created_at, id`).all(id);

module.exports = { feed, trending, discussions, one, commentsFor };
