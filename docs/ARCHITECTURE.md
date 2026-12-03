# Architecture note

## Shape
One Node process serves both the JSON API and the static SPA. SQLite (Node's built-in `node:sqlite`) holds three tables: `documents`, `shares (document_id, user_id, role)`, `versions`. Users are seeded.

```
Browser (contenteditable editor, vanilla JS)
   │  fetch + X-User header
   ▼
node:http router (src/app.js) ── access check ── sanitize ── SQLite
```

## What I prioritized and why
1. **A coherent core loop over feature breadth.** Create → format → autosave → reopen → share → collaborator edits. Every step has validation, error states and a test.
2. **Access control on the server, not in the UI.** One `loadDoc(id, user, need)` gate ranks viewer < editor < owner and is used by every document route. A doc you can't see returns 404 (not 403), so IDs don't leak whether a doc exists.
3. **Safe stored HTML.** The editor stores HTML, which is an XSS risk once documents are shared. All content (typed or imported) passes an *allowlist* sanitizer that keeps only formatting tags and drops every attribute. Paste is plain text.
4. **Zero dependencies / zero build.** Reviewers run `npm start` with nothing to install, and deploy is trivial. Cost: I hand-wrote small pieces (router, Markdown subset, a .docx reader) instead of using libraries.

## Key decisions and tradeoffs
| Decision | Why | Tradeoff |
|---|---|---|
| `contenteditable` + `execCommand` | Fastest path to usable B/I/U, headings, lists with native undo | `execCommand` is deprecated and HTML output is browser-shaped. Next step: TipTap/ProseMirror with a JSON doc model |
| Store HTML, not a doc model | Simple, preserves formatting faithfully for this scope | Harder to diff/merge; no real-time collaboration |
| Last-write-wins autosave (800 ms debounce) | Simple and predictable | Two concurrent editors can overwrite each other. Next step: `updated_at` version check → 409 + conflict UI, then CRDT (Yjs) for real-time |
| Mocked auth (pick a user, `X-User` header) | Assignment allows it; keeps time on product logic | Not secure; swap for sessions/OAuth with the same `currentUser()` seam |
| Upload creates a new document | Most product-relevant flow; one clear behaviour | No "import into existing doc" or attachments |
| Versions throttled to one per 2 min | Autosave would otherwise create hundreds of versions | Granularity is coarse |
| SQLite file | Durable, zero-ops | Needs a persistent volume in production |

## Intentionally deprioritized
Real-time co-editing and presence, comments/suggestions, images/tables/links in the editor, real authentication, sharing by email/invite links, PDF import.

## What I'd build next (2–4 h)
1. Optimistic concurrency (send `updated_at`, return 409 on conflict, show a "doc changed — reload/merge" banner).
2. Swap the editor to TipTap for robust formatting, links and paste-with-formatting (still sanitized server-side).
3. Real login (signed session cookie) and share-by-email for users not yet seeded.
4. Browser E2E tests (Playwright) in CI for the share flow.
