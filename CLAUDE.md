# Masar (مَسار) - Claude Code instructions

A street survey web tool. A surveyor marks a street on a satellite map, answers 41 yes / no /
can't-observe questions across 8 criteria, and gets a score plus cheap "tactical urbanism"
interventions (Gemini, with a built-in fallback). Teams share surveys; streets are ranked on a map;
PDF reports. Arabic first (RTL), English too. A separate no-server offline PWA lives in `offline/`.

Stack: Node.js >= 22.13, one npm dependency `pg` (Supabase Postgres, D13), `node:http`, hand-written SMTP,
vanilla ES-module frontend with no build step, Leaflet. Hosting: Vercel + Supabase, live on masar (masar-one-kappa.vercel.app); masar-test for testing. Details: `docs/architecture.md`.
Run: `npm start` -> http://localhost:3000 (owner's window "Masar server"). Offline: `node offline/serve.js` -> :8080.
Tests: none automated. Test on a separate copy only - `docs/testing.md`.

---

## Context policy - what is loaded, and what you must read

Only this file and `progress/index.md` are loaded automatically. The SessionStart hook also
injects the *Status* section of `PROGRESS.md`. **Everything else below is a path you must read**
when the task needs it. Reading is cheap; assuming is not.

| File | Loaded? | Read it when |
|---|---|---|
| `CLAUDE.md` | yes, always | - |
| `progress/index.md` | yes, always (generated, never hand-edit) | titles of every decision `D<n>` and finding `F<n>` |
| `PROGRESS.md` | Status only, via hook | **start of every session, whole**, and before any claim about what is done or deployed |
| `progress/decisions.md` | no | never whole - `log-index.ps1 -Show D<n>` |
| `progress/findings.md` | no | never whole - `log-index.ps1 -Show F<n>` |
| `progress/history.md` | no | only for a specific past day. History, not current state |
| `docs/product.md` | no | what the app is, owner's product principles, limitations, ideas not yet requested |
| `docs/architecture.md` | no | stack, running/restarting, `.env` keys, file map |
| `docs/survey-model.md` | no | questions, scoring, bands, `streetKey`, roles |
| `docs/data-model.md` | no | any DB / schema / migration / team-membership rule |
| `docs/auth-security.md` | no | registration, codes, login, rate limits, uploads |
| `docs/api.md` | no | adding or changing an `/api` route |
| `docs/frontend.md` | no | any screen, route, dialog or design-token change |
| `docs/recommendations.md` | no | Gemini prompt, models, fallback rules |
| `docs/pdf-report.md` | no | **before touching `report.js` or report CSS** |
| `docs/offline.md` | no | any work in `offline/` |
| `docs/testing.md` | no | **before running the server or any test** |
| `README.md`, `offline/README.md` | no | owner-facing Arabic setup notes; keep them in step with changes |

`PROJECT_CONTEXT.md` is the original hand-over brief these docs were built from (2026-12-01). The
`docs/` files are the maintained version; update those, not the brief.

Read one entry without loading a whole file:

```powershell
# READ-ONLY. Prints just those entries.
powershell -NoProfile -ExecutionPolicy Bypass -File .claude/tools/log-index.ps1 -Show D3 F1
```

An index line is **not evidence**. Read the entry before citing, contradicting or acting on it.

Keep the always-loaded context small:
- Keep this file under ~150 lines. Detail goes in `docs/` and gets a row in the table above.
- `@path` in this file loads that file **every session**. The only one here is the index below.
  Do not add another without saying what it buys.

@progress/index.md

---

## How to work here

- **Plan, then wait.** Before editing any file, say what will change, in which files, and what
  could go wrong. Wait for a clear yes. Reading and searching need no approval.
- **Features only when asked.** When unsure, ask. Keep suggestions short.
- **Say what you read versus what you guessed.** Cite `file:line` for facts. Mark guesses with "(not verified)".
- **Label every command** `# READ-ONLY` or `# CHANGES STATE` with one line on what it changes.
- **Smallest change that works.** No clean-up or refactoring next to a fix unless asked.
- **Diagnose before fixing.** When several causes fit, propose the cheapest test that tells them apart.
- **Say plainly what was and wasn't tested.**

