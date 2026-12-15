import { SECTIONS, QUESTIONS, ROLES, JOIN_ROLES, band, scoreSurvey } from './questions.js';
import { t, getLang, setLang } from './i18n.js';
import { icon, logo } from './icons.js';

const app = document.getElementById('app');
const top = document.getElementById('top');
const drawer = document.getElementById('drawer');
let me = null;
let cleanup = null;

// ---------- utilities ----------
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const lg = () => getLang();
const go = hash => { if (location.hash === hash) render(); else location.hash = hash; };

async function api(method, url, body) {
  const res = await fetch(url, {
    method, credentials: 'same-origin',
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && data.error === 'unauthorized') { me = null; go('#/login'); }
  if (!res.ok) { const err = new Error(data.error || 'server_error'); err.data = data; throw err; }
  return data;
}
function errText(e) {
  const d = e.data || {};
  if (e.message === 'too_many_attempts') return t('err.too_many_attempts', { m: Math.max(1, Math.ceil((d.retryAfter || 60) / 60)) });
  const base = t('err.' + e.message) !== 'err.' + e.message ? t('err.' + e.message) : t('err.server_error');
  // warn when only a couple of tries are left before the lock
  if (['bad_login', 'bad_password'].includes(e.message) && Number.isFinite(d.left) && d.left > 0 && d.left <= 2) return `${base} — ${t('err.attemptsLeft', { n: d.left })}`;
  return base;
}

function toast(msg, kind = '') {
  const el = document.createElement('div');
  el.className = 'toast ' + kind;
  el.textContent = msg;
  document.body.appendChild(el);
  requestAnimationFrame(() => el.classList.add('in'));
  setTimeout(() => { el.classList.remove('in'); setTimeout(() => el.remove(), 300); }, 2600);
}

function fmtDate(ts) {
  return new Intl.DateTimeFormat(lg() + '-u-nu-latn', { day: 'numeric', month: 'short', year: 'numeric' }).format(ts);
}
const fmtLen = m => (m >= 1000 ? (m / 1000).toFixed(2) + ' ' + t('km') : Math.round(m) + ' ' + t('m'));
const initials = name => esc(String(name || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join(''));
const avatar = (u, size = 40) => u?.avatar
  ? `<img class="avatar" style="--s:${size}px" src="${esc(u.avatar)}" alt="">`
  : `<span class="avatar" style="--s:${size}px">${initials(u?.name)}</span>`;
const scoreChip = s => `<span class="chip b-${band(s)}">${s ?? '—'}</span>`;
function ring(score) {
  const r = 52, c = 2 * Math.PI * r, v = score ?? 0;
  return `<svg class="ring b-${band(score)}" viewBox="0 0 120 120" aria-hidden="true">
    <circle cx="60" cy="60" r="${r}" class="track"/>
    <circle cx="60" cy="60" r="${r}" class="val" stroke-dasharray="${(c * v) / 100} ${c}" transform="rotate(-90 60 60)"/>
  </svg>`;
}
const sectionBars = sections => `<section class="bars">${SECTIONS.map(x => {
  const v = sections[x.id];
  return `<div class="bar"><span>${x.title[lg()]}</span>
    ${v == null ? `<div class="track nodata"><small>${t('detail.noData')}</small></div>`
      : `<div class="track"><i class="b-${band(v)}" style="width:${v === 0 ? 3 : v}%"></i></div>`}<b>${v ?? '—'}</b></div>`;
}).join('')}</section>`;
const earthUrl = ([lat, lng]) => `https://earth.google.com/web/@${lat},${lng},0a,400d,35y,0h,45t,0r`;

// Confirmation dialog. With `onOk`, the action runs inside the dialog: if it throws,
// the error is shown under the input and the dialog stays open so the user can try again.
function dialog({ title, body = '', ok = t('ok'), danger = false, input = null, onOk = null }) {
  return new Promise(resolve => {
    const d = document.createElement('dialog');
    d.className = 'dlg';
    d.innerHTML = `<form method="dialog">
      <h3>${esc(title)}</h3>${body ? `<p class="muted">${esc(body)}</p>` : ''}
      ${input ? `<input class="input" name="v" type="${input.type || 'text'}" placeholder="${esc(input.placeholder || '')}" dir="${input.type === 'password' ? 'ltr' : 'auto'}" required>` : ''}
      <p class="form-err" hidden></p>
      <div class="row end"><button class="btn ghost" value="cancel" formnovalidate>${t('cancel')}</button>
      <button class="btn ${danger ? 'danger' : 'primary'}" value="ok">${esc(ok)}</button></div></form>`;
    document.body.appendChild(d);
    let result = false;
    const field = d.querySelector('input'), err = d.querySelector('.form-err'), okBtn = d.querySelector('button[value=ok]');
    if (field) field.oninput = () => { err.hidden = true; field.classList.remove('bad'); };
    d.querySelector('form').addEventListener('submit', async e => {
      if (e.submitter?.value !== 'ok') return; // cancel closes normally
      e.preventDefault();
      const v = field ? field.value : true;
      if (field && !v) return field.focus();
      if (!onOk) { result = v; return d.close(); }
      okBtn.disabled = true;
      try { result = (await onOk(v)) ?? v; d.close(); }
      catch (ex) {
        err.textContent = errText(ex); err.hidden = false; okBtn.disabled = false;
        if (field) { field.classList.add('bad'); field.select(); }
      }
    });
    d.addEventListener('close', () => { d.remove(); resolve(result); });
    d.showModal();
  });
}

// Resize an image file in the browser and upload it. Returns the stored URL.
async function uploadImage(file, max = 1280) {
  const img = await new Promise((res, rej) => {
    const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file);
  });
  const k = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  URL.revokeObjectURL(img.src);
  return (await api('POST', '/api/upload', { data: c.toDataURL('image/jpeg', 0.82) })).url;
}

// Two ways to add photos: the camera directly (`capture`; some phones offer no camera without it),
// or the gallery / files (several at once). Desktop browsers ignore `capture`.
const addPhotoButtons = () => `<div class="add-photos">
  <label class="add-photo">${icon('camera')}<span>${t('photo.camera')}</span><input type="file" accept="image/*" capture="environment" hidden></label>
  <label class="add-photo">${icon('image')}<span>${t('photo.gallery')}</span><input type="file" accept="image/*" multiple hidden></label>
</div>`;

// ---------- draft (survey in progress) ----------
const draftKey = () => 'masar.draft.' + (me?.id ?? 0);
function loadDraft() { try { return JSON.parse(localStorage.getItem(draftKey())); } catch { return null; } }
function saveDraft(d) { try { localStorage.setItem(draftKey(), JSON.stringify(d)); } catch {} }
function clearDraft() { try { localStorage.removeItem(draftKey()); } catch {} }

// Server features (is Gemini configured?), fetched once.
let cfg = null;
async function config() {
  if (!cfg) cfg = await api('GET', '/api/config').catch(() => ({ ai: false }));
  return cfg;
}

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
    <span class="top-title">${esc(title)}</span>`;
}

function renderDrawer() {
  const cur = (location.hash.split('/')[1] || '');
  const link = (hash, ic, label) =>
    `<a href="#/${hash}" class="${cur === hash ? 'on' : ''}">${icon(ic)}<span>${label}</span></a>`;
  drawer.innerHTML = `
    <div class="scrim" data-act="close"></div>
    <nav class="panel" aria-label="${t('menu')}">
      <div class="panel-head">
        ${avatar(me, 44)}
        <div><strong>${esc(me?.name)}</strong>
        <small>${me?.team ? esc(t('role.' + me.team.role)) + ' · ' + esc(me.team.name) : esc(me?.email)}</small></div>
      </div>
      ${link('', 'home', t('nav.home'))}
      ${link('surveys', 'history', t('nav.surveys'))}
      ${link('map', 'pin', t('nav.map'))}
      ${link('team', 'users', t('nav.team'))}
      ${link('profile', 'user', t('nav.profile'))}
      ${link('settings', 'settings', t('nav.settings'))}
      ${link('about', 'info', t('nav.about'))}
      <div class="panel-foot">${logo(18)}<span>${t('tagline')}</span></div>
    </nav>`;
}
const openDrawer = () => { renderDrawer(); drawer.hidden = false; requestAnimationFrame(() => drawer.classList.add('open')); };
const closeDrawer = () => { drawer.classList.remove('open'); setTimeout(() => (drawer.hidden = true), 220); };

document.addEventListener('click', e => {
  const a = e.target.closest('[data-act]');
  if (!a) return;
  if (a.dataset.act === 'menu') openDrawer();
  if (a.dataset.act === 'close') closeDrawer();
});
drawer.addEventListener('click', e => { if (e.target.closest('a')) closeDrawer(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !drawer.hidden) closeDrawer(); });

// ---------- router ----------
const views = { '': viewHome, login: viewLogin, new: viewNew, scan: viewScan, s: viewDetail, street: viewStreet, surveys: viewSurveys, map: viewMap, team: viewTeam, profile: viewProfile, settings: viewSettings, about: viewAbout };

async function render() {
  if (cleanup) { cleanup(); cleanup = null; }
  document.body.classList.remove('full');
  const [, name = '', arg] = location.hash.split('/');
  if (!me && name !== 'login') return go('#/login');
  if (me && name === 'login') return go('#/');
  const view = views[name] || viewHome;
  window.scrollTo(0, 0);
  try { await view(arg); } catch (e) { console.error(e); app.innerHTML = `<div class="page"><p class="empty">${errText(e)}</p></div>`; }
}
window.addEventListener('hashchange', render);

// ---------- login ----------
// 6-digit code box with a 60-second resend timer. onDone(code, fields) must throw on a wrong code.
// `extra` adds more fields under the code (then the form no longer submits itself on the 6th digit).
function codeForm({ title, lead, onDone, onResend, onBack, backText, extra = '', okText = t('verify.go') }) {
  return {
    html: `<form class="card auth-card" id="cf" novalidate>
      <h2>${title}</h2>
      <p class="muted small">${lead}</p>
      <input class="input code-input" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" dir="ltr" placeholder="••••••" required>
      ${extra}
      <p class="form-err" id="cerr" hidden></p>
      <button class="btn primary block">${okText}</button>
      <div class="code-links">
        <button type="button" class="link small" id="resend"></button>
        ${onBack ? `<button type="button" class="link small muted-link" id="cback">${backText}</button>` : ''}
      </div>
    </form>`,
    bind() {
      const input = $('#cf [name=code]');
      input.focus();
      input.oninput = () => {
        input.value = input.value.replace(/\D/g, '').slice(0, 6);
        if (input.value.length === 6) extra ? $('#cf input:not([name=code])')?.focus() : $('#cf').requestSubmit();
      };
      let left = 60, timer;
      const tick = () => {
        const b = $('#resend'); if (!b) return clearInterval(timer);
        b.disabled = left > 0;
        b.textContent = left > 0 ? t('verify.resendIn', { s: left }) : t('verify.resend');
        left--;
      };
      tick(); timer = setInterval(tick, 1000);
      $('#resend').onclick = async () => {
        try { await onResend(); toast(t('verify.sent')); left = 60; tick(); }
        catch (e) { toast(errText(e), 'bad'); }
      };
      $('#cback') && ($('#cback').onclick = () => { clearInterval(timer); onBack(); });
      $('#cf').onsubmit = async e => {
        e.preventDefault();
        if (input.value.length !== 6) return input.focus();
        const btn = $('#cf button.primary'); btn.disabled = true;
        try { await onDone(input.value, Object.fromEntries(new FormData($('#cf')))); clearInterval(timer); }
        catch (err) { const el = $('#cerr'); el.textContent = errText(err); el.hidden = false; btn.disabled = false; input.select(); }
      };
    },
  };
}

function viewLogin() {
  top.hidden = true;
  let mode = 'login', pendingEmail = '';
  const draw = () => {
    if (mode === 'verify') {
      const cf = codeForm({
        title: t('verify.title'),
        lead: t('verify.lead', { email: `<b dir="ltr">${esc(pendingEmail)}</b>` }),
        onDone: async code => {
          me = await api('POST', '/api/auth/verify', { email: pendingEmail, code });
          setLang(me.lang); applyLang(); go('#/');
        },
        onResend: () => api('POST', '/api/auth/resend', { email: pendingEmail }),
        onBack: () => { mode = 'login'; draw(); }, backText: t('verify.back'),
      });
      app.innerHTML = `<div class="auth"><div class="auth-brand">${logo(44)}<h1>${t('app')}</h1></div>${cf.html}</div>`;
      cf.bind();
      return;
    }
    if (mode === 'forgot') {
      app.innerHTML = `<div class="auth"><div class="auth-brand">${logo(44)}<h1>${t('app')}</h1></div>
        <form class="card auth-card" id="ff" novalidate>
          <h2>${t('forgot.title')}</h2>
          <p class="muted small">${t('forgot.lead')}</p>
          <label class="field"><span>${t('email')}</span><input class="input" name="email" type="email" dir="ltr" autocomplete="email" value="${esc(pendingEmail)}" required></label>
          <p class="form-err" id="ferr" hidden></p>
          <button class="btn primary block">${t('forgot.send')}</button>
          <p class="switch"><button type="button" class="link" id="fback">${t('verify.back')}</button></p>
        </form></div>`;
      $('#ff [name=email]').focus();
      $('#fback').onclick = () => { mode = 'login'; draw(); };
      $('#ff').onsubmit = async e => {
        e.preventDefault();
        const email = e.target.email.value.trim().toLowerCase();
        const btn = $('#ff button.primary'); btn.disabled = true;
        try { await api('POST', '/api/auth/forgot', { email }); pendingEmail = email; mode = 'reset'; draw(); }
        catch (err) { const el = $('#ferr'); el.textContent = errText(err); el.hidden = false; btn.disabled = false; }
      };
      return;
    }
    if (mode === 'reset') {
      const cf = codeForm({
        title: t('forgot.resetTitle'),
        lead: t('forgot.resetLead', { email: `<b dir="ltr">${esc(pendingEmail)}</b>` }),
        extra: `<label class="field"><span>${t('profile.new')}</span>
          <input class="input" name="password" type="password" dir="ltr" autocomplete="new-password" minlength="6" required></label>`,
        okText: t('forgot.save'),
        onDone: async (code, f) => {
          me = await api('POST', '/api/auth/reset', { email: pendingEmail, code, password: f.password });
          setLang(me.lang); applyLang(); toast(t('forgot.done')); go('#/');
        },
        onResend: () => api('POST', '/api/auth/forgot', { email: pendingEmail }),
        onBack: () => { mode = 'login'; draw(); }, backText: t('verify.back'),
      });
      app.innerHTML = `<div class="auth"><div class="auth-brand">${logo(44)}<h1>${t('app')}</h1></div>${cf.html}</div>`;
      cf.bind();
      return;
    }
    app.innerHTML = `
    <div class="auth">
      <div class="auth-brand">${logo(44)}<h1>${t('app')}</h1><p>${t('tagline')}</p></div>
      <form class="card auth-card" id="f" novalidate>
        <h2>${mode === 'login' ? t('login.title') : t('register.title')}</h2>
        ${mode === 'register' ? `<label class="field"><span>${t('name')}</span><input class="input" name="name" autocomplete="name" required></label>` : ''}
        <label class="field"><span>${t('email')}</span><input class="input" name="email" type="email" dir="ltr" autocomplete="email" required></label>
        <label class="field"><span>${t('password')}</span><input class="input" name="password" type="password" dir="ltr" autocomplete="${mode === 'login' ? 'current-password' : 'new-password'}" required></label>
        ${mode === 'login' ? `<button type="button" class="link small forgot-link" id="forgot">${t('forgot.link')}</button>` : ''}
        <p class="form-err" id="err" hidden></p>
        <button class="btn primary block">${mode === 'login' ? t('login.go') : t('register.go')}</button>
        <p class="switch">${mode === 'login' ? t('login.noAccount') : t('register.haveAccount')}
          <button type="button" class="link" id="sw">${mode === 'login' ? t('register.title') : t('login.title')}</button></p>
      </form>
      <button class="lang-mini" id="lg">${icon('globe')} ${lg() === 'ar' ? 'English' : 'العربية'}</button>
    </div>`;
    $('#sw').onclick = () => { mode = mode === 'login' ? 'register' : 'login'; draw(); };
    $('#forgot') && ($('#forgot').onclick = () => { pendingEmail = $('#f [name=email]').value.trim().toLowerCase(); mode = 'forgot'; draw(); });
    $('#lg').onclick = () => { setLang(lg() === 'ar' ? 'en' : 'ar'); applyLang(); draw(); };
    $('#f').onsubmit = async e => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(e.target));
      const btn = e.target.querySelector('button.primary');
      btn.disabled = true;
      try {
        const res = await api('POST', mode === 'login' ? '/api/auth/login' : '/api/auth/register', { ...f, lang: lg() });
        if (res.verify) { pendingEmail = res.email; mode = 'verify'; return draw(); }
        me = res; setLang(me.lang); applyLang();
        go('#/');
      } catch (err) {
        if (err.message === 'not_verified') { pendingEmail = f.email.trim().toLowerCase(); mode = 'verify'; return draw(); }
        const el = $('#err'); el.textContent = errText(err); el.hidden = false; btn.disabled = false;
      }
    };
  };
  draw();
}

// ---------- home ----------
async function viewHome() {
  renderTop();
  const draft = loadDraft();
  app.innerHTML = `<div class="page home">
    <p class="eyebrow">${fmtDate(Date.now())}</p>
    <h1>${t('home.hello', { name: esc(me.name.split(' ')[0]) })}</h1>
    <p class="muted lead">${t('home.lead')}</p>
    <a class="start" href="#/new">
      <span class="start-ic">${icon('plus')}</span>
      <span><strong>${t('home.new')}</strong><small>${t('home.newSub')}</small></span>
      <span class="road" aria-hidden="true"></span>
    </a>
    ${draft ? `<div class="resume">
      <a class="grow" href="#/${draft.answers && Object.keys(draft.answers).length || draft.step || draft.method ? 'scan' : 'new'}">
        <span>${t('home.resume')} <strong>${esc(draft.street || '')}</strong></span>${icon('chev', 'flip')}</a>
      <button class="icon-btn sm discard" id="discard" title="${t('home.discard')}" aria-label="${t('home.discard')}">${icon('trash')}</button>
    </div>` : ''}
    <div id="last"></div>
    <footer class="home-foot">
      <p class="by">${logo(18)}<span>${t('about.byShort')} <strong dir="ltr">${esc(DEVELOPER.name)}</strong></span></p>
      <nav aria-label="${t('nav.about')}">
        <a href="${contactHref()}">${icon('mail')}<span>${t('about.contactShort')}</span></a>
        <a href="${feedbackHref()}">${icon('chat')}<span>${t('about.feedback')}</span></a>
        <a href="#/about">${icon('info')}<span>${t('nav.about')}</span></a>
      </nav>
    </footer>
  </div>`;
  $('#discard') && ($('#discard').onclick = async () => {
    if (!await dialog({ title: t('home.discardTitle'), body: t('home.discardBody'), ok: t('delete'), danger: true })) return;
    clearDraft();
    toast(t('home.discarded'));
    viewHome();
  });
  const list = await api('GET', '/api/surveys').catch(() => []);
  if (list[0]) $('#last').innerHTML = `
    <p class="label">${t('home.last')}</p>
    <a class="row-link" href="#/s/${list[0].id}">
      <span><strong>${esc(list[0].street)}</strong><small>${fmtDate(list[0].createdAt)}</small></span>${scoreChip(list[0].score)}
    </a>`;
}

// ---------- new survey: map ----------
// "31.94, 35.92" · "31° 56' 22.97" N 35° 55' 33.01" E" · Google Maps links (…@31.94,35.92… or ?q=31.94,35.92)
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

// Simplify a long path so it stays light to store (keeps first and last point).
const thin = (path, max = 800) => path.length <= max ? path : path.filter((_, i) => i % Math.ceil(path.length / max) === 0 || i === path.length - 1);

function viewNew() {
  renderTop(t('new.title'));
  document.body.classList.add('full');
  const prev = loadDraft();
  const fresh = !Object.keys(prev?.answers || {}).length;
  const wps = fresh ? (prev?.waypoints || prev?.geometry || []).slice() : []; // points the user placed
  let path = [];                                                             // the line actually drawn (follows the street)
  let place = prev?.place || '';
  let snap = (() => { try { return localStorage.getItem('masar.snap') !== '0'; } catch { return true; } })();
  let here = null; // { latlng, accuracy }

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
        <a class="btn ghost sq" id="earth" target="_blank" rel="noopener" title="Google Earth" aria-label="Google Earth" hidden>${icon('earth')}</a>
        <button class="btn primary grow" id="go" disabled>${t('new.continue')}</button>
      </div>
    </div>
  </div>`;

  const map = L.map('map', { zoomControl: false, attributionControl: true }).setView(wps[0] || [31.9539, 35.9106], wps.length ? 17 : 13);
  const sat = L.layerGroup([
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 20, maxNativeZoom: 19, attribution: 'Esri' }),
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}', { maxZoom: 20, maxNativeZoom: 19 }),
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', { maxZoom: 20, maxNativeZoom: 19 }),
  ]);
  const streets = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 20, maxNativeZoom: 19, attribution: '© OpenStreetMap' });
  let satOn = true;
  sat.addTo(map);
  $('#layer').onclick = () => { satOn = !satOn; if (satOn) { map.removeLayer(streets); sat.addTo(map); } else { map.removeLayer(sat); streets.addTo(map); } };

  // ----- drawing -----
  const casing = L.polyline([], { color: '#1B1F1D', weight: 9, opacity: .35, lineCap: 'round', interactive: false }).addTo(map);
  const line = L.polyline([], { color: '#F2C230', weight: 6, opacity: .95, lineCap: 'round', interactive: false }).addTo(map);
  const pins = L.layerGroup().addTo(map);
  const pinIcon = kind => L.divIcon({ className: 'wp wp-' + kind, iconSize: kind === 'mid' ? [14, 14] : [22, 22] });
  const lengthOf = p => p.reduce((sum, q, i) => i ? sum + map.distance(p[i - 1], q) : 0, 0);

  // Walking route between two points along real streets; falls back to a straight line.
  const routeCache = new Map();
  async function leg(a, b) {
    const key = [a, b].flat().map(n => n.toFixed(6)).join(',');
    if (routeCache.has(key)) return routeCache.get(key);
    try {
      const r = await fetch(`https://routing.openstreetmap.de/routed-foot/route/v1/driving/${a[1]},${a[0]};${b[1]},${b[0]}?overview=full&geometries=geojson`,
        { signal: AbortSignal.timeout(8000) }).then(r => r.json());
      const coords = r.routes?.[0]?.geometry?.coordinates?.map(([x, y]) => [y, x]);
      // A detour much longer than the straight distance means the points are on different streets: keep it straight.
      const straight = map.distance(a, b);
      const out = coords?.length > 1 && r.routes[0].distance < straight * 3 + 60 ? coords : [a, b];
      routeCache.set(key, out);
      return out;
    } catch { return [a, b]; }
  }

  let seq = 0;
  async function rebuild() {
    const my = ++seq;
    if (wps.length < 2) path = wps.slice();
    else if (!snap) path = wps.slice();
    else {
      $('#len').textContent = t('new.routing');
      const legs = await Promise.all(wps.slice(1).map((b, i) => leg(wps[i], b)));
      if (my !== seq) return; // a newer change arrived meanwhile
      path = legs.flatMap((l, i) => (i ? l.slice(1) : l));
    }
    draw();
  }

  function draw() {
    casing.setLatLngs(path); line.setLatLngs(path);
    pins.clearLayers();
    wps.forEach((p, i) => {
      const kind = i === 0 ? 'start' : i === wps.length - 1 ? 'end' : 'mid';
      const m = L.marker(p, { icon: pinIcon(kind), draggable: true, autoPan: true, keyboard: false }).addTo(pins);
      m.on('dragend', () => { const ll = m.getLatLng(); wps[i] = [ll.lat, ll.lng]; if (i === 0) reverse(wps[0], true); rebuild(); });
      if (kind === 'mid') m.on('click', () => { wps.splice(i, 1); rebuild(); }); // tap a middle point to remove it
    });
    $('#hint').textContent = wps.length === 0 ? t('new.hint0') : wps.length === 1 ? t('new.hint1') : t('new.hint2');
    $('#len').textContent = path.length > 1 ? t('new.length', { len: fmtLen(lengthOf(path)) }) : '';
    const e = $('#earth');
    if (wps.length) { e.href = earthUrl(wps[0]); e.hidden = false; } else e.hidden = true;
    $('#go').disabled = !(wps.length >= 2 && $('#street').value.trim());
    const hb = $('#here');
    hb.hidden = wps.length > 0;
    $('span', hb).textContent = here ? t('new.startHere') : t('new.useLocation');
  }

  async function reverse(p, force = false) {
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${p[0]}&lon=${p[1]}&zoom=17&accept-language=${lg()}`).then(r => r.json());
      const a = r.address || {};
      place = [a.suburb || a.neighbourhood || a.quarter, a.city || a.town || a.village || a.state].filter(Boolean).join('، ');
      if ((force || !$('#street').value.trim()) && a.road && !$('#street').dataset.typed) { $('#street').value = a.road; draw(); }
    } catch {}
  }

  const addPoint = p => { wps.push(p); if (wps.length === 1) reverse(p); rebuild(); };
  map.on('click', e => addPoint([e.latlng.lat, e.latlng.lng]));
  $('#undo').onclick = () => { wps.pop(); rebuild(); };
  $('#clear').onclick = () => { wps.length = 0; place = ''; rebuild(); };
  $('#street').oninput = e => { e.target.dataset.typed = e.target.value.trim() ? '1' : ''; draw(); };
  $('#snap').onchange = e => { snap = e.target.checked; try { localStorage.setItem('masar.snap', snap ? '1' : '0'); } catch {} rebuild(); };

  // ----- my location (only when the user asks) -----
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
    }, err => {
      $('#loc').classList.remove('busy');
      toast(t(err.code === 1 ? 'new.locationDenied' : 'new.noLocation'), 'bad');
    }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 });
  }
  $('#loc').onclick = () => locate(false);
  $('#here').onclick = () => locate(true);

  // ----- search: places, streets, coordinates or a Google Maps link -----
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
  // Photon (suggestions as you type) is one free public server that is sometimes unreachable (2026-12-15).
  // After a failure it is skipped for 5 minutes and search falls back to Nominatim, whose usage policy allows
  // only an explicit search (Enter / Search key), at most one request per second - so no suggestions while typing.
  let photonDownUntil = 0, lastNominatim = 0;
  async function photonSearch(q) {
    const ctr = map.getCenter();
    // "default" = names as written locally (Arabic in Jordan); the service has no Arabic option of its own.
    const r = await fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=6&lat=${ctr.lat}&lon=${ctr.lng}&lang=${lg() === 'ar' ? 'default' : 'en'}`,
      { signal: AbortSignal.timeout(6000) }).then(r => { if (!r.ok) throw new Error('photon ' + r.status); return r.json(); });
    return (r.features || []).map(f => {
      const p = f.properties;
      return {
        latlng: [f.geometry.coordinates[1], f.geometry.coordinates[0]], extent: p.extent,
        name: p.name || p.street || '', isStreet: p.osm_key === 'highway',
        sub: [p.osm_key === 'highway' ? t('new.isStreet') : null, p.district || p.locality, p.city || p.county, p.country].filter(Boolean).join(' · '),
      };
    }).filter(x => x.name);
  }
  async function nominatimSearch(q) {
    const wait = lastNominatim + 1100 - Date.now();
    if (wait > 0) await new Promise(r => setTimeout(r, wait));
    lastNominatim = Date.now();
    // Jordan only (without it "شارع الجامعة" returned Jerusalem and Kabul); places in view come first.
    const b = map.getBounds();
    const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&countrycodes=jo&q=${encodeURIComponent(q)}&viewbox=${b.getWest()},${b.getNorth()},${b.getEast()},${b.getSouth()}&accept-language=${lg()}`,
      { signal: AbortSignal.timeout(8000) }).then(r => { if (!r.ok) throw new Error('nominatim ' + r.status); return r.json(); });
    return (Array.isArray(r) ? r : []).map(p => {
      const bb = (p.boundingbox || []).map(Number); // [south, north, west, east]
      const parts = String(p.display_name || '').split(', ');
      const isStreet = p.category === 'highway';
      return {
        latlng: [+p.lat, +p.lon], extent: bb.length === 4 && bb.every(Number.isFinite) ? [bb[2], bb[1], bb[3], bb[0]] : undefined,
        name: p.name || parts[0] || '', isStreet,
        sub: [isStreet ? t('new.isStreet') : null, ...parts.slice(1, 3)].filter(Boolean).join(' · '),
      };
    }).filter(x => x.name);
  }
  async function search(q, now = false) {
    const my = ++qseq;
    const c = parseCoords(q);
    if (c) {
      results = [{ latlng: c, name: `${c[0].toFixed(6)}, ${c[1].toFixed(6)}`, sub: t('new.coords'), isCoord: true }];
      if (now) return pick(results[0]);
    } else {
      if (q.length < 2) { box.hidden = true; return; }
      let viaPhoton = Date.now() >= photonDownUntil;
      if (!viaPhoton && !now) return showResults(`<p class="muted pad">${t('new.pressEnter')}</p>`);
      showResults(`<p class="muted pad">${t('loading')}</p>`);
      if (viaPhoton) {
        try { results = await photonSearch(q); }
        catch { viaPhoton = false; photonDownUntil = Date.now() + 5 * 60000; }
        if (my !== qseq) return;
      }
      if (!viaPhoton) {
        if (!now) return showResults(`<p class="muted pad">${t('new.pressEnter')}</p>`);
        try { results = await nominatimSearch(q); }
        catch { if (my === qseq) showResults(`<p class="muted pad">${t('err.network')}</p>`); return; }
        if (my !== qseq) return;
      }
      if (now && results[0]) return pick(results[0]);
    }
    showResults(results.length
      ? results.map((r, i) => `<button type="button" data-i="${i}">${r.isStreet ? icon('walk') : r.isCoord ? icon('pin') : icon('search')}
          <span><strong>${esc(r.name)}</strong><small>${esc(r.sub || '')}</small></span></button>`).join('')
      : `<p class="muted pad">${t('new.noResults')}</p>`);
    $$('button', box).forEach(b => b.onclick = () => pick(results[b.dataset.i]));
  }
  form.q.oninput = () => {
    qx.hidden = !form.q.value;
    clearTimeout(timer);
    timer = setTimeout(() => search(form.q.value.trim()), 350);
  };
  form.onsubmit = e => { e.preventDefault(); clearTimeout(timer); search(form.q.value.trim(), true); };
  qx.onclick = () => { form.q.value = ''; qx.hidden = true; box.hidden = true; form.q.focus(); };
  const hide = e => { if (!form.contains(e.target)) box.hidden = true; };
  document.addEventListener('click', hide);

  $('#go').onclick = () => {
    const keep = !fresh ? prev : null;
    const geometry = thin(path.length > 1 ? path : wps);
    saveDraft({
      street: $('#street').value.trim(), place, waypoints: wps, geometry, lengthM: Math.round(lengthOf(geometry)),
      answers: keep?.answers || {}, step: 0, notes: '', period: new Date().getHours() >= 18 || new Date().getHours() < 5 ? 'night' : 'day',
      scope: me.team ? 'team' : 'personal',
      // photo survey state survives a trip back to the map
      method: keep?.method || null, streetPhotos: keep?.streetPhotos || [], consent: keep?.consent || false,
      aiDone: keep?.aiDone || false, aiCount: keep?.aiCount || 0,
    });
    go('#/scan');
  };

  rebuild().then(() => { if (path.length > 1) map.fitBounds(L.polyline(path).getBounds(), { padding: [60, 60], maxZoom: 18 }); });
  setTimeout(() => map.invalidateSize(), 50);
  cleanup = () => {
    document.removeEventListener('click', hide);
    if (watchId != null) navigator.geolocation.clearWatch(watchId);
    map.remove();
  };
}

// ---------- questions ----------
async function viewScan() {
  const d = loadDraft();
  if (!d || !d.geometry?.length) return go('#/new');
  renderTop();
  const total = SECTIONS.length;
  const aiOn = (await config()).ai;
  if (!aiOn && !d.method) d.method = 'manual';
  if (!Array.isArray(d.streetPhotos)) d.streetPhotos = [];

  const headOf = (sub, pct) => `
      <div class="scan-head">
        <button class="icon-btn" id="exit" aria-label="${t('scan.exit')}">${icon('x')}</button>
        <div class="grow"><strong>${esc(d.street)}</strong><small>${sub}</small></div>
      </div>
      <div class="progress"><i style="width:${pct}%"></i></div>`;

  // Which screen: method choice -> (photo survey) guided photos -> question steps -> review and submit.
  const screen = () => {
    if (!d.method) return drawChoice();
    if (d.method === 'photos' && !d.aiDone) return drawPhotos();
    draw();
  };

  const drawChoice = () => {
    app.innerHTML = `<div class="page scan">${headOf(t('scan.method'), 0)}
      <h2 class="sec-title">${t('method.title')}</h2>
      <div class="methods">
        <button class="card method" data-m="photos"><span class="sec-ic">${icon('camera')}</span>
          <span class="grow"><strong>${t('method.photos')}</strong><small>${t('method.photosSub')}</small></span>${icon('chev', 'flip')}</button>
        <button class="card method" data-m="manual"><span class="sec-ic">${icon('check')}</span>
          <span class="grow"><strong>${t('method.manual')}</strong><small>${t('method.manualSub')}</small></span>${icon('chev', 'flip')}</button>
      </div></div>`;
    $('#exit').onclick = exit;
    $$('.method').forEach(b => b.onclick = () => { d.method = b.dataset.m; d.step = 0; saveDraft(d); screen(); window.scrollTo(0, 0); });
  };

  const SLOTS = ['start', 'middle', 'end', 'ground', 'fronts', 'furniture'];
  const PER_SLOT = 3, MAX_STREET = 12; // same limits as cleanStreetPhotos in server.js
  const shotsOf = k => d.streetPhotos.filter(p => p.slot === k);
  const drawPhotos = () => {
    const n = d.streetPhotos.length;
    app.innerHTML = `<div class="page scan">${headOf(t('photo.title'), 0)}
      <h2 class="sec-title"><span class="sec-ic">${icon('camera')}</span>${t('photo.title')}</h2>
      <p class="muted shots-tips">${t('photo.tips')}</p>
      <ol class="shots">${SLOTS.map((k, i) => { const ps = shotsOf(k); return `
        <li class="card shot ${ps.length ? 'done' : ''}" data-slot="${k}">
          <div><strong>${i + 1}. ${t('photo.' + k)}</strong><small>${t('photo.' + k + '.how')}</small></div>
          ${ps.length ? `<div class="photos">${ps.map(p => `<div class="photo"><img src="${esc(p.url)}" alt=""><button type="button" class="icon-btn sm" data-rm="${esc(p.url)}" aria-label="${t('remove')}">${icon('x')}</button></div>`).join('')}</div>` : ''}
          ${ps.length >= PER_SLOT ? '' : n >= MAX_STREET ? `<p class="muted small">${t('photo.max', { n: MAX_STREET })}</p>` : addPhotoButtons()}
        </li>`; }).join('')}</ol>
      <label class="consent"><input type="checkbox" id="consent" ${d.consent ? 'checked' : ''}><span>${t('photo.consent')}</span></label>
      <div id="aiState"></div>
      <div class="scan-nav">
        <button class="btn ghost" id="back">${icon('back', 'flip')} ${t('back')}</button>
        <button class="btn primary grow" id="analyze">${t('photo.analyze')} <small>(${n}/6)</small></button>
      </div></div>`;
    $('#exit').onclick = exit;
    $('#back').onclick = () => { d.method = null; saveDraft(d); screen(); window.scrollTo(0, 0); };
    $('#consent').onchange = e => { d.consent = e.target.checked; saveDraft(d); };
    $$('.shot').forEach(li => {
      const k = li.dataset.slot;
      $$('input[type=file]', li).forEach(file => file.onchange = async () => {
        const room = Math.min(PER_SLOT - shotsOf(k).length, MAX_STREET - d.streetPhotos.length);
        const picked = [...file.files].slice(0, Math.max(0, room));
        if (!picked.length) return;
        if (file.files.length > picked.length) toast(t('photo.max', { n: MAX_STREET }), 'bad');
        const lbl = $('span', file.closest('.add-photo'));
        for (const [i, f] of picked.entries()) {
          lbl.textContent = picked.length > 1 ? `${t('uploading')} ${i + 1}/${picked.length}` : t('uploading');
          try {
            const url = await uploadImage(f);
            d.streetPhotos = [...d.streetPhotos, { slot: k, url }];
            saveDraft(d);
          } catch (e) { toast(errText(e), 'bad'); }
        }
        drawPhotos();
      });
      $$('[data-rm]', li).forEach(rm => rm.onclick = () => { d.streetPhotos = d.streetPhotos.filter(p => p.url !== rm.dataset.rm); saveDraft(d); drawPhotos(); });
    });
    $('#analyze').onclick = runVision;
  };

  const runVision = async () => {
    if (d.streetPhotos.length < 3) return toast(t('photo.few'), 'bad');
    if (!d.consent) { $('.consent').classList.add('missing'); return toast(t('photo.needConsent'), 'bad'); }
    const box = $('#aiState');
    const buttons = $$('.scan-nav .btn, .shot input, .shot [data-rm]');
    buttons.forEach(b => b.disabled = true);
    box.innerHTML = `<div class="card loading-card"><span class="spinner"></span><span>${t('photo.analyzing')}</span></div>`;
    try {
      const r = await api('POST', '/api/vision', {
        photos: d.streetPhotos, consent: true, street: d.street, place: d.place, lengthM: d.lengthM, period: d.period, lang: lg(),
      });
      applySuggestions(d, r.answers || {});
      d.aiDone = true; d.aiCount = Object.keys(r.answers || {}).length; d.step = 0;
      saveDraft(d); screen(); window.scrollTo(0, 0);
    } catch (e) {
      buttons.forEach(b => b.disabled = false);
      box.innerHTML = `<div class="card ai-fail"><p>${e.message === 'too_many_attempts' ? errText(e) : t('photo.failed')}</p>
        <div class="row"><button class="btn ghost" id="retry">${icon('refresh')} ${t('photo.retry')}</button>
        <button class="btn ghost" id="toManual">${t('photo.manual')}</button></div></div>`;
      $('#retry').onclick = runVision;
      $('#toManual').onclick = () => { d.method = 'manual'; d.step = 0; saveDraft(d); screen(); window.scrollTo(0, 0); };
    }
  };

  const draw = () => {
    const step = Math.min(d.step || 0, total);
    const pct = Math.round((step / total) * 100);
    const head = headOf(step < total ? t('scan.step', { a: step + 1, b: total }) : t('scan.finish'), pct);

    if (step >= total) {
      const counts = { yes: 0, no: 0, na: 0 };
      Object.values(d.answers).forEach(a => a.v && counts[a.v]++);
      const preview = scoreSurvey(d.answers).score;
      // Manual survey with question photos: ask before those photos are used for the recommendations.
      // (A photo survey already agreed on the photo screen.)
      const askConsent = aiOn && d.method !== 'photos' && Object.values(d.answers).some(a => a.photos?.length);
      // Contradictions left in the answers: listed here with a way back to the step; submitting stays allowed.
      const stepOf = id => SECTIONS.findIndex(x => x.questions.some(q => q.id === id));
      const conflicts = conflictsOf(d);
      app.innerHTML = `<div class="page scan">${head}
        <h2 class="sec-title">${t('scan.finish')}</h2>
        ${conflicts.length ? `<div class="card checks-card">
          <p class="checks-head">${icon('info')}<span><b>${t('chk.title')}</b><small>${t('chk.sub')}</small></span></p>
          <ul>${conflicts.map(c => `<li><span>${t(c.key)}</span><button type="button" class="btn ghost sm" data-step="${stepOf(c.a)}">${t('chk.fix')}</button></li>`).join('')}</ul>
        </div>` : ''}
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
        ${me.team ? `<div class="field"><span>${t('scan.saveTo')}</span>
          <div class="seg two" id="scope">
            <button type="button" data-v="team" class="${d.scope === 'team' ? 'on' : ''}">${t('scope.team')}</button>
            <button type="button" data-v="personal" class="${d.scope !== 'team' ? 'on' : ''}">${t('scope.personal')}</button>
          </div></div>` : ''}
        <label class="field"><span>${t('scan.notes')} <small class="muted">· ${t('optional')}</small></span>
          <textarea class="input" id="notes" rows="4" placeholder="${t('scan.notesPh')}">${esc(d.notes || '')}</textarea></label>
        ${askConsent ? `<label class="consent"><input type="checkbox" id="consent" ${d.consent ? 'checked' : ''}><span>${t('scan.photoConsent')}</span></label>` : ''}
        <div class="scan-nav">
          <button class="btn ghost" id="back">${icon('back', 'flip')} ${t('back')}</button>
          <button class="btn primary grow" id="submit">${t('scan.submit')}</button>
        </div></div>`;
      const segPick = (id, key) => $$(`#${id} button`).forEach(b => b.onclick = () => {
        d[key] = b.dataset.v; saveDraft(d); $$(`#${id} button`).forEach(x => x.classList.toggle('on', x === b));
      });
      segPick('period', 'period');
      if (me.team) segPick('scope', 'scope');
      $('#notes').oninput = e => { d.notes = e.target.value; saveDraft(d); };
      $('#consent') && ($('#consent').onchange = e => { d.consent = e.target.checked; saveDraft(d); });
      $('#back').onclick = () => { d.step = total - 1; saveDraft(d); draw(); window.scrollTo(0, 0); };
      $$('[data-step]').forEach(b => b.onclick = () => { d.step = +b.dataset.step; saveDraft(d); draw(); window.scrollTo(0, 0); });
      $('#exit').onclick = exit;
      $('#submit').onclick = async e => {
        e.target.disabled = true;
        try {
          // consent only counts where it was asked: on the photo screen, or here for question photos
          const s = await api('POST', '/api/surveys', { ...d, consent: Boolean(d.consent && (d.method === 'photos' || askConsent)) });
          clearDraft();
          go('#/s/' + s.id);
        } catch (err) { toast(errText(err), 'bad'); e.target.disabled = false; }
      };
      return;
    }

    const s = SECTIONS[step];
    // On the first step, "back" leads to the photos (photo survey) or to the method choice.
    const canBack = step > 0 || d.method === 'photos' || aiOn;
    app.innerHTML = `<div class="page scan">${head}
      ${step === 0 && d.method === 'photos' ? `<div class="ai-note">${icon('camera')}<p>${t('ai.note', { n: d.aiCount || 0 })}</p></div>` : ''}
      <h2 class="sec-title"><span class="sec-ic">${icon(s.icon)}</span>${s.title[lg()]}</h2>
      <ol class="qs">${s.questions.map(q => qCard(q, d)).join('')}</ol>
      <div class="scan-nav">
        ${canBack ? `<button class="btn ghost" id="back">${icon('back', 'flip')} ${t('back')}</button>` : ''}
        <button class="btn primary grow" id="next">${t('next')}</button>
      </div></div>`;

    $('#exit').onclick = exit;
    $('#back') && ($('#back').onclick = () => {
      if (step > 0) d.step = step - 1;
      else if (d.method === 'photos') d.aiDone = false;
      else d.method = null;
      saveDraft(d); screen(); window.scrollTo(0, 0);
    });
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
  };

  const exit = async () => {
    if (await dialog({ title: t('scan.exitTitle'), body: t('scan.exitBody'), ok: t('scan.exit') })) go('#/');
  };
  screen();
}

