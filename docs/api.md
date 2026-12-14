# HTTP API

All JSON. Errors are `{error: code, ...extra}`; the frontend maps `code` to an `err.<code>` string in `i18n.js`.
Routes need a verified session unless marked "no auth".

## Config and auth (no auth)

| Route | Notes |
|---|---|
| `GET /api/config` | `{ai, mail}` - whether Gemini and SMTP are configured |
| `POST /api/auth/register` | creates an unverified user, sends a code |
| `POST /api/auth/verify` | code -> session. Refuses verified accounts |
| `POST /api/auth/resend` | 60 s cooldown |
| `POST /api/auth/forgot` | same answer whether or not the account exists |
| `POST /api/auth/reset` | code + new password; clears all sessions; signs in |
| `POST /api/auth/login` | rate-limited; `not_verified` sends a fresh code |
| `POST /api/auth/logout` | |

## Me

| Route | Notes |
|---|---|
| `GET /api/me`, `PATCH /api/me` | name, email (-> pending), lang, avatar |
| `DELETE /api/me {password}` | see deletion rules in [data-model.md](data-model.md) |
| `POST /api/me/email/verify`, `POST /api/me/email/resend`, `DELETE /api/me/email/pending` | email change |
| `POST /api/me/password {current, next}` | |
| `POST /api/upload` | base64 data URL -> `/uploads/<hex>.<ext>` |

## Surveys

| Route | Notes |
|---|---|
| `GET /api/surveys` | own surveys |
| `POST /api/surveys` | server re-validates answers and computes the score. Also takes `method` (`manual`/`photos`), `streetPhotos [{slot, url}]`, `consent` (photos may go to Gemini) |
| `POST /api/vision {photos:[{slot,url}], consent:true, street, place, lengthM, period, lang}` | photo survey: Gemini suggests answers from 3-6 guided photos. Returns `{answers:{qid:{v,c,why,photos,slots}}, asked, model}` (`slots` = the slot names of the photos cited); nothing stored. Errors: `ai_off` 503, `consent_required`, `photos_few` (< 3 readable photos), `ai_failed` 502, `too_many_attempts` (15 per user per hour, in memory) |
| `GET /api/surveys/:id` | adds `group {key, count, average}` when the street has several team surveys |
| `DELETE /api/surveys/:id` | owner, or the team leader for team surveys |
| `POST /api/surveys/:id/share {share: true|false}` | personal <-> shared |
| `POST /api/surveys/:id/analyze {lang}` | stores and returns recommendations |

## Map and team

| Route | Notes |
|---|---|
| `GET /api/map` | own + team-visible surveys, grouped by `streetKey`, weakest first, with average, count, lines, surveys |
| `GET /api/team` | team, members, surveys (team + shared), streets (groups with >= 2 surveys) |
| `GET /api/team/streets/:key` | one street group |
| `POST /api/team {name}` | creator becomes leader |
| `POST /api/team/join {code, role}` | |
| `PATCH /api/team/role` | own role |
| `POST /api/team/leave` | leadership passes on; last member closes the team |
| `DELETE /api/team` | leader |
| `DELETE /api/team/members/:id` | leader |

**Team code format:** 12 random letters + 1 symbol from `#@$%&*!?` + 1 digit, e.g. `QzWaEGFLFBDp#7`.
