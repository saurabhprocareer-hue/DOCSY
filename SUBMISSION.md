# Submission contents

| Item | Location |
|---|---|
| Source code | `server.js`, `src/`, `public/`, `test/` |
| Local setup & run instructions | `README.md` |
| Architecture note | `docs/ARCHITECTURE.md` |
| AI workflow note | `docs/AI_WORKFLOW.md` |
| Walkthrough video URL | `VIDEO_URL.txt` |
| Live product URL | `LIVE_URL.txt` |
| Screenshots | `docs/screenshots/` |
| Deployment config | `render.yaml`, `Dockerfile` |
| Automated tests | `test/api.test.js` (`npm test`) |

## Test accounts
`alice`, `bob`, `carol`. Pick one on the login screen; there are no passwords (mocked auth).

## Status
**Working end to end:** create, rename, rich-text edit (B/I/U, H1–H3, bullet/numbered lists), autosave and reopen; upload of .txt/.md/.docx as new documents; owner/viewer/editor sharing with grant, change and revoke; split "My documents" / "Shared with me"; version history with restore; Markdown export; validation and error handling; 6 passing tests.

**Incomplete / out of scope:** real-time co-editing (concurrent saves are last-write-wins), real authentication, comments, images/links/tables in the editor, PDF import.

**Next 2–4 hours:** conflict detection (409 + banner), TipTap editor, real sessions and share-by-email, Playwright E2E in CI.
