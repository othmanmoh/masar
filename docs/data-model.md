# Data model (`server/db.js`)

SQLite via `node:sqlite`, WAL mode, foreign keys on. File: `data/masar.db` (or `$DATA_DIR/masar.db`).

**Migrations are additive and idempotent:** check `PRAGMA table_info(<table>)`, then
`ALTER TABLE ... ADD COLUMN`. New tables use `CREATE TABLE IF NOT EXISTS`. Never drop or rewrite
existing data on startup - the real database holds real users.

## Tables

**teams** - id, name, code UNIQUE, leader_id, created_at

**users** - id, name, email UNIQUE NOCASE, pass (scrypt `salt:hash`), avatar, lang, team_id,
team_role, team_joined_at, created_at, `email_verified`, `pending_email`

**sessions** - token PK, user_id, created_at. Cookie `sid`: HttpOnly, SameSite=Lax, 30 days.

**surveys**
| Column | Notes |
|---|---|
| owner_id | NULL if the owner deleted their account but the survey belongs to a team |
| owner_name | kept for display |
| team_id | |
| scope | `personal` / `team` (made for the team) / `shared` (personal survey shared with the team) |
| street, place | |
| period | `day` / `night` |
| geometry | JSON `[[lat,lng], ...]`, at most 1000 points |
| length_m | |
| answers | JSON `{qid: {v: 'yes'|'no'|'na', photos: [url, ...], ai?: {v, c: high|medium|low, why}}}`. `ai` = what the photo analysis suggested; display and later accuracy checks only, never used for the score |
| method | `manual` (default) / `photos`. Added 2026-12-01 |
| photos | JSON `[{slot, url}]`: the guided street photos of a photo survey (slots: start, middle, end, ground, fronts, furniture). Added 2026-12-01 |
| photo_consent | 1 = the surveyor agreed that photos may be sent to Gemini (recommendations use them). Added 2026-12-01 |
| notes | |
| score, section_scores | computed by the server |
| ai | JSON recommendations + `{source, model, thinking, lang, at}` |
| created_at | |

**email_codes** - PK (user_id, purpose); purpose is `verify` / `change` / `reset`; email,
code_hash (sha256), expires_at, attempts, sent_at. One active code per user and purpose.

## Rules

- One team per user.
- When the leader leaves, leadership passes to the longest-standing member. If they were alone,
  the team is closed.
- Closing a team turns its surveys back into personal surveys of their owners. Ownerless surveys are deleted.
- Deleting an account deletes its personal surveys and keeps team/shared ones, with owner_id set to NULL.
- Old answers with a single `photo` field are normalized to `photos[]` when read.
- **Visibility:** a survey is visible to its owner, or to members of its team when scope != personal.
  Other members' personal surveys are never visible.
