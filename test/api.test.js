const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { openDb } = require('../src/db');
const { createApp } = require('../src/app');
const { sanitizeHtml } = require('../src/sanitize');

let server, base;
before(async () => {
  server = http.createServer(createApp(openDb(':memory:')));
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

async function call(user, method, url, body, headers = {}) {
  const h = { ...headers }; if (user) h['X-User'] = user;
  let payload = body;
  if (body !== undefined && !Buffer.isBuffer(body)) { h['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  const res = await fetch(base + url, { method, headers: h, body: payload });
  const text = await res.text();
  let data = text; try { data = JSON.parse(text); } catch {}
  return { status: res.status, data };
}

test('create, rename, edit, reopen keeps formatting', async () => {
  const c = await call('alice', 'POST', '/api/documents', { title: 'Plan' });
  assert.equal(c.status, 201);
  const html = '<h1>Title</h1><p><strong>bold</strong> <em>it</em> <u>under</u></p><ul><li>a</li></ul><ol><li>b</li></ol>';
  const u = await call('alice', 'PATCH', `/api/documents/${c.data.id}`, { title: 'Plan v2', content: html });
  assert.equal(u.status, 200);
  const r = await call('alice', 'GET', `/api/documents/${c.data.id}`);
  assert.equal(r.data.title, 'Plan v2');
  assert.equal(r.data.content, html);
});

test('sharing: owner grants access, roles are enforced, lists are split', async () => {
  const { data: doc } = await call('alice', 'POST', '/api/documents', { title: 'Secret' });
  // bob cannot see it before sharing (404 hides existence)
  assert.equal((await call('bob', 'GET', `/api/documents/${doc.id}`)).status, 404);
  // non-owner cannot share
  assert.equal((await call('bob', 'POST', `/api/documents/${doc.id}/shares`, { username: 'carol' })).status, 404);

  assert.equal((await call('alice', 'POST', `/api/documents/${doc.id}/shares`, { username: 'bob', role: 'viewer' })).status, 201);
  const bobView = await call('bob', 'GET', `/api/documents/${doc.id}`);
  assert.equal(bobView.data.role, 'viewer');
  assert.equal((await call('bob', 'PATCH', `/api/documents/${doc.id}`, { content: '<p>x</p>' })).status, 403);

  await call('alice', 'POST', `/api/documents/${doc.id}/shares`, { username: 'bob', role: 'editor' });
  assert.equal((await call('bob', 'PATCH', `/api/documents/${doc.id}`, { content: '<p>edited by bob</p>' })).status, 200);
  assert.equal((await call('bob', 'DELETE', `/api/documents/${doc.id}`)).status, 403);

  const bobList = await call('bob', 'GET', '/api/documents');
  assert.ok(bobList.data.shared.some((d) => d.id === doc.id && d.owner_username === 'alice'));
  assert.ok(!bobList.data.owned.some((d) => d.id === doc.id));
  const aliceList = await call('alice', 'GET', '/api/documents');
  assert.equal(aliceList.data.owned.find((d) => d.id === doc.id).share_count, 1);

  const bobId = (await call(null, 'GET', '/api/users')).data.find((u) => u.username === 'bob').id;
  await call('alice', 'DELETE', `/api/documents/${doc.id}/shares/${bobId}`);
  assert.equal((await call('bob', 'GET', `/api/documents/${doc.id}`)).status, 404);
});

test('validation and auth errors', async () => {
  assert.equal((await call(null, 'GET', '/api/documents')).status, 401);
  assert.equal((await call('mallory', 'GET', '/api/documents')).status, 401);
  assert.equal((await call('alice', 'POST', '/api/documents', { title: '   ' })).status, 400);
  assert.equal((await call('alice', 'POST', '/api/documents', { title: 'x'.repeat(201) })).status, 400);
  const { data: d } = await call('alice', 'POST', '/api/documents', {});
  assert.equal((await call('alice', 'POST', `/api/documents/${d.id}/shares`, { username: 'alice' })).status, 400);
  assert.equal((await call('alice', 'POST', `/api/documents/${d.id}/shares`, { username: 'bob', role: 'admin' })).status, 400);
  assert.equal((await call('alice', 'POST', `/api/documents/${d.id}/shares`, { username: 'nobody' })).status, 404);
});

test('content is sanitized against XSS', async () => {
  assert.equal(sanitizeHtml('<p onclick="x()">hi<script>alert(1)</script><img src=x onerror=alert(1)></p>'), '<p>hi</p>');
  const { data } = await call('alice', 'POST', '/api/documents', { title: 'x', content: '<a href="javascript:alert(1)">l</a><b style="x">b</b>' });
  assert.equal(data.content, 'l<b>b</b>');
});

test('upload: .md, .txt and .docx become editable documents; others rejected', async () => {
  const md = await call('alice', 'POST', '/api/import', fs.readFileSync(path.join(__dirname, 'fixtures/sample.md')), { 'X-Filename': 'sample.md' });
  assert.equal(md.status, 201);
  assert.equal(md.data.title, 'sample');
  assert.match(md.data.content, /<h1>Meeting notes<\/h1>/);
  assert.match(md.data.content, /<strong>launch<\/strong>/);
  assert.match(md.data.content, /<ul><li>Alpha<\/li><li>Beta<\/li><\/ul><ol><li>One<\/li>/);

  const docx = await call('alice', 'POST', '/api/import', fs.readFileSync(path.join(__dirname, 'fixtures/sample.docx')), { 'X-Filename': 'Q%20plan.docx' });
  assert.equal(docx.status, 201);
  assert.equal(docx.data.title, 'Q plan');
  assert.equal(docx.data.content, '<h1>Quarterly Plan</h1><p>Ship the <strong>editor</strong> &amp; sharing.</p><ul><li>First item</li><li><em>Second item</em></li></ul>');

  const txt = await call('alice', 'POST', '/api/import', Buffer.from('a <b>\nline2\n\npara2'), { 'X-Filename': 'n.txt' });
  assert.equal(txt.data.content, '<p>a &lt;b&gt;<br>line2</p><p>para2</p>');

  assert.equal((await call('alice', 'POST', '/api/import', Buffer.from('x'), { 'X-Filename': 'a.pdf' })).status, 415);
  assert.equal((await call('alice', 'POST', '/api/import', Buffer.from('notzip'), { 'X-Filename': 'bad.docx' })).status, 422);
});

test('version history restore and markdown export', async () => {
  const { data: d } = await call('alice', 'POST', '/api/documents', { title: 'V', content: '<p>first</p>' });
  await call('alice', 'PATCH', `/api/documents/${d.id}`, { content: '<p>second</p>' });
  const vs = (await call('alice', 'GET', `/api/documents/${d.id}/versions`)).data;
  assert.equal(vs.length, 1);
  const r = await call('alice', 'POST', `/api/documents/${d.id}/versions/${vs[0].id}/restore`);
  assert.equal(r.data.content, '<p>first</p>');
  await call('alice', 'PATCH', `/api/documents/${d.id}`, { content: '<h2>Head</h2><p><strong>b</strong></p><ul><li>x</li></ul>' });
  const md = await call('alice', 'GET', `/api/documents/${d.id}/export.md`);
  assert.equal(md.data, '# V\n\n## Head\n\n**b**\n\n- x\n');
});
