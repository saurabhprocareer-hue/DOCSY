const fs = require('node:fs');
const path = require('node:path');
const { sanitizeHtml } = require('./sanitize');
const { markdownToHtml, textToHtml, htmlToMarkdown } = require('./convert');
const { docxToHtml } = require('./docx');

const PUBLIC = path.join(__dirname, '..', 'public');
const MAX_JSON = 2 * 1024 * 1024;   // 2 MB document body
const MAX_UPLOAD = 5 * 1024 * 1024; // 5 MB file upload
const MAX_TITLE = 200;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };

const R = Symbol('reply');
const reply = (status, body, type) => ({ [R]: true, status, body, type });
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', (c) => { size += c.length; if (size > limit) { reject(new HttpError(413, `Payload too large (max ${Math.round(limit / 1048576)} MB)`)); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
async function readJson(req) {
  const buf = await readBody(req, MAX_JSON);
  if (!buf.length) return {};
  try { return JSON.parse(buf.toString('utf8')); } catch { throw new HttpError(400, 'Invalid JSON body'); }
}
function send(res, status, body, type = 'application/json') {
  const payload = type === 'application/json' ? JSON.stringify(body) : body;
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(payload);
}
function cleanTitle(t, fallback) {
  if (t === undefined) return fallback;
  if (typeof t !== 'string') throw new HttpError(400, 'title must be a string');
  const s = t.trim();
  if (!s) throw new HttpError(400, 'title cannot be empty');
  if (s.length > MAX_TITLE) throw new HttpError(400, `title must be at most ${MAX_TITLE} characters`);
  return s;
}

