// Service worker: keeps the app usable with no internet.
// - App files: stored on install, served from the device (bump VERSION after changing any of them).
// - Map tiles: stored as you look at them (and with "save this area"), served from the device when offline.
// - Fonts: stored the first time they load.
const VERSION = 'v1';
const SHELL_CACHE = 'masar-shell-' + VERSION;
const TILE_CACHE = 'masar-tiles';
const FONT_CACHE = 'masar-fonts';
const MAX_TILES = 8000;

const SHELL = [
  './', './index.html', './manifest.webmanifest', './favicon.svg',
  './css/app.css',
  './js/app.js', './js/db.js', './js/recs.js', './js/questions.js', './js/i18n.js', './js/icons.js',
  './vendor/leaflet/leaflet.js', './vendor/leaflet/leaflet.css',
  './icons/icon-192.png', './icons/icon-512.png', './icons/maskable-512.png', './icons/apple-touch-icon.png',
];
const TILE_HOSTS = ['server.arcgisonline.com', 'tile.openstreetmap.org'];
const FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(SHELL_CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('masar-shell-') && k !== SHELL_CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

let puts = 0;
async function trimTiles() {
  const c = await caches.open(TILE_CACHE);
  const keys = await c.keys();
  for (let i = 0; i < keys.length - MAX_TILES; i++) await c.delete(keys[i]); // oldest first
}

async function cacheFirst(req, cacheName, isTile) {
  const c = await caches.open(cacheName);
  const hit = await c.match(req);
  if (hit) return hit;
  try {
    const res = await fetch(req);
    if (res.ok) {
      await c.put(req, res.clone());
      if (isTile && ++puts % 100 === 0) trimTiles();
    }
    return res;
  } catch {
    return Response.error();
  }
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (url.origin === self.location.origin) {
    e.respondWith((async () => {
      // Look only in the app-files cache: a global caches.match with ignoreSearch scans every saved
      // map tile and becomes very slow once an area has been saved.
      const shell = await caches.open(SHELL_CACHE);
      const hit = await shell.match(req, { ignoreSearch: true });
      if (hit) return hit;
      try { return await fetch(req); }
      catch { return req.mode === 'navigate' ? shell.match('./index.html') : Response.error(); }
    })());
    return;
  }
  if (TILE_HOSTS.includes(url.hostname)) return e.respondWith(cacheFirst(req, TILE_CACHE, true));
  if (FONT_HOSTS.includes(url.hostname)) return e.respondWith(cacheFirst(req, FONT_CACHE, false));
  // everything else (search, street routing, Google Earth) simply needs the network
});