// Put the photo analysis into the draft. High/medium suggestions are pre-selected; low ones are shown but left
// for the surveyor to pick. An answer the surveyor chose themselves is never overwritten (only its suggestion is refreshed).
function applySuggestions(d, sug) {
  for (const q of QUESTIONS) {
    const prev = d.answers[q.id];
    const s = sug[q.id] ? { v: sug[q.id].v, c: sug[q.id].c, why: sug[q.id].why, slots: sug[q.id].slots || [], urls: sug[q.id].urls || [] } : null;
    const fromAi = prev?.v && prev.ai && prev.ai.v === prev.v && prev.ai.c !== 'low';
    const userSet = prev?.v && !fromAi;
    const a = { ...(prev || {}) };
    delete a.ai;
    if (!userSet) delete a.v;
    if (s) { a.ai = s; if (!userSet && s.c !== 'low') a.v = s.v; }
    if (a.v || a.ai || a.photos?.length) d.answers[q.id] = a; else delete d.answers[q.id];
  }
}

function qCard(q, d) {
  const a = d.answers[q.id];
  return `<li class="q ${a?.v ? 'done' : ''}" data-q="${q.id}">
    <p class="q-text">${esc(q[lg()])}${q.evening ? ` <span class="tag">${icon('moon')} ${t('scan.evening')}</span>` : ''}</p>
    ${q.hint ? `<p class="q-hint">${esc(q.hint[lg()])}</p>` : ''}
    ${a?.ai ? aiLine(a, d) : ''}
    <div class="seg three" role="radiogroup">
      ${['yes', 'no', 'na'].map(v => `<button type="button" role="radio" aria-checked="${a?.v === v}" class="v-${v} ${a?.v === v ? 'on' : ''}" data-v="${v}">${t('ans.' + v)}</button>`).join('')}
    </div>
    ${warnLine(q.id, d)}
    ${q.photo ? photoBlock(photosOf(a)) : ''}
  </li>`;
}

