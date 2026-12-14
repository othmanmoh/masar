// On-device storage (IndexedDB). Nothing leaves the device.
//   surveys: { id, street, place, period, geometry, waypoints, lengthM, answers, notes, score, sections, surveyor, createdAt }
//   photos:  { id, blob, createdAt }
const DB_NAME = 'masar-offline';
let opening;

function open() {
  return (opening ||= new Promise((resolve, reject) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains('surveys')) d.createObjectStore('surveys', { keyPath: 'id' });
      if (!d.objectStoreNames.contains('photos')) d.createObjectStore('photos', { keyPath: 'id' });
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  }));
}

async function run(store, mode, fn) {
  const d = await open();
  return new Promise((resolve, reject) => {
    const t = d.transaction(store, mode);
    const req = fn(t.objectStore(store));
    t.oncomplete = () => resolve(req?.result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('aborted'));
  });
}

export const store = {
  all: name => run(name, 'readonly', s => s.getAll()),
  get: (name, key) => run(name, 'readonly', s => s.get(key)),
  keys: name => run(name, 'readonly', s => s.getAllKeys()),
  put: (name, value) => run(name, 'readwrite', s => s.put(value)),
  del: (name, key) => run(name, 'readwrite', s => s.delete(key)),
  clear: name => run(name, 'readwrite', s => s.clear()),
};

export const newId = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

// ---- photos ----
const urls = new Map(); // photo id → object URL (kept for the page's lifetime)
export async function savePhoto(blob) {
  const id = newId();
  await store.put('photos', { id, blob, createdAt: Date.now() });
  return id;
}
export async function photoUrl(id) {
  if (urls.has(id)) return urls.get(id);
  const p = await store.get('photos', id);
  if (!p) return null;
  const u = URL.createObjectURL(p.blob);
  urls.set(id, u);
  return u;
}
export async function deletePhotos(ids) {
  for (const id of ids) {
    await store.del('photos', id);
    if (urls.has(id)) { URL.revokeObjectURL(urls.get(id)); urls.delete(id); }
  }
}

// Remove photos no survey or draft points to (e.g. taken during a survey that was then abandoned).
export async function sweepPhotos(keepIds = []) {
  const used = new Set(keepIds);
  for (const s of await store.all('surveys')) for (const a of Object.values(s.answers || {})) (a.photos || []).forEach(p => used.add(p));
  const orphans = (await store.keys('photos')).filter(id => !used.has(id));
  await deletePhotos(orphans);
  return orphans.length;
}

// Ask the browser not to clear our data when the device is low on space.
export async function persist() {
  try { return navigator.storage?.persist ? await navigator.storage.persist() : false; } catch { return false; }
}
export async function usage() {
  try { return await navigator.storage.estimate(); } catch { return null; }
}