## Product and code rules

- UI: very simple, few elements per screen, calm colours, simple line icons, **no emojis**, must not
  look AI-generated. Arabic first; use CSS logical properties, `.flip` for directional icons.
- Every user-facing string goes in `public/js/i18n.js` in **both Arabic and English**.
- No new dependencies without a strong reason (D1). CDN libraries only where already used.
- The server validates every input and recomputes scores. Never trust the client.
- `public/js/questions.js` is shared by server and browser - keep it importable by both.

## Data and secret safety

- **Real user data:** the Supabase project `masar`, and `data/masar.db` + `data/uploads/` (old copy,
  the backup). Never test against them; never modify, delete or reset them without a yes.
  Test on `masar-test` or a local test database, on another port (`docs/testing.md`).
- Schema changes: additive, idempotent SQL in `server/schema.sql`, applied with `npm run db:setup`, masar-test first.
- Never run SQL that changes data without showing it and getting a yes (the SQL guard hook also asks).
- `.env` holds real secrets (Gmail app password, Gemini key). Never print, copy, commit or send them.
  Test servers run **without** `--env-file` so no real emails go out.
- Don't stop or restart the owner's "Masar server" window without asking.
- **Never use the GitHub CLI (`gh`) on this machine:** it is logged in as an account that is not the owner's.

## Files you must not hand-edit

| File | Why | How it is produced |
|---|---|---|
| `progress/index.md` | generated from the log files | `.claude/tools/log-index.ps1` |
| `offline/vendor/leaflet/*` | vendored third-party library | copied from Leaflet's release |

## Known traps

One line each. Add a trap the first time something fails silently.
- `/api/auth/verify` must refuse already-verified accounts (`server.js:302`) - it once handed out sessions for any code (F8).
- Report: `.rp-body > * {flex-shrink:0}` is essential or content is silently clipped (F2); html2canvas draws the font ~5 px low (F1).
- Offline `sw.js`: never a global `caches.match(..., {ignoreSearch:true})` - hangs offline (F3). Bump `VERSION` after any app-file change.
- `offline/js/questions.js` was an exact copy of the main one until 2026-12-12; the main scoring has changed since (A9). `i18n.js` / `icons.js` / `recs.js` are adapted copies (F9).
- Don't use CARTO map tiles - they now need an API key (F5).
- Headless Chrome `--user-data-dir` must be outside Windows Temp (F4).
- Rate limits are in the database (`rate_limits`): restarting does not clear them.
- `npm run db:setup` / `migrate:sqlite` load `.env` (= masar-test). For masar: `node --env-file=.env.masar scripts/<script>.mjs`.
- Vercel uses root `server.js` (default export) as the entry; no rewrites in `vercel.json` - they sent /api POSTs to index.html (F24).
- `*.vercel.app` is reset from this machine: check deploys through the Vercel dashboard logs, not curl (F25).
- Git: main + gh-pages (offline/ only) on othmanmoh/masar. PROGRESS.md, progress/, data/ and .env* are ignored.
- `.env*` files are permission-denied to Claude: the owner edits them; check them only with scripts that print yes/no.

---

## Keeping the record (the `/session-end` skill does this)

| What | Where |
|---|---|
| Current state of anything | `PROGRESS.md` -> *Status*. **Update in place**; never stack a new state under an old one |
| Still to do | `PROGRESS.md` -> *Open actions*. Append `A<n>`; never renumber |
| A choice between two workable options | `progress/decisions.md` - next `D<n>`, **with the rejected alternatives** |
| How something actually behaves, with evidence | `progress/findings.md` - next `F<n>` |
| What happened on a given day; closed actions | `progress/history.md` |
| How the app works (lasting reference) | the matching `docs/*.md` file |
| How to work with me (preferences, corrections) | auto memory - not here |
| After adding any `D<n>` or `F<n>` | rebuild the index: `.claude/tools/log-index.ps1` |