// What the photo analysis suggested for a question, and whether the current answer follows it.
// The photos it relied on are shown as small thumbnails; a tap opens the photo.
function aiLine(a, d) {
  const s = a.ai;
  const label = a.v === s.v ? t('ai.used') : !a.v ? t('ai.unsure', { v: t('ans.' + s.v) }) : t('ai.changed', { v: t('ans.' + s.v) });
  // `urls` names the exact photos (several may share a slot); drafts from before 2026-12-15 only have `slots`.
  const urls = s.urls?.length ? s.urls.map(u => d?.streetPhotos?.find(p => p.url === u)).filter(Boolean)
    : (s.slots || []).map(k => d?.streetPhotos?.find(p => p.slot === k)).filter(Boolean);
  const shots = urls.length ? `<span class="ai-shots">${urls.map(p => `<button type="button" class="ai-shot" data-src="${esc(p.url)}" aria-label="${t('ai.viewPhoto')}: ${t('photo.' + p.slot)}"><img src="${esc(p.url)}" alt=""></button>`).join('')}</span>` : '';
  return `<div class="q-ai ${a.v === s.v ? 'used' : ''}">${icon('camera')}<div><span><b>${label}</b>${s.why ? ` · ${esc(s.why)}` : ''}</span>${shots}</div></div>`;
}

