// Docsy frontend — vanilla JS, no build step.
const $ = (id) => document.getElementById(id);
const state = { user: null, doc: null, saveTimer: null, dirty: false, saving: null };

async function api(path, opts = {}) {
  const headers = { ...(opts.headers || {}) };
  if (state.user) headers['X-User'] = state.user.username;
  if (opts.json !== undefined) { headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(opts.json); }
  const res = await fetch(path, { ...opts, headers });
  if (res.status === 204) return null;
  const data = res.headers.get('content-type')?.includes('json') ? await res.json() : await res.text();
  if (!res.ok) throw new Error(data?.error || `Request failed (${res.status})`);
  return data;
}
function toast(msg, err = false) {
  const t = $('toast'); t.textContent = msg; t.className = 'toast' + (err ? ' err' : '');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.add('hidden'), 3000);
}
const fmtDate = (s) => new Date(s.replace(' ', 'T') + 'Z').toLocaleString();
const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- auth (mocked: pick a seeded user) ----------
async function showLogin() {
  $('app').classList.add('hidden'); $('login').classList.remove('hidden');
  const users = await api('/api/users');
  $('user-buttons').innerHTML = users.map((u) => `<button data-u="${u.username}"><b>${escapeHtml(u.name)}</b> <span class="muted">@${u.username}</span></button>`).join('');
}
$('user-buttons').addEventListener('click', async (e) => {
  const b = e.target.closest('button'); if (!b) return;
  try { login(await api('/api/login', { method: 'POST', json: { username: b.dataset.u } })); } catch (err) { toast(err.message, true); }
});
function login(user) {
  state.user = user; localStorage.setItem('docsy-user', JSON.stringify(user));
  $('me-name').textContent = `Signed in as ${user.name}`;
  $('login').classList.add('hidden'); $('app').classList.remove('hidden');
  refreshList().then(() => { const id = location.hash.match(/^#doc-(\d+)$/)?.[1]; if (id) openDoc(id); });
}
$('logout').onclick = async () => { await flushSave(); state.user = null; state.doc = null; localStorage.removeItem('docsy-user'); location.hash = ''; closeEditor(); showLogin(); };

// ---------- document list ----------
async function refreshList() {
  const { owned, shared } = await api('/api/documents');
  const item = (d, shared) => `<li data-id="${d.id}" class="${state.doc?.id === d.id ? 'active' : ''}">
    <span class="t">${escapeHtml(d.title)}</span>
    <span class="m">${shared ? `from @${d.owner_username} · ${d.role}` : d.share_count ? `shared with ${d.share_count}` : 'private'} · ${fmtDate(d.updated_at)}</span></li>`;
  $('owned-list').innerHTML = owned.map((d) => item(d, false)).join('') || '<li class="none">No documents yet</li>';
  $('shared-list').innerHTML = shared.map((d) => item(d, true)).join('') || '<li class="none">Nothing shared with you</li>';
}
for (const id of ['owned-list', 'shared-list']) $(id).addEventListener('click', (e) => { const li = e.target.closest('li[data-id]'); if (li) openDoc(li.dataset.id); });

$('new-doc').onclick = async () => {
  try { const d = await api('/api/documents', { method: 'POST', json: { title: 'Untitled document' } }); await refreshList(); await openDoc(d.id); $('title').select(); }
  catch (err) { toast(err.message, true); }
};
$('file-input').onchange = async (e) => {
  const file = e.target.files[0]; e.target.value = '';
  if (!file) return;
  if (!/\.(txt|md|markdown|docx)$/i.test(file.name)) return toast('Unsupported file type. Use .txt, .md or .docx', true);
  if (file.size > 5 * 1024 * 1024) return toast('File is larger than 5 MB', true);
  try {
    const d = await api('/api/import', { method: 'POST', body: file, headers: { 'X-Filename': encodeURIComponent(file.name) } });
    toast(`Imported “${d.title}”`); await refreshList(); await openDoc(d.id);
  } catch (err) { toast(err.message, true); }
};

// ---------- editor ----------
function closeEditor() { $('editor-wrap').classList.add('hidden'); $('empty').classList.remove('hidden'); }
async function openDoc(id) {
  await flushSave();
  let d;
  try { d = await api(`/api/documents/${id}`); } catch (err) { toast(err.message, true); location.hash = ''; return closeEditor(); }
  state.doc = d; location.hash = `doc-${d.id}`;
  const canEdit = d.role !== 'viewer', isOwner = d.role === 'owner';
  $('empty').classList.add('hidden'); $('editor-wrap').classList.remove('hidden');
  $('title').value = d.title; $('title').disabled = !canEdit;
  $('editor').innerHTML = d.content; $('editor').contentEditable = canEdit;
  $('toolbar').classList.toggle('hidden', !canEdit); $('readonly-note').classList.toggle('hidden', canEdit);
  $('role-badge').textContent = isOwner ? 'Owner' : d.role === 'editor' ? `Editor · shared by @${d.owner.username}` : `Viewer · shared by @${d.owner.username}`;
  $('role-badge').className = 'badge ' + d.role;
  $('delete-btn').classList.toggle('hidden', !isOwner);
  $('share-btn').textContent = isOwner ? 'Share' : 'People';
  $('export-btn').onclick = (e) => { e.preventDefault(); exportMd(); };
  $('save-status').textContent = `Saved ${fmtDate(d.updated_at)}`;
  document.querySelectorAll('.doc-list li').forEach((li) => li.classList.toggle('active', li.dataset.id == d.id));
}
function markDirty() { state.dirty = true; $('save-status').textContent = 'Unsaved changes…'; clearTimeout(state.saveTimer); state.saveTimer = setTimeout(save, 800); }
async function save() {
  if (!state.doc || !state.dirty) return;
  clearTimeout(state.saveTimer); state.dirty = false;
  const title = $('title').value.trim();
  if (!title) { $('save-status').textContent = 'Title cannot be empty'; return; }
  $('save-status').textContent = 'Saving…';
  const id = state.doc.id;
  state.saving = api(`/api/documents/${id}`, { method: 'PATCH', json: { title, content: $('editor').innerHTML } })
    .then((d) => { if (state.doc?.id === id) { state.doc = d; $('save-status').textContent = state.dirty ? 'Unsaved changes…' : 'All changes saved'; } refreshList(); })
    .catch((err) => { state.dirty = true; $('save-status').textContent = 'Save failed — retrying'; toast(err.message, true); state.saveTimer = setTimeout(save, 3000); });
  await state.saving;
}
async function flushSave() { if (state.dirty) await save(); else if (state.saving) await state.saving; }
$('editor').addEventListener('input', markDirty);
$('title').addEventListener('input', markDirty);
$('title').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('editor').focus(); } });
window.addEventListener('beforeunload', (e) => { if (state.dirty) { save(); e.preventDefault(); } });
document.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); save(); } });

