// Create the tables (server/schema.sql) and the private image bucket in the Supabase project named in .env.
// Safe to run again: nothing is dropped or overwritten.
//   npm run db:setup
import { readFile } from 'node:fs/promises';
import db from '../server/db.js';
import { ensureBucket } from '../server/storage.js';

const host = new URL(process.env.DATABASE_URL || 'postgres://unset').hostname;
const user = new URL(process.env.DATABASE_URL || 'postgres://unset').username; // pooler user is "postgres.<project ref>"
console.log(`Database: ${host} (${user.split('.')[1] || 'no project ref in user name'})`);
console.log(`Storage:  ${process.env.SUPABASE_URL || 'SUPABASE_URL not set'}`);

try {
  await db.raw(await readFile(new URL('../server/schema.sql', import.meta.url), 'utf8'));
  const { rows } = await db.raw(`SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY 1`);
  console.log('Tables:  ', rows.map(r => r.table_name).join(', '));
  if (process.env.SUPABASE_URL) console.log('Bucket:  ', process.env.STORAGE_BUCKET || 'uploads', await ensureBucket());
} catch (e) {
  console.error('Setup failed:', e.message);
  process.exitCode = 1;
} finally {
  await db.end();
}
