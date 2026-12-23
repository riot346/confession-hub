'use strict';
const form = document.querySelector('#login');
const queue = document.querySelector('#queue');
const out = form.querySelector('.result');
let password = '';

const el = (tag, text, cls) => { const e = document.createElement(tag); if (text) e.textContent = text; if (cls) e.className = cls; return e; };

async function api(url, body) {
  const r = await fetch(url, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${password}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error);
  return data;
}

async function load() {
  const { queue: items } = await api('/api/admin/queue');
  form.hidden = true;
  const refresh = el('button', `Refresh (${items.length} waiting)`, 'btn ghost');
  refresh.onclick = load;
  queue.replaceChildren(refresh);
  if (!items.length) queue.append(el('p', 'All clear. Nothing to review.', 'muted'));
  for (const item of items) {
    const box = el('article', '', 'card');
    box.append(el('div', `${item.type} #${item.id} · ${item.status}`, 'meta'), el('p', item.body, 'body'));
    if (item.flags) box.append(el('p', `⚠ Flags: ${item.flags}`, 'tip'));
    if (item.reports) box.append(el('p', `⚑ Reports: ${item.reports}`, 'tip'));
    const row = el('div', '', 'row');
    for (const [label, action] of [['Approve / keep', 'approve'], ['Delete', 'delete']]) {
      const b = el('button', label, action === 'approve' ? 'btn small' : 'btn small ghost');
      b.onclick = async () => {
        if (action === 'delete' && !confirm('Delete permanently?')) return;
        b.disabled = true;
        await api(`/api/admin/${item.type}/${item.id}`, { action });
        box.remove();
      };
      row.append(b);
    }
    box.append(row);
    queue.append(box);
  }
}

form.onsubmit = async (e) => {
  e.preventDefault();
  password = document.querySelector('#pw').value;
  try { await load(); } catch (err) { out.textContent = err.message; out.className = 'result bad'; }
};
