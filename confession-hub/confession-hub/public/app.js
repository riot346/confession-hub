'use strict';
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
};

let token = store.get('ch-token');
if (!token) {
  token = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
  store.set('ch-token', token);
}

function ownedConfessions() {
  try { const value = JSON.parse(store.get('ch-owned-confessions') || '{}'); return value && typeof value === 'object' ? value : {}; }
  catch { return {}; }
}
function saveOwnedConfessions(value) { store.set('ch-owned-confessions', JSON.stringify(value)); }

async function post(url, data) {
  try {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
    return { ok: r.ok, ...(await r.json()) };
  } catch {
    return { ok: false, error: 'No connection. Check your internet and try again.' };
  }
}

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'show';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.className = ''), 2600);
}

function sheet(title, items) {
  const d = $('#sheet');
  d.replaceChildren();
  const h = document.createElement('h2');
  h.textContent = title;
  d.append(h);
  for (const [label, run] of [...items, ['Cancel', () => {}]]) {
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = () => { d.close(); run(); };
    d.append(b);
  }
  d.showModal();
}

// Reactions (remembered on this device so your picks stay highlighted)
const mine = new Set(JSON.parse(store.get('ch-mine') || '[]'));
$$('.react').forEach((b) => {
  const key = `${b.closest('.card').dataset.id}:${b.dataset.kind}`;
  b.setAttribute('aria-pressed', mine.has(key));
  b.onclick = async () => {
    const id = b.closest('.card').dataset.id;
    b.disabled = true;
    const r = await post(`/api/confessions/${id}/react`, { kind: b.dataset.kind, token });
    b.disabled = false;
    if (!r.ok) return toast(r.error);
    r.active ? mine.add(key) : mine.delete(key);
    store.set('ch-mine', JSON.stringify([...mine].slice(-500)));
    b.setAttribute('aria-pressed', r.active);
    $('b', b).textContent = r.count || '';
    if (r.active) { b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop'); }
  };
});

// Only this browser, holding the private deletion token, gets a delete control.
function addOwnDeleteControls() {
  const owned = ownedConfessions();
  for (const card of $$('.card[data-id]')) {
    const id = card.dataset.id;
    if (!owned[id] || $('.delete-own', card)) continue;
    const b = document.createElement('button');
    b.className = 'delete-own';
    b.type = 'button';
    b.textContent = 'Delete my confession';
    b.onclick = async () => {
      if (!window.confirm('Delete this confession permanently? Its comments and reactions will also be deleted.')) return;
      b.disabled = true;
      const r = await post(`/api/confessions/${id}/delete`, { deleteToken: owned[id] });
      b.disabled = false;
      if (!r.ok) return toast(r.error || 'Could not delete this confession.');
      delete owned[id];
      saveOwnedConfessions(owned);
      $$(`.card[data-id=\"${id}\"]`).forEach((node) => node.remove());
      toast('Your confession has been deleted.');
    };
    $('.actions', card)?.append(b);
  }
}
addOwnDeleteControls();

// Sharing
function wrap(ctx, text, width) {
  const lines = [''];
  for (const word of text.split(/\s+/)) {
    const next = lines.at(-1) ? `${lines.at(-1)} ${word}` : word;
    if (ctx.measureText(next).width > width && lines.at(-1)) lines.push(word);
    else lines[lines.length - 1] = next;
  }
  return lines;
}

// TikTok has no web share link, so we make a 1080x1920 image to upload there.
async function storyImage(text) {
  await document.fonts.ready;
  const c = document.createElement('canvas');
  c.width = 1080; c.height = 1920;
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 1080, 1920);
  g.addColorStop(0, '#2a0f52'); g.addColorStop(0.5, '#0c0b10'); g.addColorStop(1, '#4a0b34');
  x.fillStyle = g; x.fillRect(0, 0, 1080, 1920);
  x.textAlign = 'center';
  x.fillStyle = '#ff4fbf'; x.font = '700 58px Inter, sans-serif';
  x.fillText('CONFESSION HUB', 540, 260);
  x.fillStyle = '#f6f2ff'; x.font = '54px Lora, serif';
  const lines = wrap(x, text, 880).slice(0, 14);
  lines.forEach((l, i) => x.fillText(l, 540, 960 - (lines.length * 40) + i * 80));
  x.fillStyle = '#b9b2c9'; x.font = '40px Inter, sans-serif';
  x.fillText(`Read more at ${location.host}`, 540, 1720);
  const blob = await new Promise((res) => c.toBlob(res, 'image/png'));
  const file = new File([blob], 'confession.png', { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = 'confession.png'; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  toast('Image saved. Upload it in TikTok.');
}

$$('.share').forEach((b) => {
  b.onclick = () => {
    const card = b.closest('.card');
    const url = `${location.origin}/confession/${card.dataset.id}`;
    const msg = `“${b.dataset.text}” — anonymous confession`;
    const open = (u) => window.open(u, '_blank', 'noopener');
    const e = encodeURIComponent;
    const items = [
      ['WhatsApp', () => open(`https://wa.me/?text=${e(`${msg}\n${url}`)}`)],
      ['TikTok (make an image)', () => storyImage($('.body', card).textContent)],
      ['X', () => open(`https://twitter.com/intent/tweet?text=${e(msg)}&url=${e(url)}`)],
      ['Telegram', () => open(`https://t.me/share/url?url=${e(url)}&text=${e(msg)}`)],
      ['Facebook', () => open(`https://www.facebook.com/sharer/sharer.php?u=${e(url)}`)],
      ['Copy link', async () => { try { await navigator.clipboard.writeText(url); toast('Link copied'); } catch { toast(url); } }],
    ];
    if (navigator.share) items.push(['More apps…', () => navigator.share({ text: msg, url }).catch(() => {})]);
    sheet('Share this confession', items);
  };
});

// Forms
function wireForm(form, url, success) {
  if (!form) return;
  const area = $('textarea', form);
  const count = $('.count', form);
  const out = $('.result', form);
  const update = () => (count.textContent = `${area.value.length}/${area.maxLength}`);
  area.addEventListener('input', update);
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    const btn = $('button', form);
    btn.disabled = true;
    const r = await post(url(form), Object.fromEntries(new FormData(form)));
    btn.disabled = false;
    out.className = `result ${r.ok ? 'good' : 'bad'}`;
    out.textContent = r.ok ? success : r.error;
    if (r.crisis) {
      const help = document.createElement('div');
      help.className = 'help';
      help.innerHTML = '<strong>You don’t have to carry this alone.</strong> This site can’t reply to you. If you might be in danger, call your local emergency number (112 in Nigeria) or tell someone near you now. Free, confidential support: <a href="https://findahelpline.com" target="_blank" rel="noopener noreferrer">findahelpline.com</a>';
      out.append(help);
    }
    if (r.ok) {
      if (form.id === 'confessForm' && r.id && r.deleteToken) {
        const owned = ownedConfessions();
        owned[String(r.id)] = r.deleteToken;
        saveOwnedConfessions(owned);
        const link = document.createElement('a');
        link.href = `/confession/${r.id}`;
        link.textContent = ' View your confession';
        out.append(link);
        const note = document.createElement('small');
        note.textContent = ' Keep this browser data to retain the ability to delete it later.';
        out.append(note);
      }
      form.reset(); update();
    }
  };
}
wireForm($('#confessForm'), () => '/api/confessions', 'Published! Your confession is now live.');
wireForm($('#commentForm'), (f) => `/api/confessions/${f.dataset.id}/comments`, 'Published! Your comment is now live.');

// "New since your last visit"
const fresh = $('#fresh');
if (fresh) {
  const seen = Number(store.get('ch-seen') || 0);
  const check = async () => {
    try {
      const { latest, fresh: n } = await (await fetch(`/api/latest?since=${seen}`)).json();
      if (seen && n > 0) { fresh.textContent = `✨ ${n} new since your last visit`; fresh.hidden = false; }
      store.set('ch-seen', latest);
    } catch { /* offline */ }
  };
  check();
}
