import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DATA = process.env.DATA_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
mkdirSync(DATA, { recursive: true });

const db = new DatabaseSync(path.join(DATA, 'masar.db'));

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS teams (
    id          INTEGER PRIMARY KEY,
    name        TEXT NOT NULL,
    code        TEXT NOT NULL UNIQUE,
    leader_id   INTEGER,
    created_at  INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS users (
    id              INTEGER PRIMARY KEY,
    name            TEXT NOT NULL,
    email           TEXT NOT NULL UNIQUE COLLATE NOCASE,
    pass            TEXT NOT NULL,
    avatar          TEXT,
    lang            TEXT NOT NULL DEFAULT 'ar',
    team_id         INTEGER REFERENCES teams(id) ON DELETE SET NULL,
    team_role       TEXT,
    team_joined_at  INTEGER,
    created_at      INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token       TEXT PRIMARY KEY,
    user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at  INTEGER NOT NULL
  );

  -- scope: personal | team (made for the team) | shared (personal survey shared with the team)
  CREATE TABLE IF NOT EXISTS surveys (
    id              INTEGER PRIMARY KEY,
    owner_id        INTEGER REFERENCES users(id) ON DELETE SET NULL,
    owner_name      TEXT NOT NULL,
    team_id         INTEGER REFERENCES teams(id) ON DELETE SET NULL,
    scope           TEXT NOT NULL DEFAULT 'personal',
    street          TEXT NOT NULL,
    place           TEXT,
    period          TEXT NOT NULL DEFAULT 'day',
    geometry        TEXT NOT NULL,
    length_m        INTEGER,
    answers         TEXT NOT NULL,
    notes           TEXT,
    score           INTEGER,
    section_scores  TEXT NOT NULL,
    ai              TEXT,
    created_at      INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS surveys_owner ON surveys(owner_id);
  CREATE INDEX IF NOT EXISTS surveys_team  ON surveys(team_id, scope);
`);

// ---- migrations (safe to run on an existing database) ----
const userCols = db.prepare('PRAGMA table_info(users)').all().map(c => c.name);
if (!userCols.includes('email_verified')) db.exec('ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0');
if (!userCols.includes('pending_email')) db.exec('ALTER TABLE users ADD COLUMN pending_email TEXT');

// Photo survey: how the survey was made, the guided street photos, and whether photos may be sent to Gemini.
const surveyCols = db.prepare('PRAGMA table_info(surveys)').all().map(c => c.name);
if (!surveyCols.includes('method')) db.exec("ALTER TABLE surveys ADD COLUMN method TEXT NOT NULL DEFAULT 'manual'");
if (!surveyCols.includes('photos')) db.exec('ALTER TABLE surveys ADD COLUMN photos TEXT');
if (!surveyCols.includes('photo_consent')) db.exec('ALTER TABLE surveys ADD COLUMN photo_consent INTEGER NOT NULL DEFAULT 0');

// One active code per user and purpose ('verify' = new account, 'change' = new email address).
db.exec(`
  CREATE TABLE IF NOT EXISTS email_codes (
    user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    purpose     TEXT NOT NULL,
    email       TEXT NOT NULL,
    code_hash   TEXT NOT NULL,
    expires_at  INTEGER NOT NULL,
    attempts    INTEGER NOT NULL DEFAULT 0,
    sent_at     INTEGER NOT NULL,
    PRIMARY KEY (user_id, purpose)
  );
`);

export default db;
