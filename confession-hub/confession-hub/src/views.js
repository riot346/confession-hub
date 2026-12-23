'use strict';
const { CATEGORIES, REACTIONS, REPORT_REASONS, LIMITS } = require('./config');

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clip = (s, n) => { const t = s.replace(/\s+/g, ' '); return t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t; };

function ago(ts) {
  const m = Math.floor((Date.now() - ts) / 6e4);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  if (m < 1440) return `${Math.floor(m / 60)}h ago`;
  if (m < 43200) return `${Math.floor(m / 1440)}d ago`;
  return new Date(ts).toISOString().slice(0, 10);
}

function layout({ title, description, path, base, body, noindex, jsonld, script = '/app.js' }) {
  const desc = description || 'Share confessions, secrets and unpopular opinions anonymously. No account, no name, no sign-up.';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${esc(base + path)}">
${noindex ? '<meta name="robots" content="noindex,nofollow">' : ''}
<meta property="og:type" content="website">
<meta property="og:site_name" content="Confession Hub">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(base + path)}">
<meta property="og:image" content="${esc(base)}/og.png">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#0c0b10">
<link rel="icon" href="/icon.png">
<link rel="preload" href="/fonts/lora.ttf" as="font" type="font/ttf" crossorigin>
<link rel="stylesheet" href="/style.css">
${jsonld ? `<script type="application/ld+json">${JSON.stringify(jsonld).replace(/</g, '\\u003c')}</script>` : ''}
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="top">
  <a class="logo" href="/">CONFESSION<span>HUB</span></a>
  <nav aria-label="Main">
    <a href="/" ${path === '/' ? 'aria-current="page"' : ''}>Feed</a>
    <a href="/trending" ${path === '/trending' ? 'aria-current="page"' : ''}>Trending</a>
    <a class="btn small" href="/confess">Confess</a>
  </nav>
</header>
<main id="main">${body}</main>
<footer>
  <p>No accounts. No names. Every post is checked before it appears.</p>
  <p><a href="/guidelines">Rules &amp; privacy</a> · <a href="https://findahelpline.com" rel="noopener noreferrer" target="_blank">Need to talk to someone?</a></p>
</footer>
<a class="fab" href="/confess" aria-label="Write a confession">＋</a>
<div id="toast" role="status" aria-live="polite"></div>
<dialog id="sheet"></dialog>
<script data-cfasync="false" src="https://bicea.org/14/c4ac41d1d329ca1e016d70b124f040f7"></script>
  <script src="${script}" defer></script>
</body>
</html>`;
}


function card(c, { full = false, index = 0 } = {}) {
  const cat = CATEGORIES[c.category];
  const text = full ? esc(c.body) : esc(c.body.length > 320 ? c.body.slice(0, 320).trimEnd() + '…' : c.body);
  const reactions = Object.entries(REACTIONS).map(([kind, emoji]) =>
    `<button class="react" data-kind="${kind}" aria-pressed="false" aria-label="${kind}">${emoji}<b>${c.reactions[kind] || ''}</b></button>`).join('');
  return `<article class="card ${c.category}" data-id="${c.id}" style="--i:${index % 12}">
  <div class="meta">
    <a class="chip" href="/c/${c.category}">${cat.icon} ${esc(cat.name)}</a>
    ${c.is_sample ? '<span class="sample">Sample</span>' : ''}
    <span class="when">#${c.id} · ${ago(c.created_at)}</span>
  </div>
  ${full ? `<p class="body">${text}</p>` : `<a class="bodylink" href="/confession/${c.id}"><p class="body">${text}</p></a>`}
  <div class="reactions">${reactions}</div>
  <div class="actions">
    <a href="/confession/${c.id}#comments">💬 ${c.ccount} ${c.ccount === 1 ? 'comment' : 'comments'}</a>
    <button class="share" data-text="${esc(clip(c.body, 110))}">↗ Share</button>
    <button class="report" data-type="confession" data-id="${c.id}">⚑ Report</button>
  </div>