// Paste as plain text keeps foreign styles out (server sanitizes too).
$('editor').addEventListener('paste', (e) => { e.preventDefault(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain')); });

// Toolbar: execCommand is deprecated but universally supported and fits a 4–6h scope.
$('toolbar').addEventListener('mousedown', (e) => { if (e.target.closest('button')) e.preventDefault(); });
$('toolbar').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-cmd]'); if (!b) return;
  document.execCommand(b.dataset.cmd); $('editor').focus(); updateToolbar(); markDirty();
});
$('block').onchange = (e) => { $('editor').focus(); document.execCommand('formatBlock', false, e.target.value); markDirty(); updateToolbar(); };
function updateToolbar() {
  if (!$('editor').contains(document.getSelection()?.anchorNode)) return;
  document.querySelectorAll('#toolbar button[data-cmd]').forEach((b) => {
    if (!['undo', 'redo'].includes(b.dataset.cmd)) b.classList.toggle('on', document.queryCommandState(b.dataset.cmd));
  });
  const block = document.queryCommandValue('formatBlock').toLowerCase();
  $('block').value = ['h1', 'h2', 'h3'].includes(block) ? block : 'p';
}
document.addEventListener('selectionchange', updateToolbar);

$('delete-btn').onclick = async () => {
  if (!confirm(`Delete “${state.doc.title}”? This cannot be undone.`)) return;
  try { state.dirty = false; await api(`/api/documents/${state.doc.id}`, { method: 'DELETE' }); state.doc = null; location.hash = ''; closeEditor(); refreshList(); toast('Document deleted'); }
  catch (err) { toast(err.message, true); }
};
async function exportMd() {
  try {
    await flushSave();
    const md = await api(`/api/documents/${state.doc.id}/export.md`);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([md], { type: 'text/markdown' }));
    a.download = `${state.doc.title.replace(/[^\w\- ]+/g, '').trim() || 'document'}.md`; a.click();
  } catch (err) { toast(err.message, true); }
}