// Full-screen view of one photo; a tap anywhere or Escape closes it.
function viewPhoto(src) {
  const v = document.createElement('div');
  v.className = 'photo-view';
  v.innerHTML = `<img src="${esc(src)}" alt=""><button type="button" class="icon-btn" aria-label="${t('close')}">${icon('x')}</button>`;
  const close = () => { v.remove(); document.removeEventListener('keydown', esc_); };
  const esc_ = e => { if (e.key === 'Escape') close(); };
  v.onclick = close;
  document.addEventListener('keydown', esc_);
  document.body.appendChild(v);
}
document.addEventListener('click', e => { const b = e.target.closest('.ai-shot'); if (b) viewPhoto(b.dataset.src); });

// Answers that contradict each other. Each pair is close to impossible, so a note is worth the surveyor's glance;
// it never blocks the survey. Same rules for photo and manual surveys ("na" never triggers one).
const CHECKS = [
  ['w1', 'no', 'w2', 'yes'],   // no sidewalk, but wide enough for two
  ['w1', 'no', 'w5', 'yes'],   // no sidewalk, but a stroller fits on it
  ['o1', 'no', 'p3', 'yes'],   // no places to sit, but somewhere to sit for free
  ['o1', 'no', 'o2', 'yes'],   // no seating, but shade at the seating
  ['s5', 'no', 'a5', 'yes'],   // holes in the ground, but surfaces sound
  ['c5', 'yes', 'a2', 'no'],   // cared-for plants, but no aesthetic element (plants count)
];
function conflictsOf(d) {
  return CHECKS.filter(([a, av, b, bv]) => d.answers[a]?.v === av && d.answers[b]?.v === bv)
    .map(([a, , b]) => ({ a, b, key: `chk.${a}${b}` }));
}
function warnLine(id, d) {
  const c = conflictsOf(d).find(x => x.a === id || x.b === id);
  return c ? `<p class="q-warn">${icon('info')}<span>${t(c.key)}</span></p>` : '';
}
// Re-draw the notes on the cards shown now, after an answer changed.
function refreshWarns(d) {
  $$('.q').forEach(li => {
    $('.q-warn', li)?.remove();
    const html = warnLine(li.dataset.q, d);
    if (html) $('.seg', li).insertAdjacentHTML('afterend', html);
  });
}

