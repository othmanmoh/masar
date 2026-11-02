// Masar — offline edition. Runs entirely on the device: no server, no account.
import { SECTIONS, QUESTIONS, band, scoreSurvey } from './questions.js';
import { t, getLang, setLang } from './i18n.js';
import { icon, logo } from './icons.js';
import { store, newId, savePhoto, photoUrl, deletePhotos, sweepPhotos, persist, usage } from './db.js';
import { recommend } from './recs.js';

const app = document.getElementById('app');
const top = document.getElementById('top');
const drawer = document.getElementById('drawer');
let cleanup = null;
let installEvent = null;

// ---------- utilities ----------
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const lg = () => getLang();
const go = hash => { if (location.hash === hash) render(); else location.hash = hash; };
const online = () => navigator.onLine !== false;
const ls = {
  get(k, d = null) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  del(k) { try { localStorage.removeItem(k); } catch {} },
};
const surveyorName = () => ls.get('masar.offline.name', '') || '';

function toast(msg, kind = '', ms = 2600) {
  const el = document.createElement('div');
  el.className = 'toast ' + kind;
  el.textContent = msg;
  document.body.appendChild(el);
  requestAnimationFrame(() => el.classList.add('in'));
  setTimeout(() => { el.classList.remove('in'); setTimeout(() => el.remove(), 300); }, ms);
  return el;
}
const fmtDate = ts => new Intl.DateTimeFormat(lg() + '-u-nu-latn', { day: 'numeric', month: 'short', year: 'numeric' }).format(ts);
const fmtLen = m => (m >= 1000 ? (m / 1000).toFixed(2) + ' ' + t('km') : Math.round(m) + ' ' + t('m'));
const fmtBytes = b => b > 1e9 ? (b / 1e9).toFixed(1) + ' GB' : b > 1e6 ? (b / 1e6).toFixed(1) + ' MB' : Math.round(b / 1e3) + ' KB';
const scoreChip = s => `<span class="chip b-${band(s)}">${s ?? '—'}</span>`;
const earthUrl = ([lat, lng]) => `https://earth.google.com/web/@${lat},${lng},0a,400d,35y,0h,45t,0r`;
function ring(score) {
  const r = 52, c = 2 * Math.PI * r, v = score ?? 0;
  return `<svg class="ring b-${band(score)}" viewBox="0 0 120 120" aria-hidden="true">
    <circle cx="60" cy="60" r="${r}" class="track"/>
    <circle cx="60" cy="60" r="${r}" class="val" stroke-dasharray="${(c * v) / 100} ${c}" transform="rotate(-90 60 60)"/></svg>`;
}
const sectionBars = sections => `<section class="bars">${SECTIONS.map(x => {
  const v = sections[x.id];
  return `<div class="bar"><span>${x.title[lg()]}</span>
    <div class="track"><i class="b-${band(v)}" style="width:${v ?? 0}%"></i></div><b>${v ?? '—'}</b></div>`;
}).join('')}</section>`;

// Confirmation dialog. With `onOk`, errors show inside the dialog and it stays open.
function dialog({ title, body = '', ok = t('ok'), danger = false, onOk = null }) {
  return new Promise(resolve => {
    const d = document.createElement('dialog');
    d.className = 'dlg';
    d.innerHTML = `<form method="dialog"><h3>${esc(title)}</h3>${body ? `<p class="muted">${esc(body)}</p>` : ''}
      <p class="form-err" hidden></p>
      <div class="row end"><button class="btn ghost" value="cancel">${t('cancel')}</button>
      <button class="btn ${danger ? 'danger' : 'primary'}" value="ok">${esc(ok)}</button></div></form>`;
    document.body.appendChild(d);
    let result = false;
    d.querySelector('form').addEventListener('submit', async e => {
      if (e.submitter?.value !== 'ok') return;
      e.preventDefault();
      if (!onOk) { result = true; return d.close(); }
      try { result = (await onOk()) ?? true; d.close(); }
      catch (ex) { const er = d.querySelector('.form-err'); er.textContent = ex.message || String(ex); er.hidden = false; }
    });
    d.addEventListener('close', () => { d.remove(); resolve(result); });
    d.showModal();
  });
}

function lightbox(src) {
  const d = document.createElement('dialog');
  d.className = 'lightbox';
  d.innerHTML = `<img src="${esc(src)}" alt=""><button class="icon-btn" aria-label="${t('cancel')}">${icon('x')}</button>`;
  document.body.appendChild(d);
  d.onclick = () => d.close();
  d.addEventListener('close', () => d.remove());
  d.showModal();
}

// Shrink a camera photo before storing it (keeps the device from filling up).
async function compress(file, max = 1280) {
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file); });
  const k = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  URL.revokeObjectURL(img.src);
  return new Promise(res => c.toBlob(res, 'image/jpeg', 0.82));
}

// Fill <img data-pid> elements with the stored photos.
async function hydrate(root = document) {
  for (const el of $$('[data-pid]', root)) {
    if (el.dataset.ready) continue;
    el.dataset.ready = '1';
    const u = await photoUrl(el.dataset.pid);
    if (!u) { el.closest('.photo')?.classList.add('gone'); continue; }
    if (el.tagName === 'IMG') el.src = u;
  }
}

// ---------- draft ----------
const DRAFT = 'masar.offline.draft';
const loadDraft = () => ls.get(DRAFT);
const saveDraft = d => ls.set(DRAFT, d);
const draftPhotos = d => Object.values(d?.answers || {}).flatMap(a => a.photos || []);
async function discardDraft() { const d = loadDraft(); ls.del(DRAFT); if (d) await deletePhotos(draftPhotos(d)); }