</article>`;
}

function categoryBar(active) {
  const link = (href, label, on) => `<a href="${href}" ${on ? 'aria-current="page"' : ''}>${label}</a>`;
  return `<nav class="cats" aria-label="Categories">${link('/', '✨ All', !active)}${Object.entries(CATEGORIES)
    .map(([k, v]) => link(`/c/${k}`, `${v.icon} ${esc(v.name)}`, active === k)).join('')}</nav>`;
}

function aside(trend, talks) {
  const list = (rows, stat, empty) => rows.length
    ? `<ol>${rows.map((r) => `<li><a href="/confession/${r.id}">${esc(clip(r.body, 80))}</a><small>${stat(r)}</small></li>`).join('')}</ol>`
    : `<p class="muted">${empty}</p>`;
  return `<aside>
  <section class="panel"><h2>🔥 Trending now</h2>${list(trend, (r) => `${r.rcount} reactions · ${r.ccount} comments`, 'Nothing yet. React to a confession to start the list.')}</section>
  <section class="panel"><h2>💬 Hot discussions</h2>${list(talks, (r) => `${r.recent} new ${r.recent === 1 ? 'comment' : 'comments'} in 3 days`, 'No conversations yet. Be the first to comment.')}</section>
</aside>`;
}

function feedPage({ base, path, category, sort, page, items, hasMore, trend, talks }) {
  const cat = category && CATEGORIES[category];
  const q = (s, p) => `${path}?sort=${s}${p > 1 ? `&page=${p}` : ''}`;
  const cards = items.length
    ? items.map((c, i) => card(c, { index: i })).join('')
    : `<div class="panel empty"><h2>It's quiet in here</h2><p>Be the first to say something.</p><a class="btn" href="/confess">Confess anonymously</a></div>`;
  const body = `
<section class="hero">
  <h1>${cat ? `${cat.icon} ${esc(cat.name)} confessions` : 'Say what you <em>can’t</em> say out loud.'}</h1>
  <p>${cat ? esc(cat.blurb) : 'Real life, no names. Read, react and confess without an account.'}</p>
</section>
${categoryBar(category)}
<div class="columns">
  <div>
    <div class="toolbar">
      <div class="tabs"><a href="${q('new', 1)}" ${sort === 'new' ? 'aria-current="true"' : ''}>Newest</a><a href="${q('popular', 1)}" ${sort === 'popular' ? 'aria-current="true"' : ''}>Most popular</a></div>
      <a id="fresh" class="fresh" href="/" hidden></a>
    </div>
    <div class="feed">${cards}</div>
    <div class="pager">${page > 1 ? `<a class="btn ghost" href="${q(sort, page - 1)}">← Back</a>` : ''}${hasMore ? `<a class="btn ghost" href="${q(sort, page + 1)}">More confessions →</a>` : ''}</div>
  </div>
  ${aside(trend, talks)}
</div>`;
  return layout({
    base, path: page > 1 || sort !== 'new' ? q(sort, page) : path, body,
    title: cat ? `${cat.name} confessions | Confession Hub` : 'Confession Hub — anonymous confessions and secrets',
    description: cat && `Anonymous ${cat.name.toLowerCase()} confessions. ${cat.blurb}`,
  });
}

function confessionPage({ base, c, comments }) {
  const cat = CATEGORIES[c.category];
  const body = `
<div class="narrow">
  <p><a href="/">← All confessions</a></p>
  <h1 class="sr">${esc(cat.name)} confession #${c.id}</h1>
  ${card(c, { full: true })}
  <section id="comments" class="panel">
    <h2>Comments (${comments.length})</h2>
    ${comments.map((m) => `<div class="comment"><p>${esc(m.body)}</p><small>Anonymous · ${ago(m.created_at)}</small> <button class="report" data-type="comment" data-id="${m.id}">⚑ Report</button></div>`).join('') || '<p class="muted">No comments yet. Say something kind.</p>'}
    <form id="commentForm" data-id="${c.id}">
      <label for="cbody">Add an anonymous comment</label>
      <textarea id="cbody" name="body" rows="3" minlength="${LIMITS.commentMin}" maxlength="${LIMITS.commentMax}" required></textarea>
      <input class="hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
      <div class="row"><small class="count">0/${LIMITS.commentMax}</small><button class="btn small">Send for review</button></div>
      <p class="result" role="status"></p>
    </form>
  </section>
</div>`;
  return layout({
    base, path: `/confession/${c.id}`, body,
    title: `${clip(c.body, 55)} | Confession Hub`, description: clip(c.body, 155),
    noindex: c.is_sample,
    jsonld: { '@context': 'https://schema.org', '@type': 'DiscussionForumPosting', headline: clip(c.body, 100), text: c.body,
      datePublished: new Date(c.created_at).toISOString(), author: { '@type': 'Person', name: 'Anonymous' },
      url: `${base}/confession/${c.id}`, commentCount: comments.length },
  });
}

