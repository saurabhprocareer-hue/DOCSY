# Docsy — a lightweight collaborative document editor

A small full-stack Google-Docs-inspired editor: create, rename, format and autosave documents; import `.txt` / `.md` / `.docx` files; share with other users as **viewer** or **editor**; restore earlier versions; export to Markdown.

**Zero dependencies.** Node 22 standard library only (`node:http`, `node:sqlite`, `node:test`) plus vanilla HTML/CSS/JS. No `npm install`, no build step.

## Run locally

```bash
# Requires Node.js >= 22.5 (built-in SQLite)
npm start            # http://localhost:3000
npm test             # 6 API/integration tests
```

Env vars: `PORT` (default 3000), `DB_PATH` (default `./data/docsy.db`; created on first run).

## Test accounts (mocked auth)

No passwords — the login screen lets you pick a seeded user. The choice is sent as an `X-User` header.

| Username | Name |
|---|---|
| `alice` | Alice Owner |
| `bob` | Bob Builder |
| `carol` | Carol Critic |

**To review sharing:** sign in as alice → New document → type → Share → add bob as *Can edit* and carol as *Can view* → "Switch user" → bob sees it under **Shared with me** and can edit; carol sees it read-only.

## Features

| Area | What works |
|---|---|
| Documents | Create, rename (click the title), edit, delete (owner only), autosave ~0.8 s after typing, Ctrl/Cmd+S, deep link via `#doc-<id>` |
| Formatting | Bold, italic, underline, Heading 1–3, bulleted and numbered lists, undo/redo; active-state toolbar |
| Upload | `.txt`, `.md`, `.docx` (max 5 MB) → new editable document titled after the file. Markdown: headings, bold/italic, lists. DOCX: Heading 1–3/Title, bold/italic/underline, list paragraphs |
| Sharing | Owner grants **viewer** or **editor** access, changes role, revokes. Sidebar splits *My documents* / *Shared with me*; badges show role and owner |
| Persistence | SQLite (documents, shares, versions). Content stored as sanitized HTML |
| Stretch | Version history with restore (snapshot at most every 2 min); Markdown export; role-based permissions |

Unsupported uploads (e.g. PDF) are rejected with a clear message in UI and API (415). Pasted content is inserted as plain text.

## API

All `/api/*` routes except `/api/login` and `/api/users` need `X-User: <username>`.

```
POST   /api/login                              {username}
GET    /api/users
GET    /api/documents                          -> {owned:[], shared:[]}
POST   /api/documents                          {title?, content?}
GET    /api/documents/:id
PATCH  /api/documents/:id                      {title?, content?}     editor+
DELETE /api/documents/:id                                             owner
GET    /api/documents/:id/shares
POST   /api/documents/:id/shares               {username, role}      owner
DELETE /api/documents/:id/shares/:userId                              owner
GET    /api/documents/:id/versions
POST   /api/documents/:id/versions/:vid/restore                       editor+
GET    /api/documents/:id/export.md
POST   /api/import        raw file body, header X-Filename
```

## Deploy

Any Node 22 host works. Included: `render.yaml` (Render free web service) and a `Dockerfile` (Fly.io / Railway / Cloud Run). Mount a volume at `/data` for durable SQLite; on free ephemeral disks the DB resets on redeploy (fine for review, documented tradeoff).

## Layout

```
server.js            entry point
src/app.js           routing, auth, access control, validation
src/db.js            schema + seeded users
src/sanitize.js      allowlist HTML sanitizer
src/convert.js       md/txt -> HTML, HTML -> md
src/docx.js          dependency-free .docx reader
public/              SPA (index.html, app.js, styles.css)
test/                node:test integration tests + fixtures
docs/                architecture note, AI workflow note, screenshots
```
