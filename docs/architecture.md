# Architecture, running and configuration

## Stack

- **Node.js >= 22.13, zero npm dependencies.** Uses built-in `node:sqlite` (`DatabaseSync`),
  `node:crypto`, `node:dns`, and a hand-written SMTP client. Keep it dependency-free unless there
  is a strong reason (decision D1).
- **Frontend:** vanilla ES modules, a hash router, no build step.
  - From CDNs: Leaflet 1.9.4, Google Fonts (IBM Plex Sans Arabic).
  - Lazy-loaded from cdnjs only when a PDF is generated: html2canvas 1.4.1, jsPDF 2.5.1.

## Running

```
npm start
# = node --env-file-if-exists=.env --disable-warning=ExperimentalWarning server.js
```

Open http://localhost:3000.

- Static files are served with `Cache-Control: no-cache`: frontend changes need only a browser
  refresh. Server changes (`server.js`, `server/*`) need a restart.
- The owner runs the server in a visible Windows cmd window titled **"Masar server"**. To restart it:
  kill the port-3000 process / `taskkill /FI "WINDOWTITLE eq Masar server*"`, then
  `cmd /k "title Masar server && npm start"`.
- For testing, never use this instance or its data. See [testing.md](testing.md).

## Data

- `data/masar.db` (SQLite, WAL) and `data/uploads/` (images). Override the folder with `DATA_DIR`.
- `data/` and `.env` are git-ignored. Schema: [data-model.md](data-model.md).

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
| `TRUST_PROXY` | not set yet; set to `1` behind a hosting proxy (client IP from `X-Forwarded-For`) |
| `DATA_DIR` | data folder override |

## Files

```
server.js              HTTP server, router, all /api routes, auth, rate limiting, static files, SPA fallback
server/db.js           SQLite schema + idempotent migrations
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
