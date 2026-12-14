# Testing

There are no automated tests. Changes are checked by running a **separate copy** of the server
and, for UI work, screenshots in headless Chrome.

## Never test against the real data

The real data is the Supabase project **masar** (and, until migrated, `data/`). Tests use
**masar-test** or a database that exists only for the test. Never point a test at masar.

Start a throwaway instance on another port **without** `.env` (so no real emails are sent and no
Gemini quota is used). Two ways to give it a database:

1. **Fully local, no internet** (how the 2026-12-14 port was checked): in a scratch folder,
   `npm install pg @electric-sql/pglite @electric-sql/pglite-socket`, start PGlite on a port with
   `PGLiteSocketServer`, and a small fake of the Storage endpoints (`/storage/v1/bucket`,
   `/storage/v1/object/<bucket>/<name>`). Then:
   ```bash
   DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5499/postgres SUPABASE_URL=http://127.0.0.1:5498    SUPABASE_SECRET_KEY=test-secret PG_POOL_MAX=1 node scripts/db-setup.mjs
   ... same variables ... PORT=3123 node server.js > <scratch>/test-server.log 2>&1
   ```
   PGlite serves one connection at a time: keep `PG_POOL_MAX=1`.
2. **masar-test**: a file `.env.test` (git-ignored, written by the owner) with only the masar-test
   `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY`; run `PORT=3123 node --env-file=.env.test server.js`.

- Verification codes then print to the log as `code for <email>: 123456`.
- Add `GEMINI_API_KEY` explicitly only when testing recommendations.
- Delete what the test created afterwards (scratch folder; test rows in masar-test if they get in the way).
- Never stop or restart the owner's "Masar server" window for a test.

## Gotchas

- **Test emails** need domains with real MX records (gmail.com, outlook.com). `test.com` is
  correctly rejected as "unreal".
- **Rate limits are in the database:** a restart does not clear them. Use fresh emails and a
  different `X-Forwarded-For` per test client (with `TRUST_PROXY=1`), or clear `rate_limits` in the test database.
- A wrong-password lockout also blocks "delete account" for that user for 15 minutes.
- **Git Bash:** prefix commands that pass `#/...` routes with `MSYS_NO_PATHCONV=1`. Avoid complex
  quoting through bash; write test scripts to files instead.

## Browser checks

- Headless Chrome driven through the DevTools protocol (Node's global `WebSocket`).
- Mobile viewport 390 x 844. Take screenshots, read them back, inspect them.
- Chrome's `--user-data-dir` must be **outside the Windows Temp folder** - CacheStorage fails there
  with "Unexpected internal error" (finding F4).

## After server-side changes

The owner's server must be restarted to pick them up (see [architecture.md](architecture.md)).
Ask before restarting it.

## Reporting

Tell the owner plainly what was tested and what wasn't.