function createApp(db) {
  const q = {
    userByName: db.prepare('SELECT id, username, name FROM users WHERE username = ?'),
    users: db.prepare('SELECT id, username, name FROM users ORDER BY id'),
    doc: db.prepare('SELECT d.*, u.username AS owner_username, u.name AS owner_name FROM documents d JOIN users u ON u.id = d.owner_id WHERE d.id = ?'),
    share: db.prepare('SELECT role FROM shares WHERE document_id = ? AND user_id = ?'),
    owned: db.prepare(`SELECT d.id, d.title, d.updated_at, u.username AS owner_username, 'owner' AS role,
        (SELECT COUNT(*) FROM shares s WHERE s.document_id = d.id) AS share_count
      FROM documents d JOIN users u ON u.id = d.owner_id WHERE d.owner_id = ? ORDER BY d.updated_at DESC, d.id DESC`),
    shared: db.prepare(`SELECT d.id, d.title, d.updated_at, u.username AS owner_username, s.role
      FROM shares s JOIN documents d ON d.id = s.document_id JOIN users u ON u.id = d.owner_id
      WHERE s.user_id = ? ORDER BY d.updated_at DESC, d.id DESC`),
    insert: db.prepare('INSERT INTO documents (owner_id, title, content) VALUES (?, ?, ?)'),
    update: db.prepare("UPDATE documents SET title = ?, content = ?, updated_at = datetime('now') WHERE id = ?"),
    del: db.prepare('DELETE FROM documents WHERE id = ?'),
    sharesFor: db.prepare('SELECT u.id AS user_id, u.username, u.name, s.role FROM shares s JOIN users u ON u.id = s.user_id WHERE s.document_id = ? ORDER BY u.username'),
    upsertShare: db.prepare('INSERT INTO shares (document_id, user_id, role) VALUES (?, ?, ?) ON CONFLICT(document_id, user_id) DO UPDATE SET role = excluded.role'),
    delShare: db.prepare('DELETE FROM shares WHERE document_id = ? AND user_id = ?'),
    addVersion: db.prepare('INSERT INTO versions (document_id, title, content, saved_by) VALUES (?, ?, ?, ?)'),
    lastVersion: db.prepare('SELECT created_at FROM versions WHERE document_id = ? ORDER BY id DESC LIMIT 1'),
    versions: db.prepare('SELECT v.id, v.title, v.created_at, u.username AS saved_by FROM versions v JOIN users u ON u.id = v.saved_by WHERE v.document_id = ? ORDER BY v.id DESC LIMIT 50'),
    version: db.prepare('SELECT * FROM versions WHERE id = ? AND document_id = ?'),
  };

  // Mocked auth: the client sends the selected seeded username in X-User.
  function currentUser(req) {
    const name = req.headers['x-user'];
    if (!name) throw new HttpError(401, 'Not signed in');
    const u = q.userByName.get(String(name).toLowerCase());
    if (!u) throw new HttpError(401, 'Unknown user');
    return u;
  }
  // Returns the doc plus the caller's role; 404 (not 403) for docs you cannot see, to avoid leaking existence.
  function loadDoc(id, user, need = 'viewer') {
    const doc = q.doc.get(Number(id));
    if (!doc) throw new HttpError(404, 'Document not found');
    const role = doc.owner_id === user.id ? 'owner' : q.share.get(doc.id, user.id)?.role;
    if (!role) throw new HttpError(404, 'Document not found');
    const rank = { viewer: 1, editor: 2, owner: 3 };
    if (rank[role] < rank[need]) throw new HttpError(403, `This action requires ${need} access`);
    return { doc, role };
  }
  const view = (doc, role) => ({
    id: doc.id, title: doc.title, content: doc.content, role,
    owner: { username: doc.owner_username, name: doc.owner_name },
    created_at: doc.created_at, updated_at: doc.updated_at,
  });
  function snapshot(doc, userId) {
    // Version history: snapshot at most once per 2 minutes of editing to avoid one version per autosave.
    const last = q.lastVersion.get(doc.id);
    if (!last || Date.now() - Date.parse(last.created_at + 'Z') > 120000) q.addVersion.run(doc.id, doc.title, doc.content, userId);
  }

  const routes = [
    ['POST', /^\/api\/login$/, async (req) => {
      const { username } = await readJson(req);
      const u = typeof username === 'string' && q.userByName.get(username.trim().toLowerCase());
      if (!u) throw new HttpError(401, 'Unknown user. Try alice, bob or carol.');
      return u;
    }, { auth: false }],
    ['GET', /^\/api\/users$/, () => q.users.all(), { auth: false }],
    ['GET', /^\/api\/documents$/, (req, user) => ({ owned: q.owned.all(user.id), shared: q.shared.all(user.id) })],
    ['POST', /^\/api\/documents$/, async (req, user) => {
      const body = await readJson(req);
      const title = cleanTitle(body.title, 'Untitled document');
      if (body.content !== undefined && typeof body.content !== 'string') throw new HttpError(400, 'content must be a string');
      const { lastInsertRowid } = q.insert.run(user.id, title, sanitizeHtml(body.content ?? '<p></p>'));
      return reply(201, view(q.doc.get(Number(lastInsertRowid)), 'owner'));
    }],
    ['GET', /^\/api\/documents\/(\d+)$/, (req, user, id) => { const { doc, role } = loadDoc(id, user); return view(doc, role); }],
    ['PATCH', /^\/api\/documents\/(\d+)$/, async (req, user, id) => {
      const { doc, role } = loadDoc(id, user, 'editor');
      const body = await readJson(req);
      if (body.content !== undefined && typeof body.content !== 'string') throw new HttpError(400, 'content must be a string');
      snapshot(doc, user.id);
      q.update.run(cleanTitle(body.title, doc.title), body.content === undefined ? doc.content : sanitizeHtml(body.content), doc.id);
      return view(q.doc.get(doc.id), role);
    }],
    ['DELETE', /^\/api\/documents\/(\d+)$/, (req, user, id) => { const { doc } = loadDoc(id, user, 'owner'); q.del.run(doc.id); return reply(204, null); }],
    ['GET', /^\/api\/documents\/(\d+)\/shares$/, (req, user, id) => { const { doc } = loadDoc(id, user); return q.sharesFor.all(doc.id); }],
    ['POST', /^\/api\/documents\/(\d+)\/shares$/, async (req, user, id) => {
      const { doc } = loadDoc(id, user, 'owner');
      const { username, role = 'editor' } = await readJson(req);
      if (!['viewer', 'editor'].includes(role)) throw new HttpError(400, 'role must be viewer or editor');
      const target = typeof username === 'string' && q.userByName.get(username.trim().toLowerCase());
      if (!target) throw new HttpError(404, 'No user with that username');
      if (target.id === user.id) throw new HttpError(400, 'You already own this document');
      q.upsertShare.run(doc.id, target.id, role);
      return reply(201, q.sharesFor.all(doc.id));
    }],
    ['DELETE', /^\/api\/documents\/(\d+)\/shares\/(\d+)$/, (req, user, id, uid) => {
      const { doc } = loadDoc(id, user, 'owner'); q.delShare.run(doc.id, Number(uid)); return q.sharesFor.all(doc.id);
    }],
    ['GET', /^\/api\/documents\/(\d+)\/versions$/, (req, user, id) => { const { doc } = loadDoc(id, user); return q.versions.all(doc.id); }],
    ['POST', /^\/api\/documents\/(\d+)\/versions\/(\d+)\/restore$/, (req, user, id, vid) => {
      const { doc, role } = loadDoc(id, user, 'editor');
      const v = q.version.get(Number(vid), doc.id);
      if (!v) throw new HttpError(404, 'Version not found');
      q.addVersion.run(doc.id, doc.title, doc.content, user.id); // keep current state restorable
      q.update.run(v.title, v.content, doc.id);
      return view(q.doc.get(doc.id), role);
    }],
    ['GET', /^\/api\/documents\/(\d+)\/export\.md$/, (req, user, id) => {
      const { doc } = loadDoc(id, user);
      return reply(200, `# ${doc.title}\n\n${htmlToMarkdown(doc.content)}`, 'text/markdown; charset=utf-8');
    }],
    // Upload: raw file body, filename in X-Filename. Creates a new owned document from the file.
    ['POST', /^\/api\/import$/, async (req, user) => {
      const filename = decodeURIComponent(String(req.headers['x-filename'] || ''));
      const ext = path.extname(filename).toLowerCase();
      if (!['.txt', '.md', '.markdown', '.docx'].includes(ext)) throw new HttpError(415, 'Unsupported file type. Upload .txt, .md or .docx');
      const buf = await readBody(req, MAX_UPLOAD);
      if (!buf.length) throw new HttpError(400, 'File is empty');
      let html;
      try {
        html = ext === '.docx' ? docxToHtml(buf) : ext === '.txt' ? textToHtml(buf.toString('utf8')) : markdownToHtml(buf.toString('utf8'));
      } catch (e) { throw new HttpError(422, `Could not read file: ${e.message}`); }
      const title = cleanTitle(path.basename(filename, ext).slice(0, MAX_TITLE) || 'Imported document');
      const { lastInsertRowid } = q.insert.run(user.id, title, sanitizeHtml(html));
      return reply(201, view(q.doc.get(Number(lastInsertRowid)), 'owner'));
    }],
  ];

  return async function handler(req, res) {
    const url = new URL(req.url, 'http://x');
    try {
      if (url.pathname.startsWith('/api/')) {
        for (const [method, re, fn, opts = {}] of routes) {
          const m = url.pathname.match(re);
          if (!m || method !== req.method) continue;
          const user = opts.auth === false ? null : currentUser(req);
          let out = await fn(req, user, ...m.slice(1));
          if (!out || !out[R]) out = reply(200, out);
          const { status, body, type } = out;
          if (status === 204) { res.writeHead(204); return res.end(); }
          return send(res, status, body, type);
        }
        throw new HttpError(404, 'Not found');
      }
      if (url.pathname === '/healthz') return send(res, 200, { ok: true });
      const file = path.normalize(path.join(PUBLIC, url.pathname === '/' ? 'index.html' : url.pathname));
      if (!file.startsWith(PUBLIC) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        return send(res, 200, fs.readFileSync(path.join(PUBLIC, 'index.html')), MIME['.html']); // SPA fallback
      }
      return send(res, 200, fs.readFileSync(file), MIME[path.extname(file)] || 'application/octet-stream');
    } catch (err) {
      const status = err.status || 500;
      if (status === 500) console.error(err);
      if (!res.headersSent) send(res, status, { error: status === 500 ? 'Internal server error' : err.message });
    }
  };
}

module.exports = { createApp };