const MAX_PHOTOS = 6;
const photosOf = a => [...(a?.photos || []), ...(a?.photo ? [a.photo] : [])];
function photoBlock(photos) {
  const full = photos.length >= MAX_PHOTOS;
  return `${photos.length ? `<div class="photos">${photos.map((p, i) => `
      <div class="photo"><img src="${esc(p)}" alt=""><button type="button" class="icon-btn sm" data-rm="${i}" aria-label="${t('remove')}">${icon('x')}</button></div>`).join('')}
    </div>` : ''}
    ${full ? `<p class="muted small">${t('scan.photosMax', { n: MAX_PHOTOS })}</p>` : `
    ${addPhotoButtons()}
    <p class="muted small">${photos.length ? `${photos.length} / ${MAX_PHOTOS}` : `${t('scan.addPhoto')} · ${t('optional')}`}</p>`}`;
}

function bindQuestions(d) {
  $$('.q').forEach(li => {
    const id = li.dataset.q;
    const q = QUESTIONS.find(x => x.id === id);
    const rebind = () => { const n = document.createElement('div'); n.innerHTML = qCard(q, d); li.replaceWith(n.firstElementChild); bindQuestions(d); };
    $$('.seg button', li).forEach(b => b.onclick = () => {
      d.answers[id] = { ...(d.answers[id] || {}), v: b.dataset.v };
      saveDraft(d);
      if (d.answers[id].ai) { const p = $('.q-ai', li); if (p) p.outerHTML = aiLine(d.answers[id], d); }
      // No seating -> shade at the seating can't be observed (the score leaves it out anyway). Never overrides an answer.
      if (id === 'o1' && b.dataset.v === 'no' && !d.answers.o2?.v) {
        d.answers.o2 = { ...(d.answers.o2 || {}), v: 'na' };
        saveDraft(d);
        const o2 = $('[data-q="o2"]');
        if (o2) { const n = document.createElement('div'); n.innerHTML = qCard(QUESTIONS.find(x => x.id === 'o2'), d); o2.replaceWith(n.firstElementChild); bindQuestions(d); }
      }
      refreshWarns(d);
      li.classList.add('done'); li.classList.remove('missing');
      $$('.seg button', li).forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', x === b); });
    });
    const setPhotos = list => {
      const a = { ...(d.answers[id] || {}) };
      delete a.photo;
      if (list.length) a.photos = list; else delete a.photos;
      d.answers[id] = a;
      if (!a.v && !a.photos && !a.ai) delete d.answers[id];
      saveDraft(d);
    };
    $$('input[type=file]', li).forEach(file => file.onchange = async () => {
      const current = photosOf(d.answers[id]);
      const picked = [...file.files].slice(0, MAX_PHOTOS - current.length);
      if (!picked.length) return;
      if (file.files.length > picked.length) toast(t('scan.photosMax', { n: MAX_PHOTOS }), 'bad');
      const lbl = $('span', file.closest('.add-photo'));
      const uploaded = [];
      for (const [i, f] of picked.entries()) {
        lbl.textContent = `${t('uploading')} ${i + 1}/${picked.length}`;
        try { uploaded.push(await uploadImage(f)); } catch (e) { toast(errText(e), 'bad'); }
      }
      setPhotos([...current, ...uploaded]);
      rebind();
    });
    $$('[data-rm]', li).forEach(b => b.onclick = () => {
      setPhotos(photosOf(d.answers[id]).filter((_, i) => i !== +b.dataset.rm));
      rebind();
    });
  });
}

