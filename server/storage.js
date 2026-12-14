// Uploaded images in Supabase Storage, through its REST API with fetch (no extra package).
// The bucket is private: only the server reads and writes it, with the secret key.
// URLs in the database stay "/uploads/<32 hex>.<ext>"; the server answers those by reading the bucket.

const BUCKET = () => process.env.STORAGE_BUCKET || 'uploads';
const base = () => {
  const u = process.env.SUPABASE_URL;
  if (!u) throw new Error('SUPABASE_URL is not set (see .env.example)');
  return u.replace(/\/+$/, '') + '/storage/v1';
};
function headers(extra = {}) {
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!key) throw new Error('SUPABASE_SECRET_KEY is not set (see .env.example)');
  // New secret keys (sb_secret_...) go in `apikey` only; older service_role keys are JWTs and also go in Authorization.
  return { apikey: key, ...(key.startsWith('eyJ') ? { Authorization: 'Bearer ' + key } : {}), ...extra };
}

export const MIME = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
const mimeOf = name => MIME[name.split('.').pop()] || 'application/octet-stream';

/** Store one image. `name` is "<32 hex>.<ext>". */
export async function putImage(name, buf, { upsert = false } = {}) {
  const res = await fetch(`${base()}/object/${BUCKET()}/${name}`, {
    method: 'POST', body: buf,
    headers: headers({ 'Content-Type': mimeOf(name), 'Cache-Control': 'max-age=31536000', 'x-upsert': String(upsert) }),
  });
  if (!res.ok) throw new Error(`storage upload ${res.status}: ${(await res.text()).slice(0, 200)}`);
}

/** Read one image. Returns { mime, data: Buffer } or null when it does not exist. */
export async function getImage(name) {
  const res = await fetch(`${base()}/object/${BUCKET()}/${name}`, { headers: headers() });
  if (res.status === 404 || res.status === 400) return null; // Storage answers 400 "not found" for missing objects
  if (!res.ok) throw new Error(`storage read ${res.status}`);
  return { mime: mimeOf(name), data: Buffer.from(await res.arrayBuffer()) };
}

/** Create the private bucket if it is missing (setup script). */
export async function ensureBucket() {
  const res = await fetch(`${base()}/bucket/${BUCKET()}`, { headers: headers() });
  if (res.ok) return 'exists';
  const made = await fetch(`${base()}/bucket`, {
    method: 'POST', headers: headers({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ id: BUCKET(), name: BUCKET(), public: false, file_size_limit: 5 * 1024 * 1024, allowed_mime_types: Object.values(MIME) }),
  });
  if (!made.ok) throw new Error(`storage bucket ${made.status}: ${(await made.text()).slice(0, 200)}`);
  return 'created';
}
