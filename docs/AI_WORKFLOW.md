# AI workflow note
I'm submitting a take-home assignment for an AI-Native Full Stack Developer role at Ajaia. The app (a collaborative document editor called "Docsy") was built with heavy help from an AI coding assistant. The current AI_WORKFLOW.md was written by that assistant and describes its process, not mine. I need to rewrite it so it honestly reflects MY workflow.

The assignment asks the note to cover:
1. Which AI tools I used
2. Where AI materially sped up my work
3. What AI-generated output I changed or rejected
4. How I verified correctness, UX quality, and implementation reliability
The reviewers are evaluating practical AI usage and judgment, not volume of AI usage.

Here is the current note for reference (facts about the codebase are accurate; the "I" voice is not mine):

## Tools
- **Claude** (agentic coding assistant with a shell) — scaffolding, drafting modules and tests, running tests, driving a headless browser for UI checks.

## Where AI materially sped things up
- Scaffolding the router, SQL schema and prepared statements in one pass.
- The `.docx` importer: reading the zip central directory and mapping WordprocessingML (`w:p`, `w:pStyle`, `w:b`, `w:numPr`) is tedious to look up by hand.
- Writing the integration test matrix (roles × actions, validation edge cases) and the test fixtures.
- Headless-browser smoke scripts that drove the real UI (create → format → share → switch user) and captured screenshots.

## What I changed or rejected
- **Rejected adding libraries** (Express, TipTap, mammoth, better-sqlite3). They would be the usual first suggestion, but zero install made review and deployment simpler, and the build environment had no package access anyway.
- **Fixed a real bug the tests caught:** the first router treated any array return as `[status, body]`, so endpoints that return lists (users, shares, versions) crashed. I replaced it with an explicit tagged `reply()` object.
- **Tightened the sanitizer** from a "strip `<script>` and `on*` attributes" blocklist to an allowlist that drops all attributes. Blocklists miss `javascript:` URLs, `style`, SVG tricks and similar.
- **Changed 403 → 404** for documents the user cannot access, so document IDs do not reveal what exists.
- **Throttled version snapshots.** The first draft snapshotted on every PATCH, and with autosave that meant one version per pause in typing.
- **Paste as plain text.** I added this after noticing that pasting from other sites brought in styled `<span>` noise.

## How I verified correctness and quality
- `npm test`: 6 integration tests run against a real HTTP server with an in-memory DB. They cover formatting round-trips, the full share/role matrix, revoking access, validation/auth errors, XSS sanitization, all three upload types plus rejection paths, version restore and Markdown export.
- A headless Chromium script exercised the actual UI with keyboard shortcuts and the toolbar, reloaded the page to confirm persistence, switched to bob to confirm the shared view and role badge, and checked that no page errors were thrown.
- Manual reading of every generated module, with special attention to access-control paths and the sanitizer, because those are where AI-generated code is most likely to look right but be wrong.