// ---------- survey detail ----------
async function viewDetail(id) {
  renderTop();
  app.innerHTML = `<div class="page"><p class="empty">${t('loading')}</p></div>`;
  let s = await api('GET', '/api/surveys/' + id);
  const isOwner = s.ownerId === me.id;
  const canDelete = isOwner || (me.team?.isLeader && s.teamId === me.team.id);

  const draw = () => {
    const counts = { yes: 0, no: 0, na: 0 };
    Object.values(s.answers).forEach(a => counts[a.v]++);
    app.innerHTML = `<div class="page detail">
      <a class="back-link" href="#/surveys">${icon('back', 'flip')} ${t('nav.surveys')}</a>
      <h1>${esc(s.street)}</h1>
      <p class="meta">${[s.place && esc(s.place), fmtDate(s.createdAt), t('period.' + s.period), esc(s.ownerName)].filter(Boolean).join(' · ')}
        ${s.scope !== 'personal' ? `<span class="tag">${t('scope.' + s.scope)}</span>` : ''}
        ${s.method === 'photos' ? `<span class="tag">${icon('camera')} ${t('method.tag')}</span>` : ''}</p>

      <section class="card score-card">
        <div class="ring-wrap">${ring(s.score)}<b>${s.score ?? '—'}</b></div>
        <div>
          <p class="band t-${band(s.score)}">${t('band.' + band(s.score))}</p>
          <p class="muted small">${t('detail.counts', { y: counts.yes, n: counts.no, na: counts.na })}</p>
        </div>
      </section>

      ${s.group ? `<a class="group-link" href="#/street/${encodeURIComponent(s.group.key)}">
        ${icon('users')}<span class="grow">${t('street.groupLink', { n: s.group.count })}</span>
        <span class="avg-chip"><small>${t('street.avgShort')}</small>${scoreChip(s.group.average)}</span>${icon('chev', 'flip')}</a>` : ''}

      ${sectionBars(s.sections)}

      <div id="mini" class="mini-map"></div>

      ${s.streetPhotos?.length ? `<section class="street-photos-sec"><h2 class="h2">${t('photo.title')}</h2><div class="street-photos">${s.streetPhotos.map(p => `
        <a href="${esc(p.url)}" target="_blank" rel="noopener"><img src="${esc(p.url)}" alt="" loading="lazy"><small>${t('photo.' + p.slot)}</small></a>`).join('')}</div></section>` : ''}

      <section id="recs"></section>

      <details class="answers">
        <summary>${t('detail.answers')}</summary>
        ${SECTIONS.map(x => `<h4>${x.title[lg()]}</h4><ul>${x.questions.map(q => {
          const a = s.answers[q.id];
          return `<li><span>${esc(q[lg()])}${a?.ai && a.ai.v === a.v ? ` <small class="ai-src">${icon('camera')} ${t('ai.used')}</small>` : ''}</span><span class="ans a-${a?.v || 'none'}">${a ? t('ans.' + a.v) : '—'}</span>
            ${photosOf(a).length ? `<div class="ans-photos">${photosOf(a).map(p => `<a href="${esc(p)}" target="_blank" rel="noopener"><img src="${esc(p)}" alt="" loading="lazy"></a>`).join('')}</div>` : ''}</li>`;
        }).join('')}</ul>`).join('')}
        ${s.notes ? `<h4>${t('scan.notes')}</h4><p class="notes">${esc(s.notes)}</p>` : ''}
      </details>

      <button class="report-btn" id="pdf">
        <span class="report-ic">${icon('file')}</span>
        <span class="grow"><strong>${t('report.download')}</strong><small>${t('report.downloadSub')}</small></span>
        ${icon('download')}
      </button>

      <div class="actions">
        <a class="btn ghost" href="${earthUrl(s.geometry[0])}" target="_blank" rel="noopener">${icon('earth')} Google Earth</a>
        ${isOwner && me.team && s.scope === 'personal' ? `<button class="btn ghost" id="share">${icon('share')} ${t('detail.share')}</button>` : ''}
        ${isOwner && s.scope === 'shared' ? `<button class="btn ghost" id="unshare">${icon('share')} ${t('detail.unshare')}</button>` : ''}
        ${canDelete ? `<button class="btn ghost danger-text" id="del">${icon('trash')} ${t('delete')}</button>` : ''}
        <a class="btn primary" href="#/">${icon('home')} ${t('detail.home')}</a>
      </div>
    </div>`;

    drawRecs();
    const m = L.map('mini', { zoomControl: false, attributionControl: false, dragging: false, scrollWheelZoom: false, doubleClickZoom: false, touchZoom: false, keyboard: false, boxZoom: false });
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19 }).addTo(m);
    const pl = L.polyline(s.geometry, { color: '#F2C230', weight: 5 }).addTo(m);
    s.geometry.length > 1 ? m.fitBounds(pl.getBounds(), { padding: [24, 24] }) : m.setView(s.geometry[0], 17);
    cleanup = () => m.remove();

    $('#share') && ($('#share').onclick = async () => { s = await api('POST', `/api/surveys/${s.id}/share`, { share: true }); toast(t('detail.shared')); cleanup(); draw(); });
    $('#unshare') && ($('#unshare').onclick = async () => { s = await api('POST', `/api/surveys/${s.id}/share`, { share: false }); cleanup(); draw(); });
    $('#del') && ($('#del').onclick = async () => {
      if (!await dialog({ title: t('detail.delTitle'), body: t('detail.delBody'), ok: t('delete'), danger: true })) return;
      await api('DELETE', '/api/surveys/' + s.id); toast(t('deleted')); go('#/surveys');
    });
    $('#pdf').onclick = makeReport;
  };

  // PDF report: only when the user asks for it. Waits for the recommendations so the report is complete.
  async function makeReport() {
    if (!s.ai) return toast(t('report.wait'));
    const overlay = document.createElement('div');
    overlay.className = 'report-overlay';
    overlay.innerHTML = `<div class="card"><span class="spinner"></span><strong>${t('report.preparing')}</strong><small id="rstep"></small></div>`;
    document.body.appendChild(overlay);
    const step = (k, a, b) => { const el = $('#rstep', overlay); if (el) el.textContent = k === 'page' ? t('report.stepPage', { a, b }) : t('report.step.' + k); };
    try {
      const { downloadReport } = await import('./report.js');
      await downloadReport(s, me, step);
      toast(t('report.done'));
    } catch (e) {
      console.error(e);
      toast(t('report.failed'), 'bad');
    } finally { overlay.remove(); }
  }

  // The questions an intervention fixes (new format: ids; older saved results: free text).
  const fixesList = r => {
    const qs = (r.fixes || []).map(id => QUESTIONS.find(q => q.id === id)).filter(Boolean);
    if (!qs.length) return r.addresses ? `<p class="addr">${esc(r.addresses)}</p>` : '';
    return `<details class="fixes"><summary>${t('recs.fixesN', { n: qs.length })}</summary><ul>${qs.map(q => `<li>${esc(q[lg()])}</li>`).join('')}</ul></details>`;
  };

  const drawRecs = (loading = false) => {
    const box = $('#recs');
    if (!box) return;
    const ai = s.ai;
    if (loading || !ai) {
      box.innerHTML = `<h2 class="h2">${t('recs.title')}</h2>
        <div class="card loading-card"><span class="spinner"></span><span>${t('recs.loading')}</span></div>`;
      return;
    }
    box.innerHTML = `
      <div class="h2-row"><h2 class="h2">${t('recs.title')}</h2>
        <button class="icon-btn sm" id="regen" title="${t('recs.regen')}" aria-label="${t('recs.regen')}">${icon('refresh')}</button></div>
      ${ai.summary ? `<p class="summary">${esc(ai.summary)}</p>` : ''}
      ${ai.photos ? `<p class="muted small recs-photos">${icon('camera')} ${t('recs.usedPhotos', { n: ai.photos })}</p>` : ''}
      ${ai.interventions.length ? `<ol class="recs">${ai.interventions.map((r, i) => `
        <li class="card rec">
          <span class="num">${i + 1}</span>
          <div><h3>${esc(r.title)}</h3><p>${esc(r.action)}</p>
            <p class="rec-meta"><span class="tag cost-${r.cost}">${t('cost.' + r.cost)}</span>${r.timeframe ? `<span class="tag">${icon('history')} ${esc(r.timeframe)}</span>` : ''}</p>
            ${r.success ? `<p class="rec-success">${icon('check')}<span><b>${t('recs.successShort')}</b> ${esc(r.success)}</span></p>` : ''}
            ${fixesList(r)}</div>
        </li>`).join('')}</ol>` : `<p class="muted">${t('recs.none')}</p>`}

      ${ai.advice ? `<div class="advice">${icon('pin')}<div><strong>${t('recs.advice')}</strong><p>${esc(ai.advice)}</p></div></div>` : ''}

      ${ai.partners?.length ? `<details class="partners"><summary>${t('recs.partners')} <small class="muted">· ${t('optional')}</small></summary>
        <ul>${ai.partners.map(p => `<li><strong>${esc(p.name)}</strong><span>${esc(p.role)}</span></li>`).join('')}</ul></details>` : ''}`;
    $('#regen').onclick = runAnalyze;
  };

  async function runAnalyze() {
    drawRecs(true);
    try { s.ai = await api('POST', `/api/surveys/${s.id}/analyze`, { lang: lg() }); }
    catch (e) { toast(errText(e), 'bad'); }
    drawRecs();
  }

  draw();
  if (!s.ai || s.ai.lang !== lg()) runAnalyze();
}

// ---------- shared street (same street surveyed by several team members) ----------
async function viewStreet(key) {
  renderTop(t('nav.team'));
  app.innerHTML = `<div class="page"><p class="empty">${t('loading')}</p></div>`;
  const g = await api('GET', '/api/team/streets/' + key);
  const people = new Set(g.surveys.map(s => s.ownerName)).size;
  app.innerHTML = `<div class="page detail">
    <a class="back-link" href="#/team/shared">${icon('back', 'flip')} ${t('team.tab.shared')}</a>
    <h1>${esc(g.street)}</h1>
    <p class="meta">${t('street.count', { n: g.surveys.length })} · ${t('street.people', { n: people })}</p>

    <section class="card score-card">
      <div class="ring-wrap">${ring(g.average)}<b>${g.average ?? '—'}</b></div>
      <div>
        <p class="muted small">${t('street.avg')}</p>
        <p class="band t-${band(g.average)}">${t('band.' + band(g.average))}</p>
      </div>
    </section>

    <h2 class="h2 sub">${t('street.who')}</h2>
    <ul class="list">${g.surveys.map(s => `
      <li><a class="row-link" href="#/s/${s.id}">
        <span class="person">${avatar({ name: s.ownerName }, 36)}
          <span><strong>${esc(s.ownerName)}${s.ownerId === me.id ? ` <small class="muted">(${t('you')})</small>` : ''}</strong>
          <small>${fmtDate(s.createdAt)} · ${t('period.' + s.period)}</small></span></span>
        ${scoreChip(s.score)}</a></li>`).join('')}</ul>

    <h2 class="h2 sub">${t('street.byCriterion')}</h2>
    ${sectionBars(g.sections)}

    <div id="mini" class="mini-map"></div>
    <div class="actions"><a class="btn primary" href="#/">${icon('home')} ${t('detail.home')}</a></div>
  </div>`;

  const m = L.map('mini', { zoomControl: false, attributionControl: false, dragging: false, scrollWheelZoom: false, doubleClickZoom: false, touchZoom: false, keyboard: false, boxZoom: false });
  L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19 }).addTo(m);
  const colors = ['#F2C230', '#5BC0EB', '#FA7921', '#E55381', '#9BC53D'];
  const lines = g.surveys.map((s, i) => L.polyline(s.geometry, { color: colors[i % colors.length], weight: 5, opacity: .9 }).addTo(m));
  const b = L.featureGroup(lines).getBounds();
  b.isValid() ? m.fitBounds(b, { padding: [24, 24], maxZoom: 18 }) : m.setView(g.surveys[0].geometry[0], 17);
  cleanup = () => m.remove();
}