// ---------- sharing ----------
async function renderShares(shares) {
  const isOwner = state.doc.role === 'owner';
  $('share-owner').textContent = `${state.doc.owner.name} (@${state.doc.owner.username})`;
  $('share-list').innerHTML = shares.map((s) => `<li><span><b>${escapeHtml(s.name)}</b> <span class="muted">@${s.username}</span></span>
    <span>${s.role === 'editor' ? 'Can edit' : 'Can view'} ${isOwner ? `<button type="button" class="link" data-rm="${s.user_id}">Remove</button>` : ''}</span></li>`).join('')
    || '<li class="muted">Not shared with anyone yet.</li>';
  $('share-form').classList.toggle('hidden', !isOwner);
  if (isOwner) {
    const users = await api('/api/users');
    $('share-user').innerHTML = users.filter((u) => u.username !== state.user.username)
      .map((u) => `<option value="${u.username}">${escapeHtml(u.name)} (@${u.username})</option>`).join('');
  }
}
$('share-btn').onclick = async () => {
  $('share-error').textContent = '';
  try { await renderShares(await api(`/api/documents/${state.doc.id}/shares`)); $('share-dialog').showModal(); } catch (err) { toast(err.message, true); }
};
$('share-add').onclick = async () => {
  $('share-error').textContent = '';
  try {
    await renderShares(await api(`/api/documents/${state.doc.id}/shares`, { method: 'POST', json: { username: $('share-user').value, role: $('share-role').value } }));
    toast('Access updated'); refreshList();
  } catch (err) { $('share-error').textContent = err.message; }
};
$('share-list').addEventListener('click', async (e) => {
  const id = e.target.dataset.rm; if (!id) return;
  try { await renderShares(await api(`/api/documents/${state.doc.id}/shares/${id}`, { method: 'DELETE' })); refreshList(); } catch (err) { $('share-error').textContent = err.message; }
});

// ---------- version history ----------
$('history-btn').onclick = async () => {
  try {
    await flushSave();
    const vs = await api(`/api/documents/${state.doc.id}/versions`);
    const canRestore = state.doc.role !== 'viewer';
    $('history-list').innerHTML = vs.map((v) => `<li><span>${fmtDate(v.created_at)} <span class="muted">by @${v.saved_by}</span></span>
      ${canRestore ? `<button type="button" class="link" data-v="${v.id}">Restore</button>` : ''}</li>`).join('') || '<li class="muted">No earlier versions yet — keep editing.</li>';
    $('history-dialog').showModal();
  } catch (err) { toast(err.message, true); }
};
$('history-list').addEventListener('click', async (e) => {
  const v = e.target.dataset.v; if (!v) return;
  try { await api(`/api/documents/${state.doc.id}/versions/${v}/restore`, { method: 'POST' }); $('history-dialog').close(); await openDoc(state.doc.id); refreshList(); toast('Version restored'); }
  catch (err) { toast(err.message, true); }
});

// ---------- boot ----------
try { const u = JSON.parse(localStorage.getItem('docsy-user')); u ? login(u) : showLogin(); } catch { showLogin(); }