// ---------- chrome ----------
function applyLang() {
  document.documentElement.lang = lg();
  document.documentElement.dir = lg() === 'ar' ? 'rtl' : 'ltr';
  document.title = t('app');
}
function renderTop(title = '') {
  top.hidden = false;
  top.innerHTML = `
    <button class="icon-btn" data-act="menu" aria-label="${t('menu')}">${icon('menu')}</button>
    <a class="brand" href="#/">${logo(26)}<span>${t('app')}</span></a>
    <span class="top-title">${esc(title)}</span>
    <span class="net-pill" ${online() ? 'hidden' : ''}>${t('offline.badge')}</span>`;
}
function renderDrawer() {
  const cur = location.hash.split('/')[1] || '';
  const link = (hash, ic, label) => `<a href="#/${hash}" class="${cur === hash ? 'on' : ''}">${icon(ic)}<span>${label}</span></a>`;
  drawer.innerHTML = `
    <div class="scrim" data-act="close"></div>
    <nav class="panel" aria-label="${t('menu')}">
      <div class="panel-head">${logo(40)}
        <div><strong>${t('app')}</strong><small>${esc(surveyorName() || t('offline.edition'))}</small></div></div>
      ${link('', 'home', t('nav.home'))}
      ${link('surveys', 'history', t('nav.surveys'))}
      ${link('settings', 'settings', t('nav.settings'))}
      <div class="panel-foot">${icon('lock')}<span>${t('settings.dataNote')}</span></div>
    </nav>`;
}
const openDrawer = () => { renderDrawer(); drawer.hidden = false; requestAnimationFrame(() => drawer.classList.add('open')); };
const closeDrawer = () => { drawer.classList.remove('open'); setTimeout(() => (drawer.hidden = true), 220); };
document.addEventListener('click', e => {
  const a = e.target.closest('[data-act]');
  if (a?.dataset.act === 'menu') openDrawer();
  if (a?.dataset.act === 'close') closeDrawer();
});
drawer.addEventListener('click', e => { if (e.target.closest('a')) closeDrawer(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !drawer.hidden) closeDrawer(); });
const netChanged = () => { const p = $('.net-pill'); if (p) p.hidden = online(); };
window.addEventListener('online', netChanged);
window.addEventListener('offline', netChanged);
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvent = e; $('#install')?.removeAttribute('hidden'); });
window.addEventListener('appinstalled', () => { installEvent = null; $('#install')?.setAttribute('hidden', ''); });

// ---------- router ----------
const views = { '': viewHome, new: viewNew, scan: viewScan, s: viewDetail, surveys: viewSurveys, settings: viewSettings };
async function render() {
  if (cleanup) { cleanup(); cleanup = null; }
  document.body.classList.remove('full');
  const [, name = '', arg] = location.hash.split('/');
  window.scrollTo(0, 0);
  try { await (views[name] || viewHome)(arg); }
  catch (e) { console.error(e); app.innerHTML = `<div class="page"><p class="empty">${esc(e.message || e)}</p></div>`; }
}
window.addEventListener('hashchange', render);

// ---------- home ----------
async function viewHome() {
  renderTop();
  const draft = loadDraft();
  const name = surveyorName().split(' ')[0];
  app.innerHTML = `<div class="page home">
    <p class="eyebrow">${fmtDate(Date.now())}</p>
    <h1>${name ? t('home.hello', { name: esc(name) }) : t('home.helloAnon')}</h1>
    <p class="muted lead">${t('home.lead')}</p>
    <a class="start" href="#/new">
      <span class="start-ic">${icon('plus')}</span>
      <span><strong>${t('home.new')}</strong><small>${t('home.newSub')}</small></span>
      <span class="road" aria-hidden="true"></span>
    </a>
    ${draft ? `<div class="resume">
      <a href="#/${Object.keys(draft.answers || {}).length || draft.step ? 'scan' : 'new'}" class="grow">${t('home.resume')} <strong>${esc(draft.street || '')}</strong></a>
      <button class="icon-btn sm" id="discard" title="${t('home.discard')}" aria-label="${t('home.discard')}">${icon('trash')}</button></div>` : ''}
    <button class="install-chip" id="install" ${installEvent ? '' : 'hidden'}>${icon('plus')} ${t('home.install')}</button>
    <div id="last"></div>
  </div>`;
  $('#discard') && ($('#discard').onclick = async () => {
    if (await dialog({ title: t('home.discard') + '؟', ok: t('delete'), danger: true })) { await discardDraft(); viewHome(); }
  });
  $('#install').onclick = promptInstall;
  const list = (await store.all('surveys')).sort((a, b) => b.createdAt - a.createdAt);
  if (list[0]) $('#last').innerHTML = `<p class="label">${t('home.last')}</p>
    <a class="row-link" href="#/s/${list[0].id}"><span><strong>${esc(list[0].street)}</strong><small>${fmtDate(list[0].createdAt)}</small></span>${scoreChip(list[0].score)}</a>`;
}

async function promptInstall() {
  if (!installEvent) return;
  installEvent.prompt();
  await installEvent.userChoice.catch(() => {});
  installEvent = null;
  $('#install')?.setAttribute('hidden', '');
}

