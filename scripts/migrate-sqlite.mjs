// Copy the old SQLite data (teams, users, surveys) and the uploaded images into Supabase.
// The SQLite file is opened read-only and the uploads folder is only read: data/ stays as the backup.
// Sessions and email codes are not copied (everyone signs in again).
//
//   npm run migrate:sqlite -- --to <supabase project ref> [--from <data folder>] [--images-only]
// --images-only: copy the images again (safe to repeat) without touching the tables.
//
// --to must match the project in both DATABASE_URL and SUPABASE_URL, so the wrong project cannot be filled by mistake.
// Refuses to run if the target already has users, teams or surveys.
import { DatabaseSync } from 'node:sqlite';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import db from '../server/db.js';
import { putImage } from '../server/storage.js';

const arg = name => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const ref = arg('--to');
const from = path.resolve(arg('--from') || 'data');
const die = msg => { console.error(msg); process.exit(1); };

if (!ref) die('Missing --to <supabase project ref>.');
if (!String(process.env.DATABASE_URL).includes(ref)) die(`DATABASE_URL is not for project "${ref}". Nothing done.`);
if (!String(process.env.SUPABASE_URL).includes(ref)) die(`SUPABASE_URL is not for project "${ref}". Nothing done.`);

const sqlite = new DatabaseSync(path.join(from, 'masar.db'), { readOnly: true });
const COLS = {
  teams: ['id', 'name', 'code', 'leader_id', 'created_at'],
  users: ['id', 'name', 'email', 'pass', 'avatar', 'lang', 'team_id', 'team_role', 'team_joined_at', 'created_at', 'email_verified', 'pending_email'],
  surveys: ['id', 'owner_id', 'owner_name', 'team_id', 'scope', 'street', 'place', 'period', 'geometry', 'length_m', 'answers', 'notes',
    'score', 'section_scores', 'ai', 'created_at', 'method', 'photos', 'photo_consent'],
};

const imagesOnly = process.argv.includes('--images-only');
const client = await db.connect();
if (!imagesOnly) try {
  for (const t of Object.keys(COLS)) {
    const { rows } = await client.query(`SELECT count(*)::int AS n FROM ${t}`);
    if (rows[0].n) die(`Target table ${t} already has ${rows[0].n} rows. Nothing done.`);
  }
  await client.query('BEGIN');
  for (const [t, cols] of Object.entries(COLS)) { // order matters: teams, then users, then surveys
    const rows = sqlite.prepare(`SELECT ${cols.join(', ')} FROM ${t} ORDER BY id`).all();
    for (const r of rows) {
      await client.query(`INSERT INTO ${t} (${cols.join(', ')}) VALUES (${cols.map((_, i) => '$' + (i + 1)).join(', ')})`,
        cols.map(c => (r[c] === undefined ? null : r[c])));
    }
    // New rows must continue after the copied ids.
    await client.query(`SELECT setval(pg_get_serial_sequence('${t}', 'id'), COALESCE((SELECT max(id) FROM ${t}), 1), (SELECT max(id) FROM ${t}) IS NOT NULL)`);
    console.log(`${t}: ${rows.length} rows`);
  }
  await client.query('COMMIT');
} catch (e) {
  await client.query('ROLLBACK').catch(() => {});
  die('Copy failed, nothing kept: ' + e.message);
} finally {
  client.release();
} else client.release();

let sent = 0, skipped = 0;
for (const name of await readdir(path.join(from, 'uploads')).catch(() => [])) {
  if (!/^[a-f0-9]{32}\.(jpg|png|webp)$/.test(name)) { skipped++; continue; }
  await putImage(name, await readFile(path.join(from, 'uploads', name)), { upsert: true });
  sent++;
}
console.log(`images: ${sent} uploaded, ${skipped} other files skipped`);
await db.end();
