'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const dir = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
fs.mkdirSync(dir, { recursive: true });
const db = new DatabaseSync(path.join(dir, 'confessions.db'));

// Privacy by design: no column anywhere holds a name, email, IP address or device ID for an author.
db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA secure_delete = ON;
CREATE TABLE IF NOT EXISTS confessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  body TEXT NOT NULL,
  category TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  flags TEXT NOT NULL DEFAULT '',
  is_sample INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  confession_id INTEGER NOT NULL REFERENCES confessions(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  flags TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS reactions (
  confession_id INTEGER NOT NULL REFERENCES confessions(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  voter TEXT NOT NULL,
  PRIMARY KEY (confession_id, kind, voter)
);
CREATE TABLE IF NOT EXISTS reports (
  target_type TEXT NOT NULL CHECK (target_type IN ('confession','comment')),
  target_id INTEGER NOT NULL,
  reason TEXT NOT NULL,
  reporter TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (target_type, target_id, reporter)
);
CREATE INDEX IF NOT EXISTS idx_conf_feed ON confessions(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_comm ON comments(confession_id, status);
`);

module.exports = db;
