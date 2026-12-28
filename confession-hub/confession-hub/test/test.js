'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { screen } = require('../src/moderation');

test('filter blocks private info, threats, abuse and spam', () => {
  for (const bad of ['mail me at ada@example.com please', 'call 0803 123 4567 now', 'see www.freemoney.com today', 'follow @some_user on there',
    'my ig is coolguy99 yes', 'she lives at 12 Allen Avenue Ikeja', 'i will kill you tomorrow', 'just kys already', 'double your money with us', 'aaaaaaaaaaaaaaaaaaaaaaaa']) {
    assert.ok(screen(bad).blocked, bad);
  }
});

test('filter lets ordinary confessions through and flags risk', () => {
  for (const ok of ['I ate my flatmate’s leftovers and blamed the cat.', 'I have 2 brothers and I was born in 2004, I think about it daily.', 'This exam is going to kill me.']) {
    assert.strictEqual(screen(ok).blocked, null, ok);
  }
  assert.ok(screen('lately I want to die and nobody knows').crisis);
});

test('submit, moderate, react, comment, report', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ch-'));
  const port = 4100 + Math.floor(Math.random() * 500);
  const server = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, PORT: port, DATA_DIR: dir, ADMIN_PASSWORD: 'test-password-123', TRUST_PROXY: '1', NODE_NO_WARNINGS: '1' },
  });
  t.after(() => { server.kill(); fs.rmSync(dir, { recursive: true, force: true }); });
  await new Promise((r) => server.stdout.once('data', r));
  const base = `http://localhost:${port}`;
  const post = async (url, data, headers = {}) => {
    const r = await fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(data) });
    return { status: r.status, ...(await r.json()) };
  };
  const auth = { Authorization: 'Bearer test-password-123' };
  const page = async (url) => { const r = await fetch(base + url); return { status: r.status, text: await r.text() }; };
  const token = 'abcdefabcdefabcdef';
  const body = 'I secretly love <script>alert(1)</script> pineapple on pizza.';

  assert.strictEqual((await post('/api/confessions', { body, category: 'unpopular' })).status, 201);
  assert.ok(!(await page('/')).text.includes('pineapple'), 'pending posts stay private');
  assert.strictEqual((await page('/confession/1')).status, 404);
  assert.strictEqual((await post('/api/admin/confession/1', { action: 'approve' })).status, 401);
  assert.strictEqual((await post('/api/admin/confession/1', { action: 'approve' }, auth)).status, 200);
  const home = (await page('/')).text;
  assert.ok(home.includes('pineapple') && !home.includes('<script>alert'), 'published and escaped');

  assert.strictEqual((await post('/api/confessions/1/react', { kind: 'like', token })).count, 1);
  assert.strictEqual((await post('/api/confessions/1/react', { kind: 'like', token })).count, 0, 'second tap removes');
  assert.strictEqual((await post('/api/confessions/1/react', { kind: 'nope', token })).status, 400);

  assert.strictEqual((await post('/api/confessions/1/comments', { body: 'Honestly same here' })).status, 201);
  assert.ok(!(await page('/confession/1')).text.includes('Honestly same'), 'comment waits for review');
  await post('/api/admin/comment/1', { action: 'approve' }, auth);
  assert.ok((await page('/confession/1')).text.includes('Honestly same'));

  for (let i = 1; i <= 3; i++) {
    await post('/api/report', { type: 'confession', id: 1, reason: 'spam', token }, { 'X-Forwarded-For': `10.0.0.${i}` });
  }
  assert.strictEqual((await page('/confession/1')).status, 404, 'three reports hide it');
  const queue = await (await fetch(`${base}/api/admin/queue`, { headers: auth })).json();
  assert.strictEqual(queue.queue[0].flags, 'hidden by reports');

  assert.strictEqual((await post('/api/confessions', { body: 'x'.repeat(2000), category: 'random' })).status, 400);
  assert.strictEqual((await post('/api/confessions', { body: 'A perfectly fine confession here.', category: 'constructor' })).status, 400);
  for (const url of ['/trending', '/c/love', '/confess', '/guidelines', '/admin', '/sitemap.xml', '/robots.txt', '/?sort=popular']) {
    assert.strictEqual((await page(url)).status, 200, url);
  }
  let last;
  for (let i = 0; i < 6; i++) last = await post('/api/confessions', { body: 'A perfectly fine confession here.', category: 'random' });
  assert.strictEqual(last.status, 429, 'rate limited');
});
