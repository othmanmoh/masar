// Postgres (Supabase) through one small connection pool.
// Queries keep SQLite-style `?` placeholders; they are turned into $1, $2, ... here.
// The schema lives in server/schema.sql and is applied with `npm run db:setup`, not on every start.
import pg from 'pg';

// BIGINT columns (millisecond times) and COUNT() come back as strings by default; they fit in a JS number.
pg.types.setTypeParser(20, v => Number(v));

let pool;
function getPool() {
  if (pool) return pool;
  const raw = process.env.DATABASE_URL;
  if (!raw) throw new Error('DATABASE_URL is not set (see .env.example)');
  const url = new URL(raw);
  const local = ['localhost', '127.0.0.1', '::1', '[::1]'].includes(url.hostname);
  // pg lets sslmode in the URL override the ssl option below, so the URL's own setting is dropped.
  url.searchParams.delete('sslmode');
  // Encrypted always (except a local test database). The certificate is checked only when its CA is given:
  // Supabase signs with its own CA, which is not in Node's list.
  const ca = process.env.DATABASE_CA?.replace(/\\n/g, '\n');
  pool = new pg.Pool({
    connectionString: url.toString(),
    ssl: local ? false : ca ? { ca } : { rejectUnauthorized: false },
    max: Number(process.env.PG_POOL_MAX) || 3,
    idleTimeoutMillis: 10_000,
  });
  pool.on('error', e => console.error('[db] idle client error:', e.message));
  return pool;
}

const toPg = sql => { let i = 0; return sql.replace(/\?/g, () => '$' + (++i)); };
const query = (sql, params = []) => getPool().query(toPg(sql), params.map(v => (v === undefined ? null : v)));

const db = {
  /** First row or undefined. */
  async get(sql, ...params) { return (await query(sql, params)).rows[0]; },
  /** All rows. */
  async all(sql, ...params) { return (await query(sql, params)).rows; },
  /** Run a change. Add `RETURNING id` to the SQL to get `id` back. */
  async run(sql, ...params) { const r = await query(sql, params); return { changes: r.rowCount, id: r.rows[0]?.id }; },
  /** Raw query with $n placeholders (scripts). */
  raw: (sql, params) => getPool().query(sql, params),
  /** One client for a transaction (scripts). Call release() when done. */
  connect: () => getPool().connect(),
  end: () => pool?.end(),
};

export default db;
