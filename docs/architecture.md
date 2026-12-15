# Architecture, running and configuration

## Stack

- **Node.js >= 22.13, one npm dependency: `pg`** (Postgres on Supabase, decision D13). Otherwise
  built-ins: `node:crypto`, `node:dns`, a hand-written SMTP client, `fetch` for Supabase Storage.
  Add nothing else without a strong reason (D1).
- **Hosting (planned, D13):** Vercel Hobby detects `server.js` at the root and runs its default export (the same `handler` as `npm start`)
  and serves `public/` itself. Data: Supabase Free, project `masar` (real) and `masar-test` (testing).
- **Frontend:** vanilla ES modules, a hash router, no build step.
  - From CDNs: Leaflet 1.9.4, Google Fonts (IBM Plex Sans Arabic).
  - Lazy-loaded from cdnjs only when a PDF is generated: html2canvas 1.4.1, jsPDF 2.5.1.

## Running

```
npm install        # once: installs pg
npm start
# = node --env-file-if-exists=.env server.js
```

Open http://localhost:3000.

- Static files are served with `Cache-Control: no-cache`: frontend changes need only a browser
  refresh. Server changes (`server.js`, `server/*`) need a restart.
- The owner runs the server in a visible Windows cmd window titled **"Masar server"**. To restart it:
  kill the port-3000 process / `taskkill /FI "WINDOWTITLE eq Masar server*"`, then
  `cmd /k "title Masar server && npm start"`.
- For testing, never use this instance or its data. See [testing.md](testing.md).
- Needs internet and the Supabase keys in `.env`: every query goes to Supabase. Locally, point
  `.env` at **masar-test**. Without `DATABASE_URL` the pages load but every `/api` call fails.
- `npm run db:setup` creates the tables (`server/schema.sql`) and the private image bucket. Safe to repeat.
- `npm run migrate:sqlite -- --to <project ref>` copies the old `data/masar.db` + `data/uploads/`
  into an **empty** project (reads data/ only). Run only with the owner's yes.
  The npm scripts read `.env`; for the real project run the script with `node --env-file=.env.masar ...` (git-ignored, owner-written).

## Data

- Postgres on Supabase (schema: [data-model.md](data-model.md)); images in the private Storage
  bucket `uploads`, read and written only by the server with the secret key.
- Image URLs stay `/uploads/<32 hex>.<ext>`; the server answers them from the bucket (on Vercel
  because every path that is not a file in `public/` goes to `server.js`).
- `data/` (the old SQLite file and images) is the pre-migration copy and backup. Git-ignored, like `.env`.

## `.env` keys

`.env` holds **real secrets** (a Gmail app password, a Gemini key). Never print, copy, commit or
send their values. `.env.example` documents the keys.

| Key | Meaning |
|---|---|
| `PORT` | default 3000 |
| `GEMINI_API_KEY` | enables Gemini recommendations |
| `GEMINI_MODEL` | empty = built-in model list; also accepts a comma-separated list |
| `GEMINI_THINKING` | thinking setting (default low); see [recommendations.md](recommendations.md) |
| `SMTP_HOST`, `SMTP_PORT` | `smtp.gmail.com`, `465` |
| `SMTP_USER`, `SMTP_PASS` | Gmail address + App Password. Unset = codes print to the server console |
| `MAIL_FROM` | sender line |
| `TRUST_PROXY` | `1` behind a hosting proxy (Vercel): client IP from `X-Forwarded-For`, HTTPS from `X-Forwarded-Proto` (adds `Secure` to the cookie) |
| `DATABASE_URL` | Supabase Postgres connection string (pooler, transaction mode, port 6543). Secret |
| `DATABASE_CA` | optional: Supabase's CA certificate (PEM) so the TLS certificate is checked. Unset = encrypted, not checked |
| `SUPABASE_URL` | `https://<project ref>.supabase.co` |
| `SUPABASE_SECRET_KEY` | secret key (`sb_secret_...`) or legacy service_role key; used only for Storage. Never the anon/public key |
| `STORAGE_BUCKET` | default `uploads` |
| `PG_POOL_MAX` | connections per process, default 3 |

## Files

```
server.js              exported handler(req,res): router, all /api routes, auth, rate limiting, /uploads, static files, SPA fallback; listens only when run directly
server/db.js           pg Pool + get/all/run helpers (`?` placeholders become $1, $2, ...)
server/schema.sql      Postgres tables, indexes, RLS (applied by npm run db:setup)
server/storage.js      Supabase Storage: putImage, getImage, ensureBucket
vercel.json            region fra1 only. Vercel serves public/ itself and sends every other path to server.js (no rewrites: they broke /api)
scripts/db-setup.mjs   apply schema.sql + create the bucket
scripts/migrate-sqlite.mjs  old SQLite + uploads -> an empty Supabase project
server/ai.js           Recommendations: Gemini + local rule fallback; callGemini() shared helper
server/vision.js       Photo survey: Gemini suggests answers from the guided street photos
server/mail.js         Minimal SMTP client (465 TLS or STARTTLS): sendCode(to, code, lang, purpose)
public/index.html      Shell: #top header, #app, #drawer; loads Leaflet + /js/app.js (module)
public/js/app.js       The whole SPA (views, router, api(), dialogs, map, survey flow, team, profile, settings, about)
public/js/questions.js SHARED by server and browser: SECTIONS, QUESTIONS, ROLES, scoreSurvey(), band(), streetKey()
public/js/i18n.js      ar/en dictionaries, t(key, vars), getLang/setLang (localStorage "masar.lang")
public/js/icons.js     Inline SVG line icons (24px, stroke=currentColor) + logo()
public/js/report.js    PDF report builder
public/css/app.css     All styles; design tokens on :root
offline/               Separate offline-only PWA edition
README.md              Arabic setup notes for the owner
```

## Topic docs

| Topic | File |
|---|---|
| Questions, scoring, street-name matching, roles | [survey-model.md](survey-model.md) |
| Tables and data rules | [data-model.md](data-model.md) |
| Registration, codes, login, rate limits, uploads | [auth-security.md](auth-security.md) |
| HTTP API | [api.md](api.md) |
| Screens, routing, design tokens | [frontend.md](frontend.md) |
| Gemini + fallback recommendations | [recommendations.md](recommendations.md) |
| PDF report | [pdf-report.md](pdf-report.md) |
| Offline PWA | [offline.md](offline.md) |
| How to test safely | [testing.md](testing.md) |
