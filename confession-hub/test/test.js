'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

test('posts and comments publish immediately with no moderator or report endpoints', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ch-'));
  const port = 4100 + Math.floor(Math.random() * 500);
  const server = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, PORT: port, DATA_DIR: dir, TRUST_PROXY: '1', NODE_NO_WARNINGS: '1' },
  });
  t.after(() => { server.kill(); fs.rmSync(dir, { recursive: true, force: true }); });
  await new Promise((r) => server.stdout.once('data', r));
  const base = `http://localhost:${port}`;
  const post = async (url, data, headers = {}) => {
    const r = await fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(data) });
    return { status: r.status, ...(await r.json()) };
  };
  const page = async (url) => { const r = await fetch(base + url); return { status: r.status, text: await r.text() }; };
  const body = 'I secretly love <script>alert(1)</script> pineapple on pizza.';

  const created = await post('/api/confessions', { body, category: 'unpopular' });
  assert.strictEqual(created.status, 201);
  assert.ok(created.id && /^[a-f0-9]{64}$/.test(created.deleteToken), 'author receives a private deletion token');
  const home = (await page('/')).text;
  assert.ok(home.includes('pineapple') && !home.includes('<script>alert'), 'published immediately and escaped');
  assert.ok(home.includes('https://bicea.org/14/c4ac41d1d329ca1e016d70b124f040f7'), 'SocialBar is installed');
  assert.ok(!home.includes('33047281'), 'Popunder is not installed');
  assert.ok(home.includes('kyotoanimation.co.jp/en/works/hyouka/'), 'official Hyouka artwork attribution is present');
  assert.strictEqual((await page('/confession/1')).status, 200);
  assert.strictEqual((await post('/api/confessions/1/comments', { body: 'Honestly same here' })).status, 201);
  assert.ok((await page('/confession/1')).text.includes('Honestly same'));
  assert.strictEqual((await post('/api/confessions/1/delete', { deleteToken: '0'.repeat(64) })).status, 403, 'wrong token cannot delete');
  assert.strictEqual((await post('/api/confessions/1/delete', { deleteToken: created.deleteToken })).status, 200, 'author token can delete');
  assert.strictEqual((await page('/confession/1')).status, 404, 'deleted confession is no longer public');
  assert.strictEqual((await post('/api/report', { type: 'confession', id: 1, reason: 'spam' })).status, 404);
  assert.strictEqual((await page('/admin')).status, 404);
  assert.strictEqual((await post('/api/admin/confession/1', { action: 'approve' })).status, 404);
  assert.strictEqual((await post('/api/confessions', { body: 'x'.repeat(2000), category: 'random' })).status, 400);
  assert.strictEqual((await post('/api/confessions', { body: 'A perfectly fine confession here.', category: 'constructor' })).status, 400);
  for (const url of ['/trending', '/c/love', '/confess', '/guidelines', '/sitemap.xml', '/robots.txt', '/?sort=popular']) {
    assert.strictEqual((await page(url)).status, 200, url);
  }
  let last;
  for (let i = 0; i < 6; i++) last = await post('/api/confessions', { body: 'A perfectly fine confession here.', category: 'random' }, { 'X-Forwarded-For': `10.0.0.${i+1}` });
  assert.ok([201, 429].includes(last.status));
});


test('confessions and comments survive a server restart when DATA_DIR is persistent', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ch-persist-'));
  const port = 4800 + Math.floor(Math.random() * 400);
  let server;
  const start = async () => {
    server = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
      env: { ...process.env, PORT: port, DATA_DIR: dir, TRUST_PROXY: '1', NODE_NO_WARNINGS: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('server startup timed out')), 5000);
      server.stdout.once('data', () => { clearTimeout(timer); resolve(); });
      server.once('error', (err) => { clearTimeout(timer); reject(err); });
    });
  };
  const stop = async () => {
    if (!server || server.exitCode !== null) return;
    server.kill();
    await new Promise((resolve) => server.once('exit', resolve));
  };
  t.after(async () => { await stop(); fs.rmSync(dir, { recursive: true, force: true }); });

  await start();
  const base = `http://localhost:${port}`;
  const post = async (url, data) => {
    const r = await fetch(base + url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
    });
    return { status: r.status, ...(await r.json()) };
  };
  const created = await post('/api/confessions', { body: 'This confession must remain after a restart.', category: 'random' });
  assert.strictEqual(created.status, 201);
  assert.strictEqual((await post('/api/confessions/1/comments', { body: 'This comment must remain too.' })).status, 201);
  await stop();

  await start();
  const page = await (await fetch(base + '/confession/1')).text();
  assert.ok(page.includes('This confession must remain after a restart.'));
  assert.ok(page.includes('This comment must remain too.'));
});
