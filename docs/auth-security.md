# Auth and security (`server.js`)

## Registration

1. Validate name, email and password (6+ characters).
2. **"Real email" check:** the domain must have MX records (or an A record), else `email_unreal`.
   Network errors never block registration.
3. Create the user **unverified** and email a 6-digit code. No session until `/api/auth/verify`.
4. A later sign-up with the same unverified email overwrites it.

**`/api/auth/verify` must refuse already-verified accounts** (`server.js:302`). It used to create a
session for a verified account with any code - a real bug, fixed. Keep it that way.

## Codes

6 digits, stored as sha256, valid 15 minutes, 60-second resend cooldown (`code_wait`),
5 tries per code (`code_tries`), single use.

## Login

- Rate limits: 5 failed passwords per email per 15 min; 20 failures per network per 15 min.
  Errors: `429 too_many_attempts {retryAfter}` with a `Retry-After` header.
- `bad_login` includes `left`; the UI warns when <= 2 tries are left.
- Unverified users get `403 not_verified`, and a fresh code is sent.

## Forgot password

- `/api/auth/forgot` always answers the same, so it never reveals whether an account exists.
- `/api/auth/reset` takes the code plus a new password. It marks the email verified, deletes ALL
  sessions, clears the login lock, and signs the user in.

## Other rules

- **Changing email** stores `pending_email` and sends a code to the new address. It takes effect
  only after `/api/me/email/verify`.
- **Password confirmations** (change password, delete account): 5 tries per 15 min per user.
- **Email sending:** 10 code emails per network per hour. **Code guesses:** 30 per network per 15 min.
- **Rate limits are in the database** (`rate_limits`), shared by every server instance; a restart does not reset them.
- **Client IP:** `req.socket.remoteAddress`, or `X-Forwarded-For` when `TRUST_PROXY` is set.
- **Cookie:** gets `Secure` when the request is HTTPS (directly, or `X-Forwarded-Proto: https` with `TRUST_PROXY`).
- **`getUser()`** only returns users with `email_verified = 1`.
- **Uploads:** `POST /api/upload` takes a base64 data URL (jpeg/png/webp, <= 5 MB) and stores it in the private
  Supabase Storage bucket; its URL is `/uploads/<32 hex>.<ext>`, served by the server from the bucket. Only such URLs are accepted in answers and avatars. The browser
  resizes photos first (1280 px, JPEG 0.82).
- The server validates every input and recomputes scores; never trust the client.

## Before going public (not done)

Deploy on Vercel (HTTPS) with `TRUST_PROXY=1`; a backup routine (Supabase Free has no automatic
backups). See `PROGRESS.md` open actions.