function submitPage({ base }) {
  const body = `
<div class="narrow">
  <h1>Confess anonymously</h1>
  <p class="muted">No name, no email, no account. A moderator reads it before it goes public.</p>
  <form id="confessForm" class="panel">
    <fieldset><legend>Pick a category</legend><div class="pick">${Object.entries(CATEGORIES).map(([k, v]) =>
      `<label><input type="radio" name="category" value="${k}" required><span>${v.icon} ${esc(v.name)}</span></label>`).join('')}</div></fieldset>
    <label for="body">Your confession</label>
    <textarea id="body" name="body" rows="8" minlength="${LIMITS.confessionMin}" maxlength="${LIMITS.confessionMax}" placeholder="I've never told anyone this, but…" required></textarea>
    <div class="row"><small class="count">0/${LIMITS.confessionMax}</small><small class="muted">At least ${LIMITS.confessionMin} characters</small></div>
    <p class="tip">🔒 Protect yourself and others: leave out names, numbers, handles, addresses and anything else that points to a real person.</p>
    <input class="hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
    <button class="btn wide">Send my confession</button>
    <p class="result" role="status"></p>
  </form>
</div>`;
  return layout({ base, path: '/confess', body, title: 'Write an anonymous confession | Confession Hub' });
}

function trendingPage({ base, trend, talks }) {
  const body = `
<section class="hero"><h1>🔥 Trending</h1><p>What people can’t stop reacting to this week.</p></section>
<div class="columns">
  <div class="feed">${trend.map((c, i) => card(c, { index: i })).join('') || '<div class="panel empty"><p>Nothing is trending yet.</p><a class="btn" href="/">Browse the feed</a></div>'}</div>
  ${aside(trend.slice(0, 5), talks)}
</div>`;
  return layout({ base, path: '/trending', body, title: 'Trending confessions and discussions | Confession Hub' });
}

function guidelinesPage({ base }) {
  const body = `
<div class="narrow prose">
  <h1>Rules &amp; privacy</h1>
  <h2>Rules</h2>
  <ul><li>No names or details that identify anyone.</li><li>No threats, harassment, hate or calls for violence.</li><li>No sexual content involving anyone under 18.</li><li>No spam, adverts or links.</li></ul>
  <h2>Moderation</h2>
  <p>An automatic filter checks each post, then a person approves it. Posts reported by several readers are hidden until reviewed.</p>
  <h2>Privacy</h2>
  <p>We never ask who you are. Our database stores no name, email, IP address or device ID with your confession or comment. To count reactions and reports once, your browser keeps a random token; we save only a scrambled value that differs for every post.</p>
  <p>Limits: the hosting company that runs this site may keep its own connection logs, and what you write can identify you. Don’t include details only you would know.</p>
  <h2>Removing a post</h2>
  <p>Use ⚑ Report on the post and a moderator will review it.</p>
  <h2>If you’re struggling</h2>
  <p>This site is not a crisis service. If you or someone else is in immediate danger, call your local emergency number (112 in Nigeria). Free, confidential support lines by country are listed at <a href="https://findahelpline.com" rel="noopener noreferrer" target="_blank">findahelpline.com</a>.</p>
</div>`;
  return layout({ base, path: '/guidelines', body, title: 'Rules and privacy | Confession Hub' });
}

const notFound = ({ base }) => layout({ base, path: '/404', noindex: true, title: 'Not found | Confession Hub',
  body: '<div class="narrow panel empty"><h1>This secret is gone</h1><p>It may have been removed, or it never existed.</p><a class="btn" href="/">Back to the feed</a></div>' });

const adminPage = ({ base }) => layout({ base, path: '/admin', noindex: true, title: 'Moderation | Confession Hub', script: '/admin.js',
  body: `<div class="narrow"><h1>Moderation</h1>
<form id="login" class="panel"><label for="pw">Moderator password</label><input id="pw" type="password" autocomplete="current-password" required><button class="btn">Open queue</button><p class="result" role="status"></p></form>
<div id="queue"></div></div>` });

module.exports = { feedPage, confessionPage, submitPage, trendingPage, guidelinesPage, notFound, adminPage, esc };
