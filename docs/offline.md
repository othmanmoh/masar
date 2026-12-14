# Offline edition (`offline/`)

A separate installable PWA the owner asked for: solo use, no internet, no server. Building it left
the main project untouched (decision D4). Owner-facing instructions (Arabic): `offline/README.md`.

## Storage

- No accounts or teams.
- IndexedDB `masar-offline`, stores `surveys` and `photos` (Blobs). Calls `navigator.storage.persist()`
  and sweeps orphan photos.

## Service worker (`offline/sw.js`)

- App files cached on install under `masar-shell-<VERSION>` (`VERSION = 'v1'`).
  **Bump `VERSION` after changing any app file**, or installed copies keep the old files.
- Map tiles (Esri / OSM, fetched with CORS): cache-first, capped at 8000.
- Fonts: cached on first load.
- **Never use a global `caches.match(req, {ignoreSearch: true})`.** It scanned every cached tile and
  hung the app offline (finding F3). Match only in the shell cache, as `sw.js:64` does.

## Features

- Map with «حفظ المنطقة»: prefetches tiles for the current view down to zoom 19 (max 2500 tiles,
  needs zoom >= 14).
- GPS works offline. Place search needs internet (pasted coordinates work offline). Routing falls
  back to straight lines offline.
- Same 41 questions, up to 6 photos each.
- Local recommendations only (`js/recs.js`, a copy of the fallback rules; no Gemini, not the newer
  success/advice format).
- Results, past surveys, settings: language, surveyor name, install prompt, storage usage,
  Excel CSV export (UTF-8 BOM, 60 columns), JSON backup/restore including photos, delete all.

## Running and status

- `node offline/serve.js` (port 8080), or «تشغيل على اللابتوب.bat».
- Installing on a phone needs HTTPS hosting (e.g. GitHub Pages / Netlify). **Not deployed yet.**
- Do not use the GitHub CLI on this machine for deploying: it is logged in as an account that is
  not the owner's.

## Files copied from the main app - keep in sync

| Offline file | Source | State on 2026-12-01 |
|---|---|---|
| `js/questions.js` | `public/js/questions.js` | identical (same SHA-256) |
| `js/i18n.js` | `public/js/i18n.js` | **adapted copy** - differs (offline-specific strings, no account/team text) |
| `js/icons.js` | `public/js/icons.js` | **adapted copy** - differs |
| `js/recs.js` | fallback part of `server/ai.js` | adapted copy |

`questions.js` can be copied straight across. For the others, port the specific change by hand
(finding F9).