// ---------- past surveys ----------
function surveyRows(list, showOwner = false) {
  if (!list.length) return `<p class="empty">${t('surveys.empty')}</p>`;
  const coll = new Intl.Collator(lg());
  return `<ul class="list">${[...list].sort((a, b) => coll.compare(a.street, b.street)).map(s => `
    <li><a class="row-link" href="#/s/${s.id}">
      <span><strong>${esc(s.street)}</strong>
      <small>${[showOwner && esc(s.ownerName), s.place && esc(s.place), fmtDate(s.createdAt)].filter(Boolean).join(' · ')}</small></span>
      ${scoreChip(s.score)}</a></li>`).join('')}</ul>`;
}

// ---------- map of all surveys ----------
const BAND_COLORS = { high: '#B6412E', improve: '#C27A12', good: '#2F7A55', none: '#8B908C' };

async function viewMap() {
  renderTop(t('nav.map'));
  app.innerHTML = `<div class="page"><p class="empty">${t('loading')}</p></div>`;
  const { streets, inTeam } = await api('GET', '/api/map');

  if (!streets.length) {
    app.innerHTML = `<div class="page"><h1 class="h1">${t('map.title')}</h1>
      <div class="empty-state">${icon('pin')}<p>${t('map.empty')}</p><a class="btn primary" href="#/new">${t('home.new')}</a></div></div>`;
    return;
  }

  let filter = 'all';
  app.innerHTML = `<div class="page map-page">
    <h1 class="h1">${t('map.title')}</h1>
    ${inTeam ? `<div class="seg three compact" id="mfilter">
      ${['all', 'mine', 'team'].map(f => `<button data-v="${f}" class="${f === filter ? 'on' : ''}">${t('map.f.' + f)}</button>`).join('')}
    </div>` : ''}
    <div class="all-map-wrap">
      <div id="allmap" class="all-map muted"></div>
      <button class="fab map-layer" id="mlayer" title="${t('new.layer')}" aria-label="${t('new.layer')}">${icon('layers')}</button>
    </div>
    <div class="legend">${['high', 'improve', 'good'].map(b => `<span><i style="background:${BAND_COLORS[b]}"></i>${t('band.' + b)}</span>`).join('')}</div>
    <h2 class="h2 sub">${t('map.rankTitle')}</h2>
    <p class="muted small rank-note">${t('map.rankNote')}</p>
    <ol class="rank" id="rank"></ol>
  </div>`;

  const map = L.map('allmap', { zoomControl: false, attributionControl: true });
  // zoom buttons on the reading-start side; the layer button sits on the other side
  L.control.zoom({ position: lg() === 'ar' ? 'topright' : 'topleft' }).addTo(map);
  // OpenStreetMap, shown in soft grey (see .all-map.muted) so the coloured streets stand out
  const light = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 20, maxNativeZoom: 19, attribution: '© OpenStreetMap' });
  const sat = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 20, maxNativeZoom: 19, attribution: 'Esri' });
  let satOn = false;
  light.addTo(map);
  $('#mlayer').onclick = () => { satOn = !satOn; map.removeLayer(satOn ? light : sat); (satOn ? sat : light).addTo(map); $('#allmap').classList.toggle('muted', !satOn); };

  const layer = L.featureGroup().addTo(map);
  const byKey = new Map();

  const popupHtml = s => `<div class="mpop">
    <strong>${esc(s.street)}</strong>
    <div class="mpop-row">${scoreChip(s.average)}<span>${t('band.' + band(s.average))}${s.count > 1 ? ` · ${t('map.avgOf', { n: s.count })}` : ''}</span></div>
    <ul>${s.surveys.slice(0, 5).map(v => `<li><a href="#/s/${v.id}">${esc(v.mine ? t('you') : v.ownerName)} · ${fmtDate(v.createdAt)}</a><b class="t-${band(v.score)}">${v.score ?? '—'}</b></li>`).join('')}</ul>
  </div>`;

  const visible = () => streets.filter(s => filter === 'all' || (filter === 'mine' ? s.mine : s.team));

  function draw(fit = true) {
    layer.clearLayers(); byKey.clear();
    const list = visible();
    for (const s of list) {
      const color = BAND_COLORS[band(s.average)];
      const group = L.featureGroup(s.lines.flatMap(g => g.length > 1
        ? [L.polyline(g, { color: '#fff', weight: 10, opacity: .9 }), L.polyline(g, { color, weight: 6, opacity: 1 })]
        : [L.circleMarker(g[0], { radius: 8, color: '#fff', weight: 3, fillColor: color, fillOpacity: 1 })]));
      group.bindPopup(popupHtml(s), { className: 'mpop-wrap', maxWidth: 260 });
      group.addTo(layer);
      byKey.set(s.key, group);
    }
    if (fit && list.length) map.fitBounds(layer.getBounds(), { padding: [28, 28], maxZoom: 17 });

    $('#rank').innerHTML = list.length ? list.map((s, i) => `
      <li><button data-key="${esc(s.key)}">
        <span class="rank-n">${i + 1}</span>
        <span class="grow"><strong>${esc(s.street)}${i === 0 && band(s.average) !== 'good' ? ` <span class="tag first">${t('map.first')}</span>` : ''}</strong>
          <small>${[s.place && esc(s.place), t('street.count', { n: s.count })].filter(Boolean).join(' · ')}</small></span>
        ${scoreChip(s.average)}
      </button></li>`).join('') : `<p class="empty">${t('map.emptyFilter')}</p>`;

    $$('#rank button').forEach(b => b.onclick = () => {
      const g = byKey.get(b.dataset.key);
      if (!g) return;
      $('#allmap').scrollIntoView({ behavior: 'smooth', block: 'center' });
      map.fitBounds(g.getBounds(), { padding: [40, 40], maxZoom: 18 });
      setTimeout(() => g.openPopup(g.getBounds().getCenter()), 350);
    });
  }

  $$('#mfilter button').forEach(b => b.onclick = () => {
    filter = b.dataset.v;
    $$('#mfilter button').forEach(x => x.classList.toggle('on', x === b));
    draw();
  });

  draw();
  setTimeout(() => map.invalidateSize(), 60);
  cleanup = () => map.remove();
}

async function viewSurveys() {
  renderTop(t('nav.surveys'));
  app.innerHTML = `<div class="page"><h1 class="h1">${t('nav.surveys')}</h1><div id="l"><p class="empty">${t('loading')}</p></div></div>`;
  const list = await api('GET', '/api/surveys');
  $('#l').innerHTML = list.length ? surveyRows(list) :
    `<div class="empty-state">${icon('history')}<p>${t('surveys.empty')}</p><a class="btn primary" href="#/new">${t('home.new')}</a></div>`;
}

// ---------- team ----------
async function viewTeam(initialTab) {
  renderTop(t('nav.team'));
  app.innerHTML = `<div class="page"><p class="empty">${t('loading')}</p></div>`;
  const data = await api('GET', '/api/team');
  const roleOpts = sel => JOIN_ROLES.map(r => `<option value="${r}" ${r === sel ? 'selected' : ''}>${t('role.' + r)}</option>`).join('');

  if (!data.team) {
    app.innerHTML = `<div class="page">
      <h1 class="h1">${t('nav.team')}</h1>
      <p class="muted lead">${t('team.intro')}</p>
      <form class="card stack" id="create">
        <h2 class="h3">${t('team.create')}</h2>
        <label class="field"><span>${t('team.name')}</span><input class="input" name="name" required minlength="2" maxlength="50"></label>
        <div class="field"><span>${t('team.yourRole')}</span><div class="locked">${icon('lock')} ${t('role.leader')}</div>
          <small class="muted">${t('team.leaderNote')}</small></div>
        <button class="btn primary">${t('team.createGo')}</button>
      </form>
      <div class="or"><span>${t('or')}</span></div>
      <form class="card stack" id="join">
        <h2 class="h3">${t('team.join')}</h2>
        <label class="field"><span>${t('team.code')}</span><input class="input mono" name="code" dir="ltr" required placeholder="AbCdEfGhJkLm#7" autocomplete="off"></label>
        <label class="field"><span>${t('team.yourRole')}</span><select class="input" name="role" required>
          <option value="" disabled selected>${t('team.pickRole')}</option>${roleOpts()}</select></label>
        <button class="btn primary">${t('team.joinGo')}</button>
      </form></div>`;
    $('#create').onsubmit = async e => {
      e.preventDefault();
      try { me = await api('POST', '/api/team', Object.fromEntries(new FormData(e.target))); toast(t('team.created')); viewTeam(); }
      catch (err) { toast(errText(err), 'bad'); }
    };
    $('#join').onsubmit = async e => {
      e.preventDefault();
      try { me = await api('POST', '/api/team/join', Object.fromEntries(new FormData(e.target))); toast(t('team.joined')); viewTeam(); }
      catch (err) { toast(errText(err), 'bad'); }
    };
    return;
  }

  const { team, members, surveys, streets } = data;
  const leader = team.leaderId === me.id;
  let tab = ['members', 'surveys', 'shared'].includes(initialTab) ? initialTab : 'members';
  const draw = () => {
    app.innerHTML = `<div class="page">
      <h1 class="h1">${esc(team.name)}</h1>
      <div class="card code-card">
        <div><small class="muted">${t('team.code')}</small><code dir="ltr">${esc(team.code)}</code></div>
        <button class="btn ghost sq" id="copy" title="${t('copy')}" aria-label="${t('copy')}">${icon('copy')}</button>
      </div>
      <p class="muted small">${t('team.codeHelp')}</p>
      <div class="tabs" role="tablist">
        ${['members', 'surveys', 'shared'].map(k => `<button role="tab" data-tab="${k}" class="${tab === k ? 'on' : ''}">${t('team.tab.' + k)}
          <span class="count">${{ members: members.length, surveys: surveys.length, shared: streets.length }[k]}</span></button>`).join('')}
      </div>
      <div id="tab"></div>
      <div class="danger-zone">
        ${leader ? `<button class="btn ghost danger-text" id="close">${t('team.close')}</button>` : ''}
        <button class="btn ghost danger-text" id="leave">${t('team.leave')}</button>
      </div></div>`;

    const body = $('#tab');
    if (tab === 'members') {
      body.innerHTML = `<ul class="list members">${members.map(m => `<li>
        ${avatar(m, 38)}
        <span class="grow"><strong>${esc(m.name)}${m.id === me.id ? ` <small class="muted">(${t('you')})</small>` : ''}</strong>
          ${m.id === me.id && !leader
            ? `<select class="input slim" id="myrole">${roleOpts(m.role)}</select>`
            : `<small class="${m.role === 'leader' ? 'lead-role' : ''}">${t('role.' + m.role)}</small>`}</span>
        ${leader && m.id !== me.id ? `<button class="icon-btn sm" data-kick="${m.id}" aria-label="${t('team.remove')}" title="${t('team.remove')}">${icon('x')}</button>` : ''}
      </li>`).join('')}</ul>`;
      $('#myrole') && ($('#myrole').onchange = async e => { me = await api('PATCH', '/api/team/role', { role: e.target.value }); toast(t('saved')); });
      $$('[data-kick]').forEach(b => b.onclick = async () => {
        const m = members.find(x => x.id === +b.dataset.kick);
        if (!await dialog({ title: t('team.removeTitle', { name: m.name }), ok: t('team.remove'), danger: true })) return;
        await api('DELETE', '/api/team/members/' + m.id); viewTeam();
      });
    } else if (tab === 'surveys') {
      body.innerHTML = surveys.length ? surveyRows(surveys, true) : `<p class="empty">${t('team.noSurveys')}</p>`;
    } else {
      const coll = new Intl.Collator(lg());
      body.innerHTML = streets.length
        ? `<p class="muted small tab-note">${t('team.sharedNote')}</p><ul class="list">${[...streets].sort((a, b) => coll.compare(a.street, b.street)).map(g => `
          <li><a class="row-link" href="#/street/${encodeURIComponent(g.key)}">
            <span><strong>${esc(g.street)}</strong>
            <small>${t('street.count', { n: g.count })} · ${g.people.map(esc).join('، ')}</small></span>
            <span class="avg-chip"><small>${t('street.avgShort')}</small>${scoreChip(g.average)}</span></a></li>`).join('')}</ul>`
        : `<p class="empty">${t('team.noShared')}</p>`;
    }

    $$('.tabs button').forEach(b => b.onclick = () => { tab = b.dataset.tab; history.replaceState(null, '', '#/team/' + tab); draw(); });
    $('#copy').onclick = async () => {
      try { await navigator.clipboard.writeText(team.code); toast(t('copied')); } catch { toast(team.code); }
    };
    $('#leave').onclick = async () => {
      if (!await dialog({ title: t('team.leaveTitle'), body: leader ? t('team.leaveLeader') : '', ok: t('team.leave'), danger: true })) return;
      me = await api('POST', '/api/team/leave'); viewTeam();
    };
    $('#close') && ($('#close').onclick = async () => {
      if (!await dialog({ title: t('team.closeTitle'), body: t('team.closeBody'), ok: t('team.close'), danger: true })) return;
      me = await api('DELETE', '/api/team'); viewTeam();
    });
  };
  draw();
}

