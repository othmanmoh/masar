# Testing

There are no automated tests. Changes are checked by running a **separate copy** of the server
and, for UI work, screenshots in headless Chrome.

## Never test against the real data

Start a throwaway instance on another port, with its own data folder, **without** `--env-file`
(so no real emails are sent and no Gemini quota is used):

```bash
DATA_DIR=<scratch>/testdata PORT=3123 node --disable-warning=ExperimentalWarning server.js > <scratch>/test-server.log 2>&1
```

- Verification codes then print to the log as `code for <email>: 123456`.
- Add `GEMINI_API_KEY` explicitly only when testing recommendations.
- Delete the test data folder afterwards.
- Never stop or restart the owner's "Masar server" window for a test.

## Gotchas

- **Test emails** need domains with real MX records (gmail.com, outlook.com). `test.com` is
  correctly rejected as "unreal".
- **Rate limits are in memory:** restart the test server between lockout tests.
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