// ---------- map: choose the street ----------
function parseCoords(q) {
  const ok = (a, b) => Math.abs(a) <= 90 && Math.abs(b) <= 180 ? [a, b] : null;
  let m = /[@=](-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/.exec(q);
  if (m) return ok(+m[1], +m[2]);
  m = /^\s*(-?\d{1,2}(?:\.\d+)?)\s*[,،\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/.exec(q);
  if (m) return ok(+m[1], +m[2]);
  const dms = [...q.matchAll(/(\d{1,3})\s*[°º]\s*(\d{1,2})\s*['′’]\s*(\d{1,2}(?:\.\d+)?)\s*(?:["″”]|'')?\s*([NSEWشجغق])/gi)];
  if (dms.length === 2) {
    const v = ([, d, mi, s, h]) => (+d + mi / 60 + s / 3600) * (/[SWجغ]/i.test(h) ? -1 : 1);
    const [a, b] = dms.map(v);
    return /[NSشج]/i.test(dms[0][4]) ? ok(a, b) : ok(b, a);
  }
  return null;
}
const thin = (path, max = 800) => path.length <= max ? path : path.filter((_, i) => i % Math.ceil(path.length / max) === 0 || i === path.length - 1);

const LAYERS = {
  sat: [
    'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}',
    'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
  ],
  streets: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
};
const tileOpts = { maxZoom: 20, maxNativeZoom: 19, crossOrigin: true };
function baseLayer(kind) {
  const ls_ = LAYERS[kind].map((u, i) => L.tileLayer(u, { ...tileOpts, attribution: i ? '' : kind === 'sat' ? 'Esri' : '© OpenStreetMap' }));
  return L.layerGroup(ls_);
}

// Download the map tiles for what is on screen (a few zoom levels deeper) so the area works with no internet.
async function saveArea(map, kind, onProgress) {
  const z0 = Math.round(map.getZoom());
  if (z0 < 14) throw new Error(t('new.saveZoom'));
  const b = map.getBounds();
  const tile = (lat, lng, z) => {
    const n = 2 ** z, r = lat * Math.PI / 180;
    return [Math.floor((lng + 180) / 360 * n), Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n)];
  };
  const urls = [];
  for (let z = Math.max(12, z0 - 2); z <= 19; z++) {
    const [x1, y1] = tile(b.getNorth(), b.getWest(), z), [x2, y2] = tile(b.getSouth(), b.getEast(), z);
    for (let x = x1; x <= x2; x++) for (let y = y1; y <= y2; y++)
      for (const u of LAYERS[kind]) urls.push(u.replace('{z}', z).replace('{x}', x).replace('{y}', y));
  }
  if (urls.length > 2500) throw new Error(t('new.tooBig'));
  let done = 0, okCount = 0;
  const worker = async () => {
    while (urls.length) {
      const u = urls.shift();
      try { const r = await fetch(u, { mode: 'cors' }); if (r.ok) okCount++; } catch {}
      onProgress(++done);
    }
  };
  const total = urls.length;
  onProgress(0, total);
  await Promise.all(Array.from({ length: 6 }, worker));
  return { ok: okCount, total };
}

function viewNew() {
  renderTop(t('new.title'));
  document.body.classList.add('full');
  const prev = loadDraft();
  const fresh = !Object.keys(prev?.answers || {}).length;
  const wps = fresh ? (prev?.waypoints || prev?.geometry || []).slice() : [];
  let path = [];
  let place = prev?.place || '';
  let snap = ls.get('masar.snap', true);
  let kind = ls.get('masar.layer', 'sat');
  let here = null;

  app.innerHTML = `
  <div class="mapwrap">
    <div id="map"></div>
    <form class="map-search" id="ms" autocomplete="off">
      ${icon('search')}<input name="q" placeholder="${t('new.search')}" enterkeyhint="search">
      <button type="button" class="icon-btn sm" id="qx" hidden aria-label="${t('new.clear')}">${icon('x')}</button>
      <div class="results" hidden></div>
    </form>
    <div class="map-tools">
      <button class="fab" id="layer" title="${t('new.layer')}" aria-label="${t('new.layer')}">${icon('layers')}</button>
      <button class="fab" id="loc" title="${t('new.locate')}" aria-label="${t('new.locate')}">${icon('locate')}</button>
      <button class="fab" id="dl" title="${t('new.saveArea')}" aria-label="${t('new.saveArea')}">${icon('download')}</button>
    </div>
    <div class="sheet">
      <div class="sheet-top">
        <p class="hint" id="hint"></p>
        <button class="chip-btn" id="here" hidden>${icon('locate')}<span></span></button>
      </div>
      <label class="field"><span>${t('new.street')}</span><input class="input" id="street" value="${esc(prev?.street || '')}" data-typed="${prev?.street ? '1' : ''}" placeholder="${t('new.streetPh')}"></label>
      <div class="sheet-row">
        <label class="switch-row"><input type="checkbox" id="snap" ${snap ? 'checked' : ''}><span class="sw"></span>${t('new.snap')}</label>
        <span class="muted" id="len"></span>
      </div>
      <div class="row">
        <button class="btn ghost sq" id="undo" title="${t('new.undo')}" aria-label="${t('new.undo')}">${icon('undo')}</button>
        <button class="btn ghost sq" id="clear" title="${t('new.clear')}" aria-label="${t('new.clear')}">${icon('trash')}</button>
        <button class="btn primary grow" id="go" disabled>${t('new.continue')}</button>
      </div>
    </div>
  </div>`;

  const map = L.map('map', { zoomControl: false }).setView(wps[0] || ls.get('masar.lastView', [31.9539, 35.9106]), wps.length ? 17 : ls.get('masar.lastZoom', 13));
  let base = baseLayer(kind).addTo(map);
  $('#layer').onclick = () => { map.removeLayer(base); kind = kind === 'sat' ? 'streets' : 'sat'; ls.set('masar.layer', kind); base = baseLayer(kind).addTo(map); };
  map.on('moveend', () => { const c = map.getCenter(); ls.set('masar.lastView', [c.lat, c.lng]); ls.set('masar.lastZoom', map.getZoom()); });

  $('#dl').onclick = async () => {
    if (!online()) return toast(t('new.needNet'), 'bad');
    const btn = $('#dl'); if (btn.classList.contains('busy')) return;
    btn.classList.add('busy');
    const tst = toast(t('new.saving', { a: 0, b: '…' }), '', 600000);
    let total = 0;
    try {
      const r = await saveArea(map, kind, (d, tot) => { if (tot) total = tot; tst.textContent = t('new.saving', { a: d, b: total }); });
      tst.remove();
      toast(r.ok === r.total ? t('new.saved') : t('new.savedPartial', { n: r.ok, b: r.total }), r.ok === r.total ? '' : 'bad', 3500);
    } catch (e) { tst.remove(); toast(e.message, 'bad', 3500); }
    btn.classList.remove('busy');
  };

  const casing = L.polyline([], { color: '#1B1F1D', weight: 9, opacity: .35, lineCap: 'round', interactive: false }).addTo(map);
  const line = L.polyline([], { color: '#F2C230', weight: 6, opacity: .95, lineCap: 'round', interactive: false }).addTo(map);
  const pins = L.layerGroup().addTo(map);
  const pinIcon = k => L.divIcon({ className: 'wp wp-' + k, iconSize: k === 'mid' ? [14, 14] : [22, 22] });
  const lengthOf = p => p.reduce((sum, q, i) => i ? sum + map.distance(p[i - 1], q) : 0, 0);

  const routeCache = new Map();
  async function leg(a, b) {
    if (!online()) return [a, b];
    const key = [a, b].flat().map(n => n.toFixed(6)).join(',');
    if (routeCache.has(key)) return routeCache.get(key);
    try {
      const r = await fetch(`https://routing.openstreetmap.de/routed-foot/route/v1/driving/${a[1]},${a[0]};${b[1]},${b[0]}?overview=full&geometries=geojson`,
        { signal: AbortSignal.timeout(8000) }).then(r => r.json());
      const coords = r.routes?.[0]?.geometry?.coordinates?.map(([x, y]) => [y, x]);
      const out = coords?.length > 1 && r.routes[0].distance < map.distance(a, b) * 3 + 60 ? coords : [a, b];
      routeCache.set(key, out);
      return out;
    } catch { return [a, b]; }
  }
  let seq = 0;
  async function rebuild() {
    const my = ++seq;
    if (wps.length < 2 || !snap) path = wps.slice();
    else {
      $('#len').textContent = t('new.routing');
      const legs = await Promise.all(wps.slice(1).map((b, i) => leg(wps[i], b)));
      if (my !== seq) return;
      path = legs.flatMap((l, i) => (i ? l.slice(1) : l));
    }
    draw();
  }
  function draw() {
    casing.setLatLngs(path); line.setLatLngs(path);
    pins.clearLayers();
    wps.forEach((p, i) => {
      const k = i === 0 ? 'start' : i === wps.length - 1 ? 'end' : 'mid';
      const m = L.marker(p, { icon: pinIcon(k), draggable: true, autoPan: true, keyboard: false }).addTo(pins);
      m.on('dragend', () => { const ll = m.getLatLng(); wps[i] = [ll.lat, ll.lng]; if (i === 0) reverse(wps[0]); rebuild(); });
      if (k === 'mid') m.on('click', () => { wps.splice(i, 1); rebuild(); });
    });
    $('#hint').textContent = wps.length === 0 ? t('new.hint0') : wps.length === 1 ? t('new.hint1') : t('new.hint2');
    const len = path.length > 1 ? t('new.length', { len: fmtLen(lengthOf(path)) }) : '';
    $('#len').textContent = len && snap && !online() ? `${len} · ${t('new.straight')}` : len;
    $('#go').disabled = !(wps.length >= 2 && $('#street').value.trim());
    const hb = $('#here');
    hb.hidden = wps.length > 0;
    $('span', hb).textContent = here ? t('new.startHere') : t('new.useLocation');
  }
  async function reverse(p) {
    if (!online()) return;
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${p[0]}&lon=${p[1]}&zoom=17&accept-language=${lg()}`).then(r => r.json());
      const a = r.address || {};
      place = [a.suburb || a.neighbourhood || a.quarter, a.city || a.town || a.village || a.state].filter(Boolean).join('، ');
      if (a.road && !$('#street').dataset.typed) { $('#street').value = a.road; draw(); }
    } catch {}
  }
  const addPoint = p => { wps.push(p); if (wps.length === 1) reverse(p); rebuild(); };
  map.on('click', e => addPoint([e.latlng.lat, e.latlng.lng]));
  $('#undo').onclick = () => { wps.pop(); rebuild(); };
  $('#clear').onclick = () => { wps.length = 0; place = ''; rebuild(); };
  $('#street').oninput = e => { e.target.dataset.typed = e.target.value.trim() ? '1' : ''; draw(); };
  $('#snap').onchange = e => { snap = e.target.checked; ls.set('masar.snap', snap); rebuild(); };

  // my location — GPS works without internet
  let watchId = null, centered = false;
  const meDot = L.marker([0, 0], { icon: L.divIcon({ className: 'me-dot', iconSize: [18, 18] }), interactive: false, keyboard: false });
  const meAcc = L.circle([0, 0], { radius: 1, color: '#2B6CB0', weight: 1, fillColor: '#2B6CB0', fillOpacity: .12, interactive: false });
  function locate(thenStart = false) {
    if (!navigator.geolocation) return toast(t('new.noLocation'), 'bad');
    if (here) { map.setView(here.latlng, Math.max(map.getZoom(), 18)); if (thenStart) addPoint(here.latlng); return; }
    $('#loc').classList.add('busy');
    centered = false;
    watchId = navigator.geolocation.watchPosition(p => {
      here = { latlng: [p.coords.latitude, p.coords.longitude], accuracy: p.coords.accuracy };
      meDot.setLatLng(here.latlng).addTo(map);
      meAcc.setLatLng(here.latlng).setRadius(here.accuracy).addTo(map);
      $('#loc').classList.remove('busy'); $('#loc').classList.add('on');
      if (!centered) {
        centered = true;
        map.setView(here.latlng, 18);
        if (here.accuracy > 60) toast(t('new.lowAccuracy', { m: Math.round(here.accuracy) }));
        if (thenStart) addPoint(here.latlng);
      }
      draw();
    }, err => { $('#loc').classList.remove('busy'); toast(t(err.code === 1 ? 'new.locationDenied' : 'new.noLocation'), 'bad'); },
    { enableHighAccuracy: true, timeout: 20000, maximumAge: 5000 });
  }
  $('#loc').onclick = () => locate(false);
  $('#here').onclick = () => locate(true);

  // search (needs internet) · coordinates (work offline)
  const form = $('#ms'), box = $('.results', form), qx = $('#qx');
  let results = [], timer = null, qseq = 0;
  const showResults = html => { box.innerHTML = html; box.hidden = false; };
  const pick = r => {
    box.hidden = true; form.q.blur();
    if (r.extent) map.fitBounds([[r.extent[3], r.extent[0]], [r.extent[1], r.extent[2]]], { padding: [40, 40], maxZoom: 18 });
    else map.setView(r.latlng, 18);
    if (r.isStreet && !$('#street').dataset.typed) { $('#street').value = r.name; draw(); }
    if (r.isCoord) addPoint(r.latlng);
  };
  async function search(q, now = false) {
    const my = ++qseq;
    const c = parseCoords(q);
    if (c) {
      results = [{ latlng: c, name: `${c[0].toFixed(6)}, ${c[1].toFixed(6)}`, sub: t('new.coords'), isCoord: true }];
      if (now) return pick(results[0]);
    } else {
      if (q.length < 2) { box.hidden = true; return; }
      if (!online()) return showResults(`<p class="muted pad">${t('new.offlineSearch')}</p>`);
      showResults(`<p class="muted pad">${t('loading')}</p>`);
      try {
        const ctr = map.getCenter();
        const r = await fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=6&lat=${ctr.lat}&lon=${ctr.lng}&lang=${lg() === 'ar' ? 'default' : 'en'}`).then(r => r.json());
        if (my !== qseq) return;
        results = (r.features || []).map(f => {
          const p = f.properties;
          return {
            latlng: [f.geometry.coordinates[1], f.geometry.coordinates[0]], extent: p.extent,
            name: p.name || p.street || '', isStreet: p.osm_key === 'highway',
            sub: [p.osm_key === 'highway' ? t('new.isStreet') : null, p.district || p.locality, p.city || p.county, p.country].filter(Boolean).join(' · '),
          };
        }).filter(x => x.name);
      } catch { if (my === qseq) showResults(`<p class="muted pad">${t('new.offlineSearch')}</p>`); return; }
      if (now && results[0]) return pick(results[0]);
    }
    showResults(results.length
      ? results.map((r, i) => `<button type="button" data-i="${i}">${r.isStreet ? icon('walk') : r.isCoord ? icon('pin') : icon('search')}
          <span><strong>${esc(r.name)}</strong><small>${esc(r.sub || '')}</small></span></button>`).join('')
      : `<p class="muted pad">${t('new.noResults')}</p>`);
    $$('button', box).forEach(b => b.onclick = () => pick(results[b.dataset.i]));
  }
  form.q.oninput = () => { qx.hidden = !form.q.value; clearTimeout(timer); timer = setTimeout(() => search(form.q.value.trim()), 350); };
  form.onsubmit = e => { e.preventDefault(); clearTimeout(timer); search(form.q.value.trim(), true); };
  qx.onclick = () => { form.q.value = ''; qx.hidden = true; box.hidden = true; form.q.focus(); };
  const hide = e => { if (!form.contains(e.target)) box.hidden = true; };
  document.addEventListener('click', hide);

  $('#go').onclick = () => {
    const geometry = thin(path.length > 1 ? path : wps);
    saveDraft({
      street: $('#street').value.trim(), place, waypoints: wps, geometry, lengthM: Math.round(lengthOf(geometry)),
      answers: fresh ? {} : prev.answers, step: 0, notes: prev?.notes || '',
      period: new Date().getHours() >= 18 || new Date().getHours() < 5 ? 'night' : 'day',
    });
    go('#/scan');
  };

  rebuild().then(() => { if (path.length > 1) map.fitBounds(L.polyline(path).getBounds(), { padding: [60, 60], maxZoom: 18 }); });
  setTimeout(() => map.invalidateSize(), 50);
  cleanup = () => { document.removeEventListener('click', hide); if (watchId != null) navigator.geolocation.clearWatch(watchId); map.remove(); };
}

// ---------- questions ----------
const MAX_PHOTOS = 6;
function viewScan() {
  const d = loadDraft();
  if (!d || !d.geometry?.length) return go('#/new');
  renderTop();
  const total = SECTIONS.length;

  const draw = () => {
    const step = Math.min(d.step || 0, total);
    const head = `
      <div class="scan-head">
        <button class="icon-btn" id="exit" aria-label="${t('scan.exit')}">${icon('x')}</button>
        <div class="grow"><strong>${esc(d.street)}</strong>
          <small>${step < total ? t('scan.step', { a: step + 1, b: total }) : t('scan.finish')}</small></div>
      </div>
      <div class="progress"><i style="width:${Math.round((step / total) * 100)}%"></i></div>`;

    if (step >= total) {
      const counts = { yes: 0, no: 0, na: 0 };
      Object.values(d.answers).forEach(a => a.v && counts[a.v]++);
      const preview = scoreSurvey(d.answers).score;
      app.innerHTML = `<div class="page scan">${head}
        <h2 class="sec-title">${t('scan.finish')}</h2>
        <div class="card tally">
          <div><b>${counts.yes}</b><span>${t('ans.yes')}</span></div>
          <div><b>${counts.no}</b><span>${t('ans.no')}</span></div>
          <div><b>${counts.na}</b><span>${t('ans.na')}</span></div>
          <div><b class="t-${band(preview)}">${preview ?? '—'}</b><span>${t('score')}</span></div>
        </div>
        <div class="field"><span>${t('scan.period')}</span>
          <div class="seg two" id="period">
            <button type="button" data-v="day" class="${d.period !== 'night' ? 'on' : ''}">${icon('sun')} ${t('period.day')}</button>
            <button type="button" data-v="night" class="${d.period === 'night' ? 'on' : ''}">${icon('moon')} ${t('period.night')}</button>
          </div></div>
        <label class="field"><span>${t('scan.notes')} <small class="muted">· ${t('optional')}</small></span>
          <textarea class="input" id="notes" rows="4" placeholder="${t('scan.notesPh')}">${esc(d.notes || '')}</textarea></label>
        <div class="scan-nav">
          <button class="btn ghost" id="back">${icon('back', 'flip')} ${t('back')}</button>
          <button class="btn primary grow" id="submit">${t('scan.submit')}</button>
        </div></div>`;
      $$('#period button').forEach(b => b.onclick = () => { d.period = b.dataset.v; saveDraft(d); $$('#period button').forEach(x => x.classList.toggle('on', x === b)); });
      $('#notes').oninput = e => { d.notes = e.target.value; saveDraft(d); };
      $('#back').onclick = () => { d.step = total - 1; saveDraft(d); draw(); window.scrollTo(0, 0); };
      $('#exit').onclick = exit;
      $('#submit').onclick = async e => {
        e.target.disabled = true;
        try {
          const answers = {};
          for (const [k, a] of Object.entries(d.answers)) if (a.v) answers[k] = { v: a.v, ...(a.photos?.length ? { photos: a.photos } : {}) };
          const { score, sections } = scoreSurvey(answers);
          const s = {
            id: newId(), street: d.street, place: d.place || '', period: d.period || 'day',
            geometry: d.geometry, waypoints: d.waypoints, lengthM: d.lengthM, answers, notes: (d.notes || '').trim(),
            score, sections, surveyor: surveyorName(), createdAt: Date.now(),
          };
          await store.put('surveys', s);
          // photos attached to questions that ended up unanswered are not kept
          const kept = new Set(Object.values(answers).flatMap(a => a.photos || []));
          await deletePhotos(draftPhotos(d).filter(p => !kept.has(p)));
          ls.del(DRAFT);
          go('#/s/' + s.id);
        } catch (err) { console.error(err); toast(t('scan.saveFailed'), 'bad'); e.target.disabled = false; }
      };
      return;
    }

    const s = SECTIONS[step];
    app.innerHTML = `<div class="page scan">${head}
      <h2 class="sec-title"><span class="sec-ic">${icon(s.icon)}</span>${s.title[lg()]}</h2>
      <ol class="qs">${s.questions.map(q => qCard(q, d)).join('')}</ol>
      <div class="scan-nav">
        ${step > 0 ? `<button class="btn ghost" id="back">${icon('back', 'flip')} ${t('back')}</button>` : ''}
        <button class="btn primary grow" id="next">${t('next')}</button>
      </div></div>`;
    $('#exit').onclick = exit;
    $('#back') && ($('#back').onclick = () => { d.step = step - 1; saveDraft(d); draw(); window.scrollTo(0, 0); });
    $('#next').onclick = () => {
      const missing = s.questions.filter(q => !d.answers[q.id]?.v);
      if (missing.length) {
        missing.forEach(q => $(`[data-q="${q.id}"]`).classList.add('missing'));
        $(`[data-q="${missing[0].id}"]`).scrollIntoView({ behavior: 'smooth', block: 'center' });
        return toast(t('scan.answerAll'), 'bad');
      }
      d.step = step + 1; saveDraft(d); draw(); window.scrollTo(0, 0);
    };
    bindQuestions(d);
    hydrate(app);
  };
  const exit = async () => { if (await dialog({ title: t('scan.exitTitle'), body: t('scan.exitBody'), ok: t('scan.exit') })) go('#/'); };
  draw();
}

function qCard(q, d) {
  const a = d.answers[q.id];
  const photos = a?.photos || [];
  const full = photos.length >= MAX_PHOTOS;
  return `<li class="q ${a?.v ? 'done' : ''}" data-q="${q.id}">
    <p class="q-text">${esc(q[lg()])}${q.evening ? ` <span class="tag">${icon('moon')} ${t('scan.evening')}</span>` : ''}</p>
    ${q.hint ? `<p class="q-hint">${esc(q.hint[lg()])}</p>` : ''}
    <div class="seg three" role="radiogroup">
      ${['yes', 'no', 'na'].map(v => `<button type="button" role="radio" aria-checked="${a?.v === v}" class="v-${v} ${a?.v === v ? 'on' : ''}" data-v="${v}">${t('ans.' + v)}</button>`).join('')}
    </div>
    ${q.photo ? `
      ${photos.length ? `<div class="photos">${photos.map((p, i) => `
        <div class="photo"><img data-pid="${esc(p)}" alt=""><button type="button" class="icon-btn sm" data-rm="${i}" aria-label="${t('remove')}">${icon('x')}</button></div>`).join('')}</div>` : ''}
      ${full ? `<p class="muted small">${t('scan.photosMax', { n: MAX_PHOTOS })}</p>` : `
      <label class="add-photo">${icon('camera')}<span>${photos.length ? t('scan.addMore') : t('scan.addPhoto')}</span>
        <small>${photos.length ? `${photos.length} / ${MAX_PHOTOS}` : t('optional')}</small>
        <input type="file" accept="image/*" multiple hidden></label>`}` : ''}
  </li>`;
}

function bindQuestions(d) {
  $$('.q').forEach(li => {
    const id = li.dataset.q;
    const q = QUESTIONS.find(x => x.id === id);
    const rebind = () => { const n = document.createElement('div'); n.innerHTML = qCard(q, d); const el = n.firstElementChild; li.replaceWith(el); bindQuestions(d); hydrate(el); };
    $$('.seg button', li).forEach(b => b.onclick = () => {
      d.answers[id] = { ...(d.answers[id] || {}), v: b.dataset.v };
      saveDraft(d);
      li.classList.add('done'); li.classList.remove('missing');
      $$('.seg button', li).forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', x === b); });
    });
    const setPhotos = list => {
      const a = { ...(d.answers[id] || {}) };
      if (list.length) a.photos = list; else delete a.photos;
      if (!a.v && !a.photos) delete d.answers[id]; else d.answers[id] = a;
      saveDraft(d);
    };
    const file = $('input[type=file]', li);
    if (file) file.onchange = async () => {
      const current = d.answers[id]?.photos || [];
      const picked = [...file.files].slice(0, MAX_PHOTOS - current.length);
      if (!picked.length) return;
      if (file.files.length > picked.length) toast(t('scan.photosMax', { n: MAX_PHOTOS }), 'bad');
      const lbl = $('.add-photo span', li);
      const added = [];
      for (const [i, f] of picked.entries()) {
        lbl.textContent = `${t('saving')} ${i + 1}/${picked.length}`;
        try { added.push(await savePhoto(await compress(f))); } catch (e) { console.error(e); toast(t('scan.saveFailed'), 'bad'); }
      }
      setPhotos([...current, ...added]);
      rebind();
    };
    $$('[data-rm]', li).forEach(b => b.onclick = async () => {
      const list = d.answers[id]?.photos || [];
      const gone = list[+b.dataset.rm];
      setPhotos(list.filter((_, i) => i !== +b.dataset.rm));
      if (gone) await deletePhotos([gone]);
      rebind();
    });
  });
}

// ---------- survey result ----------
async function viewDetail(id) {
  renderTop();
  const s = await store.get('surveys', id);
  if (!s) { app.innerHTML = `<div class="page"><p class="empty">${t('err.not_found')}</p></div>`; return; }
  const counts = { yes: 0, no: 0, na: 0 };
  Object.values(s.answers).forEach(a => counts[a.v]++);
  const rec = recommend(s, lg());

  app.innerHTML = `<div class="page detail">
    <a class="back-link" href="#/surveys">${icon('back', 'flip')} ${t('nav.surveys')}</a>
    <h1>${esc(s.street)}</h1>
    <p class="meta">${[s.place && esc(s.place), fmtDate(s.createdAt), t('period.' + s.period), s.surveyor && esc(s.surveyor)].filter(Boolean).join(' · ')}</p>

    <section class="card score-card">
      <div class="ring-wrap">${ring(s.score)}<b>${s.score ?? '—'}</b></div>
      <div><p class="band t-${band(s.score)}">${t('band.' + band(s.score))}</p>
        <p class="muted small">${t('detail.counts', { y: counts.yes, n: counts.no, na: counts.na })}</p></div>
    </section>

    ${sectionBars(s.sections)}
    <div id="mini" class="mini-map"></div>

    <section id="recs">
      <h2 class="h2">${t('recs.title')}</h2>
      ${rec.summary ? `<p class="summary">${esc(rec.summary)}</p>` : ''}
      ${rec.interventions.length ? `<ol class="recs">${rec.interventions.map((r, i) => `
        <li class="card rec"><span class="num">${i + 1}</span>
          <div><h3>${esc(r.title)}</h3><p>${esc(r.action)}</p>
            <p class="rec-meta"><span class="tag cost-${r.cost}">${t('cost.' + r.cost)}</span><span class="addr">${esc(r.addresses)}</span></p></div>
        </li>`).join('')}</ol>` : `<p class="muted">${t('recs.none')}</p>`}
      ${rec.partners.length ? `<details class="partners"><summary>${t('recs.partners')} <small class="muted">· ${t('optional')}</small></summary>
        <ul>${rec.partners.map(p => `<li><strong>${esc(p.name)}</strong><span>${esc(p.role)}</span></li>`).join('')}</ul></details>` : ''}
    </section>

    <details class="answers">
      <summary>${t('detail.answers')}</summary>
      ${SECTIONS.map(x => `<h4>${x.title[lg()]}</h4><ul>${x.questions.map(q => {
        const a = s.answers[q.id];
        return `<li><span>${esc(q[lg()])}</span><span class="ans a-${a?.v || 'none'}">${a ? t('ans.' + a.v) : '—'}</span>
          ${a?.photos?.length ? `<div class="ans-photos">${a.photos.map(p => `<img data-pid="${esc(p)}" alt="" class="zoomable">`).join('')}</div>` : ''}</li>`;
      }).join('')}</ul>`).join('')}
      ${s.notes ? `<h4>${t('scan.notes')}</h4><p class="notes">${esc(s.notes)}</p>` : ''}
    </details>

    <div class="actions">
      <a class="btn ghost" href="${earthUrl(s.geometry[0])}" target="_blank" rel="noopener">${icon('earth')} Google Earth</a>
      <button class="btn ghost danger-text" id="del">${icon('trash')} ${t('delete')}</button>
      <a class="btn primary" href="#/">${icon('home')} ${t('detail.home')}</a>
    </div>
  </div>`;

  hydrate(app);
  $('.answers').addEventListener('click', e => { const img = e.target.closest('img.zoomable'); if (img?.src) lightbox(img.src); });

  const m = L.map('mini', { zoomControl: false, attributionControl: false, dragging: false, scrollWheelZoom: false, doubleClickZoom: false, touchZoom: false, keyboard: false, boxZoom: false });
  L.tileLayer(LAYERS.sat[0], { ...tileOpts }).addTo(m);
  const pl = L.polyline(s.geometry, { color: '#F2C230', weight: 5 }).addTo(m);
  s.geometry.length > 1 ? m.fitBounds(pl.getBounds(), { padding: [24, 24] }) : m.setView(s.geometry[0], 17);
  cleanup = () => m.remove();

  $('#del').onclick = async () => {
    if (!await dialog({ title: t('detail.delTitle'), body: t('detail.delBody'), ok: t('delete'), danger: true })) return;
    await store.del('surveys', s.id);
    await deletePhotos(Object.values(s.answers).flatMap(a => a.photos || []));
    toast(t('deleted')); go('#/surveys');
  };
}

// ---------- past surveys ----------
async function viewSurveys() {
  renderTop(t('nav.surveys'));
  const list = await store.all('surveys');
  const coll = new Intl.Collator(lg());
  app.innerHTML = `<div class="page"><h1 class="h1">${t('nav.surveys')}</h1>
    ${list.length ? `<ul class="list">${list.sort((a, b) => coll.compare(a.street, b.street)).map(s => `
      <li><a class="row-link" href="#/s/${s.id}">
        <span><strong>${esc(s.street)}</strong><small>${[s.place && esc(s.place), fmtDate(s.createdAt)].filter(Boolean).join(' · ')}</small></span>
        ${scoreChip(s.score)}</a></li>`).join('')}</ul>`
    : `<div class="empty-state">${icon('history')}<p>${t('surveys.empty')}</p><a class="btn primary" href="#/new">${t('home.new')}</a></div>`}
  </div>`;
}

// ---------- settings: language, name, backup ----------
const blobToB64 = b => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(b); });
const b64ToBlob = (b64, type = 'image/jpeg') => { const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new Blob([u], { type }); };
function download(name, blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
// yyyy-mm-dd in the device's own time zone (toISOString would give the UTC date)
const ymd = ts => { const d = new Date(ts); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const stamp = () => ymd(Date.now());

async function exportBackup() {
  const surveys = await store.all('surveys');
  const photos = [];
  for (const p of await store.all('photos')) photos.push({ id: p.id, type: p.blob.type, data: await blobToB64(p.blob) });
  download(`masar-backup-${stamp()}.json`, new Blob([JSON.stringify({ app: 'masar-offline', version: 1, exportedAt: Date.now(), surveys, photos })], { type: 'application/json' }));
}
async function importBackup(file) {
  const data = JSON.parse(await file.text());
  if (data?.app !== 'masar-offline' || !Array.isArray(data.surveys)) throw new Error(t('settings.badFile'));
  const have = new Set(await store.keys('surveys'));
  const havePhotos = new Set(await store.keys('photos'));
  for (const p of data.photos || []) if (!havePhotos.has(p.id)) await store.put('photos', { id: p.id, blob: b64ToBlob(p.data, p.type), createdAt: Date.now() });
  let n = 0;
  for (const s of data.surveys) if (s?.id && !have.has(s.id)) { await store.put('surveys', s); n++; }
  return n;
}
async function exportCsv() {
  const L_ = lg();
  const surveys = (await store.all('surveys')).sort((a, b) => a.createdAt - b.createdAt);
  const cell = v => { const s = String(v ?? ''); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const head = [t('csv.street'), t('csv.place'), t('csv.date'), t('scan.period'), t('csv.surveyor'), t('score'), t('csv.band'),
    ...SECTIONS.map(s => s.title[L_]), ...QUESTIONS.map(q => `${q.id} ${q[L_]}`), t('scan.notes'), t('csv.lat'), t('csv.lng'), t('csv.length')];
  const rows = surveys.map(s => [
    s.street, s.place, ymd(s.createdAt), t('period.' + s.period), s.surveyor, s.score ?? '', t('band.' + band(s.score)),
    ...SECTIONS.map(x => s.sections[x.id] ?? ''), ...QUESTIONS.map(q => s.answers[q.id] ? t('ans.' + s.answers[q.id].v) : ''),
    s.notes, s.geometry[0]?.[0], s.geometry[0]?.[1], s.lengthM ?? '',
  ]);
  const csv = '﻿' + [head, ...rows].map(r => r.map(cell).join(',')).join('\r\n'); // BOM so Excel shows Arabic correctly
  download(`masar-surveys-${stamp()}.csv`, new Blob([csv], { type: 'text/csv;charset=utf-8' }));
}

async function viewSettings() {
  renderTop(t('nav.settings'));
  const [count, est] = [(await store.keys('surveys')).length, await usage()];
  app.innerHTML = `<div class="page narrow">
    <h1 class="h1">${t('nav.settings')}</h1>
    <div class="card settings">
      <div class="set-row"><span>${icon('globe')} ${t('settings.lang')}</span>
        <div class="seg two compact" id="lang">
          <button data-v="ar" class="${lg() === 'ar' ? 'on' : ''}">العربية</button>
          <button data-v="en" class="${lg() === 'en' ? 'on' : ''}">English</button>
        </div></div>
      <label class="set-row stack-row"><span>${icon('user')} ${t('settings.name')}</span>
        <input class="input" id="name" value="${esc(surveyorName())}" placeholder="${t('settings.namePh')}" maxlength="60"></label>
      <button class="set-row" id="install" ${installEvent ? '' : 'hidden'}><span>${icon('plus')} ${t('settings.install')}</span>${icon('chev', 'flip')}</button>
    </div>

    <h2 class="h3 group-title">${t('settings.data')}</h2>
    <p class="muted small">${t('settings.dataNote')} ${t('settings.count', { n: count })}${est?.usage ? ' · ' + t('settings.storage', { used: fmtBytes(est.usage) }) : ''}</p>
    <div class="card settings">
      <button class="set-row" id="csv"><span>${icon('download')} ${t('settings.csv')}</span>${icon('chev', 'flip')}</button>
      <button class="set-row" id="backup"><span>${icon('download')} ${t('settings.backup')}</span>${icon('chev', 'flip')}</button>
      <label class="set-row" id="restore"><span>${icon('upload')} ${t('settings.restore')}</span>${icon('chev', 'flip')}
        <input type="file" accept="application/json,.json" hidden></label>
      <button class="set-row danger-text" id="wipe"><span>${icon('trash')} ${t('settings.wipe')}</span>${icon('chev', 'flip')}</button>
    </div></div>`;

  $$('#lang button').forEach(b => b.onclick = () => { setLang(b.dataset.v); applyLang(); viewSettings(); });
  $('#name').onchange = e => { ls.set('masar.offline.name', e.target.value.trim()); toast(t('saved')); };
  $('#install').onclick = promptInstall;
  $('#csv').onclick = () => count ? exportCsv() : toast(t('surveys.empty'), 'bad');
  $('#backup').onclick = async () => { const tt = toast(t('loading'), '', 60000); try { await exportBackup(); } finally { tt.remove(); } };
  $('#restore input').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    try { const n = await importBackup(f); toast(t('settings.restored', { n })); viewSettings(); }
    catch (err) { toast(err.message || t('settings.badFile'), 'bad'); }
    e.target.value = '';
  };
  $('#wipe').onclick = async () => {
    if (!await dialog({ title: t('settings.wipeTitle'), body: t('settings.wipeBody'), ok: t('settings.wipe'), danger: true })) return;
    await store.clear('surveys'); await store.clear('photos'); ls.del(DRAFT);
    toast(t('settings.wiped')); viewSettings();
  };
}

// ---------- boot ----------
applyLang();
render();
persist();
sweepPhotos(draftPhotos(loadDraft())).catch(() => {});
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(e => console.warn('service worker:', e));
}