// ---------- profile ----------
function viewProfile() {
  renderTop(t('nav.profile'));
  app.innerHTML = `<div class="page narrow">
    <div class="profile-head">
      <label class="avatar-edit" title="${t('profile.photo')}">
        ${avatar(me, 88)}<span class="cam">${icon('camera')}</span>
        <input type="file" accept="image/*" hidden id="av">
      </label>
      <div><h1 class="h1">${esc(me.name)}</h1>
        <p class="muted">${me.team ? `${t('role.' + me.team.role)} · ${esc(me.team.name)}` : t('profile.noTeam')}</p></div>
    </div>
    ${me.avatar ? `<button class="link small" id="rmav">${t('profile.removePhoto')}</button>` : ''}
    <div id="pending"></div>

    <form class="card stack" id="info">
      <label class="field"><span>${t('name')}</span><input class="input" name="name" value="${esc(me.name)}" required minlength="2"></label>
      <label class="field"><span>${t('email')}</span><input class="input" name="email" type="email" dir="ltr" value="${esc(me.email)}" required></label>
      <div class="field"><span>${t('profile.role')}</span>
        <div class="locked">${me.team ? `${t('role.' + me.team.role)} — ${esc(me.team.name)}` : `<a class="link" href="#/team">${t('profile.joinTeam')}</a>`}</div></div>
      <button class="btn primary">${t('save')}</button>
    </form>

    <form class="card stack" id="pw">
      <h2 class="h3">${t('profile.password')}</h2>
      <label class="field"><span>${t('profile.current')}</span><input class="input" name="current" type="password" dir="ltr" autocomplete="current-password" required></label>
      <label class="field"><span>${t('profile.new')}</span><input class="input" name="next" type="password" dir="ltr" autocomplete="new-password" required minlength="6"></label>
      <button class="btn ghost">${t('profile.changePw')}</button>
    </form></div>`;

  $('#av').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    try { const url = await uploadImage(f, 400); me = await api('PATCH', '/api/me', { avatar: url }); toast(t('saved')); viewProfile(); }
    catch (err) { toast(errText(err), 'bad'); }
  };
  $('#rmav') && ($('#rmav').onclick = async () => { me = await api('PATCH', '/api/me', { avatar: null }); viewProfile(); });
  $('#info').onsubmit = async e => {
    e.preventDefault();
    const before = me.pendingEmail;
    try {
      me = await api('PATCH', '/api/me', Object.fromEntries(new FormData(e.target)));
      toast(me.pendingEmail && me.pendingEmail !== before ? t('verify.sent') : t('saved'));
      viewProfile();
    } catch (err) { toast(errText(err), 'bad'); }
  };

  // New email waiting for its code
  if (me.pendingEmail) {
    const cf = codeForm({
      title: t('profile.confirmEmail'),
      lead: t('verify.lead', { email: `<b dir="ltr">${esc(me.pendingEmail)}</b>` }),
      onDone: async code => { me = await api('POST', '/api/me/email/verify', { code }); toast(t('profile.emailChanged')); viewProfile(); },
      onResend: () => api('POST', '/api/me/email/resend'),
      onBack: async () => { me = await api('DELETE', '/api/me/email/pending'); viewProfile(); }, backText: t('profile.cancelEmail'),
    });
    $('#pending').innerHTML = cf.html;
    cf.bind();
  }
  $('#pw').onsubmit = async e => {
    e.preventDefault();
    try { await api('POST', '/api/me/password', Object.fromEntries(new FormData(e.target))); e.target.reset(); toast(t('profile.pwChanged')); }
    catch (err) { toast(errText(err), 'bad'); }
  };
}

// ---------- about ----------
const DEVELOPER = { name: 'Othman Saleh', email: 'othman.mohammad.2006@gmail.com' };
// Members of the Public Spaces Initiative, shown in Arabic in both languages (owner's choice, 2026-12-12).
const INITIATIVE = ['عثمان صالح', 'أحمد عبد الباسط', 'أحمد أبو شنب', 'إبراهيم حافظ', 'إبراهيم عفانة', 'زيد جراد'];
const APP_VERSION = '1.0';
const mailto = (subject, body = '') =>
  `mailto:${DEVELOPER.email}?subject=${encodeURIComponent(`${t('app')} — ${subject}`)}${body ? `&body=${encodeURIComponent(body)}` : ''}`;
const contactHref = () => mailto(t('about.mailSubject'));
// Feedback email with a short template; the page the user came from helps locate the problem.
const feedbackHref = () => mailto(t('about.feedbackSubject'),
  `${t('about.feedbackBody')}\n\n\n—\n${t('app')} ${APP_VERSION} · ${location.hash || '#/'}`);

function viewAbout() {
  renderTop(t('nav.about'));
  const bands = ['high', 'improve', 'good'].map(b => [b, t('about.range.' + b)]);
  app.innerHTML = `<div class="page narrow about">
    <div class="about-head">
      ${logo(56)}
      <div><h1 class="h1">${t('app')}</h1><p class="muted">${t('tagline')}</p></div>
    </div>
    <p class="lead">${t('about.lead')}</p>

    <h2 class="h3 group-title">${t('about.how')}</h2>
    <ol class="card steps">
      <li><span>1</span>${t('about.step1')}</li>
      <li><span>2</span>${t('about.step2')}</li>
      <li><span>3</span>${t('about.step3')}</li>
    </ol>

    <h2 class="h3 group-title">${t('about.criteria')}</h2>
    <div class="card criteria">
      <div class="crit-list">${SECTIONS.map(s => `<span>${icon(s.icon)}${s.title[lg()]}</span>`).join('')}</div>
      <div class="bands">${bands.map(([b, r]) => `<span><i class="b-${b}"></i>${t('band.' + b)} <small>(${r})</small></span>`).join('')}</div>
    </div>

    <h2 class="h3 group-title">${t('about.initTitle')}</h2>
    <div class="card init-card">
      <p>${t('about.initBy', { n: INITIATIVE.length })}</p>
      <ul class="init-members" dir="rtl" lang="ar">${INITIATIVE.map(n => `<li>${esc(n)}</li>`).join('')}</ul>
    </div>

    <h2 class="h3 group-title">${t('about.devTitle')}</h2>
    <div class="card dev-card">
      <div class="dev">
        <span class="avatar" style="--s:48px">${initials(DEVELOPER.name)}</span>
        <div class="grow"><strong>${esc(DEVELOPER.name)}</strong><small>${t('about.devRole')}</small></div>
      </div>
      <p class="expert">${icon('users')}<span>${t('about.expert')}</span></p>
    </div>
    <div class="about-actions">
      <a class="btn primary" href="${contactHref()}">${icon('mail')} ${t('about.contact')}</a>
      <a class="btn ghost" href="${feedbackHref()}">${icon('chat')} ${t('about.feedback')}</a>
    </div>
    <p class="muted small center" dir="ltr">${DEVELOPER.email}</p>

    <p class="about-foot muted small">${t('about.privacy')}<br>${t('about.version', { v: APP_VERSION })} · ${t('about.maps')}</p>
  </div>`;
}

// ---------- settings ----------
function viewSettings() {
  renderTop(t('nav.settings'));
  app.innerHTML = `<div class="page narrow">
    <h1 class="h1">${t('nav.settings')}</h1>
    <div class="card settings">
      <div class="set-row"><span>${icon('globe')} ${t('settings.lang')}</span>
        <div class="seg two compact" id="lang">
          <button data-v="ar" class="${lg() === 'ar' ? 'on' : ''}">العربية</button>
          <button data-v="en" class="${lg() === 'en' ? 'on' : ''}">English</button>
        </div></div>
      <button class="set-row" id="out"><span>${icon('logout', 'flip-rtl')} ${t('settings.logout')}</span>${icon('chev', 'flip')}</button>
      <button class="set-row danger-text" id="del"><span>${icon('trash')} ${t('settings.delete')}</span>${icon('chev', 'flip')}</button>
    </div></div>`;

  $$('#lang button').forEach(b => b.onclick = async () => {
    setLang(b.dataset.v); applyLang();
    me = await api('PATCH', '/api/me', { lang: b.dataset.v }).catch(() => me);
    viewSettings();
  });
  $('#out').onclick = async () => { await api('POST', '/api/auth/logout'); me = null; go('#/login'); };
  $('#del').onclick = async () => {
    const done = await dialog({
      title: t('settings.deleteTitle'), body: t('settings.deleteBody'), ok: t('settings.deleteGo'), danger: true,
      input: { type: 'password', placeholder: t('password') },
      onOk: pw => api('DELETE', '/api/me', { password: pw }), // wrong password → error shown in the dialog
    });
    if (!done) return;
    clearDraft(); me = null; toast(t('settings.deleted')); go('#/login');
  };
}

// ---------- boot ----------
(async () => {
  try { me = await (await fetch('/api/me', { credentials: 'same-origin' })).json(); if (!me.id) me = null; } catch { me = null; }
  if (me) setLang(me.lang);
  applyLang();
  render();
})();
