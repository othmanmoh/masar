// PDF report for one survey. Built as A4 pages in HTML, captured with html2canvas, packed into a PDF with jsPDF.
// (Captured as images so Arabic text is shaped by the browser exactly as on screen.)
import { SECTIONS, QUESTIONS, band } from './questions.js';
import { t, getLang } from './i18n.js';
import { icon } from './icons.js';

const LIBS = [
  'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
];
const C = { ink: '#1B1F1D', muted: '#6A706C', line: '#E3E0D7', soft: '#F1EFE8', accent: '#1F5A47', accentSoft: '#E1ECE6', marking: '#F2C230',
  good: '#2F7A55', improve: '#C27A12', high: '#B6412E', none: '#8B908C' };
const PAGE_W = 794, PAGE_H = 1123; // A4 at 96 dpi

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const lg = () => getLang();
const bandColor = s => C[band(s)];
const ic = (name, color = C.accent, size = 18) => icon(name).replace('class="ic ', `width="${size}" height="${size}" class="ic `).replace(/currentColor/g, color);
const logo = (size, bg = C.accent) => `<svg width="${size}" height="${size}" viewBox="0 0 32 32"><rect width="32" height="32" rx="9" fill="${bg}"/>
  <path d="M8.5 26L13.5 6M23.5 26L18.5 6" stroke="#F6F4EE" stroke-width="2" stroke-linecap="round"/>
  <path d="M16 8v2M16 13.5v3M16 20.5v4" stroke="${C.marking}" stroke-width="2" stroke-linecap="round"/></svg>`;
const fmtDate = ts => new Intl.DateTimeFormat(lg() + '-u-nu-latn', { day: 'numeric', month: 'long', year: 'numeric' }).format(ts);
const fmtLen = m => (m >= 1000 ? (m / 1000).toFixed(2) + ' ' + t('km') : Math.round(m) + ' ' + t('m'));

function loadScript(src) {
  return new Promise((resolve, reject) => {
    if ([...document.scripts].some(s => s.src === src)) return resolve();
    const s = document.createElement('script');
    s.src = src; s.onload = resolve; s.onerror = () => reject(new Error('lib'));
    document.head.appendChild(s);
  });
}

// ---------- static map of the surveyed stretch (tiles drawn on a canvas) ----------
async function staticMap(geometry, w, h) {
  const TILE = 256;
  const project = ([lat, lng], z) => {
    const s = TILE * 2 ** z, r = lat * Math.PI / 180;
    return [(lng + 180) / 360 * s, (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * s];
  };
  let z = 18;
  for (; z > 3; z--) { // largest zoom where the stretch fits with some margin
    const pts = geometry.map(p => project(p, z));
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    if (Math.max(...xs) - Math.min(...xs) < w * 0.7 && Math.max(...ys) - Math.min(...ys) < h * 0.7) break;
  }
  const pts = geometry.map(p => project(p, z));
  const cx = (Math.min(...pts.map(p => p[0])) + Math.max(...pts.map(p => p[0]))) / 2;
  const cy = (Math.min(...pts.map(p => p[1])) + Math.max(...pts.map(p => p[1]))) / 2;
  const ox = cx - w / 2, oy = cy - h / 2;

  const scale = 2;
  const canvas = document.createElement('canvas');
  canvas.width = w * scale; canvas.height = h * scale;
  const g = canvas.getContext('2d');
  g.scale(scale, scale);
  g.fillStyle = '#D9D6CC'; g.fillRect(0, 0, w, h);

  const urls = [
    (x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`,
    (x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/${z}/${y}/${x}`,
  ];
  const load = src => new Promise(res => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });
  for (const url of urls) {
    const jobs = [];
    for (let tx = Math.floor(ox / TILE); tx <= Math.floor((ox + w) / TILE); tx++)
      for (let ty = Math.floor(oy / TILE); ty <= Math.floor((oy + h) / TILE); ty++)
        jobs.push(load(url(tx, ty)).then(img => img && g.drawImage(img, tx * TILE - ox, ty * TILE - oy, TILE, TILE)));
    await Promise.all(jobs);
  }
  const local = pts.map(([x, y]) => [x - ox, y - oy]);
  const stroke = (color, width) => {
    g.beginPath(); local.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.strokeStyle = color; g.lineWidth = width; g.lineCap = 'round'; g.lineJoin = 'round'; g.stroke();
  };
  if (local.length > 1) { stroke('rgba(27,31,29,.45)', 10); stroke(C.marking, 6); }
  const dot = ([x, y], fill) => { g.beginPath(); g.arc(x, y, 7, 0, Math.PI * 2); g.fillStyle = fill; g.fill(); g.lineWidth = 3; g.strokeStyle = '#fff'; g.stroke(); };
  dot(local[0], C.good);
  if (local.length > 1) dot(local[local.length - 1], C.high);
  try { return canvas.toDataURL('image/jpeg', 0.9); } catch { return null; }
}

// ---------- report content, as a list of blocks that flow onto pages ----------
function ring(score, size = 132) {
  const r = 52, c = 2 * Math.PI * r, v = score ?? 0;
  return `<svg width="${size}" height="${size}" viewBox="0 0 120 120">
    <circle cx="60" cy="60" r="${r}" fill="none" stroke="${C.soft}" stroke-width="11"/>
    <circle cx="60" cy="60" r="${r}" fill="none" stroke="${bandColor(score)}" stroke-width="11" stroke-linecap="round"
      stroke-dasharray="${(c * v) / 100} ${c}" transform="rotate(-90 60 60)"/>
    <text x="60" y="60" text-anchor="middle" dominant-baseline="central" font-family="IBM Plex Sans Arabic, sans-serif" font-size="34" font-weight="700" fill="${C.ink}">${score ?? '—'}</text>
  </svg>`;
}
const chip = (text, color) => `<span class="rp-chip" style="background:${color}">${esc(text)}</span>`;
const answerChip = v => v ? chip(t('ans.' + v), { yes: C.good, no: C.high, na: C.na || C.none }[v]) : '—';

function blocks(s, me, mapImg) {
  const L = lg();
  const counts = { yes: 0, no: 0, na: 0 };
  Object.values(s.answers).forEach(a => counts[a.v]++);
  const ai = s.ai || { interventions: [], partners: [] };
  const out = [];

  // cover
  const meta = [
    [t('report.date'), fmtDate(s.createdAt)],
    [t('scan.period'), t('period.' + s.period)],
    [t('report.surveyor'), s.ownerName],
    [t('report.length'), s.lengthM ? fmtLen(s.lengthM) : '—'],
    [t('report.place'), s.place || '—'],
    [t('report.coords'), `<span dir="ltr">${s.geometry[0][0].toFixed(5)}, ${s.geometry[0][1].toFixed(5)}</span>`],
  ];
  out.push(`<section class="rp-cover">
    <div class="rp-cover-band">
      <div class="rp-cover-top">${logo(40, 'rgba(255,255,255,.14)')}<div><b>${t('app')}</b><small>${t('tagline')}</small></div>
        <span class="rp-doc">${t('report.title')}</span></div>
      <h1>${esc(s.street)}</h1>
      <div class="rp-road"></div>
    </div>
    <div class="rp-meta">${meta.map(([k, v]) => `<div><small>${k}</small><b>${typeof v === 'string' && v.startsWith('<') ? v : esc(v)}</b></div>`).join('')}</div>
  </section>`);

  // overall score
  out.push(`<section class="rp-score">
    ${ring(s.score)}
    <div class="rp-score-text">
      <small>${t('report.overall')}</small>
      <h2 style="color:${bandColor(s.score)}">${t('band.' + band(s.score))}</h2>
      ${ai.summary ? `<p>${esc(ai.summary)}</p>` : ''}
      <div class="rp-counts">
        <span>${chip(counts.yes, C.good)} ${t('ans.yes')}</span>
        <span>${chip(counts.no, C.high)} ${t('ans.no')}</span>
        <span>${chip(counts.na, C.none)} ${t('ans.na')}</span>
      </div>
    </div>
  </section>`);

  // criteria
  out.push(`<section><h3 class="rp-h">${ic('layers')} ${t('report.criteria')}</h3>
    <table class="rp-crit">${SECTIONS.map(x => {
      const v = s.sections[x.id];
      return `<tr><td class="rp-crit-name">${ic(x.icon, C.accent, 17)} ${x.title[L]}</td>
        <td class="rp-crit-bar"><div><i style="width:${v ?? 0}%;background:${bandColor(v)}"></i></div></td>
        <td class="rp-crit-num" style="color:${bandColor(v)}">${v ?? '—'}</td>
        <td class="rp-crit-band">${v == null ? t('report.notObserved') : t('band.' + band(v))}</td></tr>`;
    }).join('')}</table>
    <p class="rp-note">${t('report.method')}</p></section>`);

  // map
  if (mapImg) out.push(`<section><h3 class="rp-h">${ic('pin')} ${t('report.location')}</h3>
    <img class="rp-map" src="${mapImg}" alt="">
    <p class="rp-legend"><span><i style="background:${C.good}"></i>${t('report.start')}</span><span><i style="background:${C.high}"></i>${t('report.end')}</span>
      <span><i class="line" style="background:${C.marking}"></i>${t('report.stretch')}${s.lengthM ? ' · ' + fmtLen(s.lengthM) : ''}</span></p></section>`);

  // interventions
  if (ai.interventions.length) {
    out.push(`<h3 class="rp-h rp-h-break">${ic('check')} ${t('recs.title')}</h3>`);
    ai.interventions.forEach((r, i) => {
      const qs = (r.fixes || []).map(id => QUESTIONS.find(q => q.id === id)).filter(Boolean);
      out.push(`<section class="rp-rec"><span class="rp-num">${i + 1}</span><div>
        <h4>${esc(r.title)}</h4><p>${esc(r.action)}</p>
        <div class="rp-tags"><span>${t('cost.' + r.cost)}</span>${r.timeframe ? `<span>${esc(r.timeframe)}</span>` : ''}</div>
        ${qs.length ? `<div class="rp-fixes"><b>${t('recs.fixes')}</b> ${qs.map(q => esc(q[L])).join(' · ')}</div>`
          : r.addresses ? `<div class="rp-fixes">${esc(r.addresses)}</div>` : ''}
      </div></section>`);
    });
  }
  // success + advice
  if (ai.interventions.some(r => r.success)) out.push(`<section><h3 class="rp-h">${ic('check', C.good)} ${t('recs.successTitle')}</h3>
    <table class="rp-table">${ai.interventions.filter(r => r.success).map(r => `<tr><td class="rp-w35"><b>${esc(r.title)}</b></td><td>${esc(r.success)}</td></tr>`).join('')}</table></section>`);
  if (ai.advice) out.push(`<section class="rp-advice">${ic('pin', '#8A6A10')}<div><b>${t('recs.advice')}</b><p>${esc(ai.advice)}</p></div></section>`);
  if (ai.partners?.length) out.push(`<section><h3 class="rp-h">${ic('users')} ${t('recs.partners')}</h3>
    <table class="rp-table">${ai.partners.map(p => `<tr><td class="rp-w35"><b>${esc(p.name)}</b></td><td>${esc(p.role)}</td></tr>`).join('')}</table></section>`);

  // answers, one block per criterion
  out.push(`<h3 class="rp-h rp-h-break">${ic('history')} ${t('report.answers')}</h3>`);
  SECTIONS.forEach(x => {
    const v = s.sections[x.id];
    out.push(`<section class="rp-ans">
      <div class="rp-ans-head">${ic(x.icon, '#fff', 16)}<b>${x.title[L]}</b><span>${v ?? '—'}</span></div>
      <table>${x.questions.map((q, i) => {
        const a = s.answers[q.id];
        const n = (a?.photos || []).length;
        return `<tr><td class="rp-qn">${i + 1}</td><td>${esc(q[L])}${n ? ` <small class="rp-ph">${ic('camera', C.muted, 13)} ${n}</small>` : ''}</td><td class="rp-qa">${answerChip(a?.v)}</td></tr>`;
      }).join('')}</table></section>`);
  });
  if (s.notes) out.push(`<section><h3 class="rp-h">${ic('history')} ${t('scan.notes')}</h3><p class="rp-notes">${esc(s.notes)}</p></section>`);

  // photos, two per row
  const photos = QUESTIONS.flatMap(q => (s.answers[q.id]?.photos || []).map(p => ({ p, q })));
  if (photos.length) {
    out.push(`<h3 class="rp-h rp-h-break">${ic('camera')} ${t('report.photos')} <small>(${photos.length})</small></h3>`);
    for (let i = 0; i < photos.length; i += 2) {
      out.push(`<section class="rp-photos">${photos.slice(i, i + 2).map(({ p, q }) => `<figure>
        <div class="rp-photo" style="background-image:url('${esc(p)}')"></div>
        <figcaption>${answerChip(s.answers[q.id]?.v)} <b>${esc(SECTIONS.find(x => x.id === q.section).title[L])}</b> — ${esc(q[L])}</figcaption></figure>`).join('')}</section>`);
    }
  }
  out.push(`<section class="rp-end">${t('report.endNote', { name: esc(me?.name || s.ownerName) })}</section>`);
  return out;
}

// ---------- pages ----------
const css = `
.rp-root{position:absolute;left:0;top:0;width:${PAGE_W}px;z-index:1;font-family:'IBM Plex Sans Arabic',sans-serif;color:${C.ink}}
.rp-page{position:relative;width:${PAGE_W}px;height:${PAGE_H}px;background:#fff;overflow:hidden;margin-bottom:20px}
.rp-head{position:absolute;top:0;left:0;right:0;height:56px;padding:0 48px;display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid ${C.line};font-size:12px;color:${C.muted}}
.rp-head b{color:${C.ink};font-size:13px}
.rp-head .rp-brand{display:flex;align-items:center;gap:8px}
.rp-foot{position:absolute;bottom:0;left:0;right:0;height:44px;padding:0 48px;display:flex;align-items:center;justify-content:space-between;border-top:1px solid ${C.line};font-size:11px;color:${C.muted}}
.rp-foot .rp-dashes{width:60px;height:3px;background:repeating-linear-gradient(90deg,${C.marking} 0 8px,transparent 8px 14px)}
.rp-body{position:absolute;top:76px;left:48px;right:48px;bottom:60px;display:flex;flex-direction:column;gap:18px}
.rp-body>*{flex-shrink:0}
.rp-page.first .rp-body{top:0;left:0;right:0}
.rp-page.first .rp-body>*:not(.rp-cover){margin:0 48px}
section{break-inside:avoid}
.rp-cover-band{background:${C.accent};color:#fff;padding:34px 48px 40px;position:relative}
.rp-cover-top{display:flex;align-items:center;gap:12px}
.rp-cover-top b{display:block;font-size:18px}
.rp-cover-top small{display:block;font-size:12px;opacity:.75}
.rp-doc{margin-inline-start:auto;font-size:12px;padding:2px 12px 8px;line-height:18px;border:1px solid rgba(255,255,255,.35);border-radius:99px}
.rp-cover h1{margin:30px 0 0;font-size:40px;line-height:1.25;font-weight:700}
.rp-road{position:absolute;bottom:14px;left:48px;right:48px;height:4px;background:repeating-linear-gradient(90deg,${C.marking} 0 22px,transparent 22px 38px);opacity:.9}
.rp-meta{display:grid;grid-template-columns:repeat(3,1fr);gap:0;margin:0 48px!important;border:1px solid ${C.line};border-top:none;border-radius:0 0 14px 14px}
.rp-meta div{padding:9px 16px 15px;border-top:1px solid ${C.line}}
.rp-meta div:not(:nth-child(3n+1)){border-inline-start:1px solid ${C.line}}
.rp-meta small{display:block;font-size:11px;color:${C.muted}}
.rp-meta b{display:block;font-size:14px;font-weight:600;margin-top:2px}
.rp-score{display:flex;align-items:center;gap:26px;padding:20px 24px;border:1px solid ${C.line};border-radius:16px;background:#FCFBF8}
.rp-score small{font-size:12px;color:${C.muted}}
.rp-score h2{margin:2px 0 6px;font-size:26px}
.rp-score p{margin:0 0 12px;font-size:14px;line-height:1.75}
.rp-counts{display:flex;gap:18px;font-size:13px;color:${C.muted}}
.rp-chip{display:inline-block;min-width:26px;padding:0 9px 6px;border-radius:99px;color:#fff;font-weight:700;font-size:12px;text-align:center;line-height:18px;vertical-align:middle}
.rp-h{display:flex;align-items:center;gap:8px;margin:4px 0 10px;font-size:18px;font-weight:700;color:${C.ink};padding-bottom:14px;border-bottom:2px solid ${C.accent}}
.rp-h small{font-size:13px;color:${C.muted};font-weight:500}
.rp-crit{width:100%;border-collapse:collapse;font-size:13.5px}
.rp-crit td{padding:4px 0 10px;border-bottom:1px solid ${C.line}}
.rp-crit-name{width:30%;white-space:nowrap}
.rp-crit-name svg{vertical-align:-3px;margin-inline-end:6px}
.rp-crit-bar div{height:9px;background:${C.soft};border-radius:5px;overflow:hidden;margin:0 14px}
.rp-crit-bar i{display:block;height:100%;border-radius:5px}
.rp-crit-num{width:44px;font-weight:700;text-align:center;font-size:15px}
.rp-crit-band{width:120px;color:${C.muted};font-size:12px}
.rp-note{margin:8px 0 0;font-size:11.5px;color:${C.muted};line-height:1.7}
.rp-map{display:block;width:100%;height:290px;object-fit:cover;border-radius:12px;border:1px solid ${C.line}}
.rp-legend{display:flex;gap:18px;margin:8px 0 0;font-size:12px;color:${C.muted}}
.rp-legend span{display:inline-flex;align-items:center;gap:6px}
.rp-legend i{width:11px;height:11px;border-radius:50%;border:2px solid #fff;box-shadow:0 0 0 1px ${C.line}}
.rp-legend i.line{width:22px;height:5px;border-radius:3px;border:none;box-shadow:none}
.rp-rec{display:flex;gap:14px;padding:14px 16px;border:1px solid ${C.line};border-radius:14px}
.rp-num{flex:none;width:30px;height:30px;border-radius:50%;background:${C.accentSoft};color:${C.accent};font-weight:700;display:flex;align-items:center;justify-content:center;font-size:14px;padding-bottom:5px;box-sizing:border-box}
.rp-rec h4{margin:2px 0 4px;font-size:15.5px}
.rp-rec p{margin:0;font-size:13.5px;line-height:1.75}
.rp-tags{display:flex;gap:6px;margin-top:8px}
.rp-tags span{font-size:11.5px;padding:0 10px 6px;line-height:18px;border-radius:99px;background:${C.accentSoft};color:${C.accent};font-weight:600}
.rp-fixes{margin-top:8px;font-size:12px;color:${C.muted};line-height:1.7}
.rp-table{width:100%;border-collapse:collapse;font-size:13px}
.rp-table td{padding:6px 10px 12px;border-bottom:1px solid ${C.line};vertical-align:top;line-height:1.7}
.rp-table tr:nth-child(odd) td{background:#FAF9F5}
.rp-w35{width:35%}
.rp-advice{display:flex;gap:12px;padding:14px 16px;border-radius:14px;background:#FBF6E4;border:1px solid #EADFB8}
.rp-advice b{font-size:13px;color:#6E5410}
.rp-advice p{margin:2px 0 0;font-size:13.5px;line-height:1.75}
.rp-ans{border:1px solid ${C.line};border-radius:12px;overflow:hidden}
.rp-ans-head{display:flex;align-items:center;gap:8px;padding:6px 14px 11px;background:${C.accent};color:#fff;font-size:14px}
.rp-ans-head span{margin-inline-start:auto;background:rgba(255,255,255,.18);padding:0 10px 6px;line-height:18px;border-radius:99px;font-weight:700}
.rp-ans table{width:100%;border-collapse:collapse;font-size:12.5px}
.rp-ans td{padding:4px 12px 10px;border-top:1px solid ${C.line};line-height:1.6;vertical-align:middle}
.rp-ans tr:nth-child(even) td{background:#FAF9F5}
.rp-qn{width:22px;color:${C.muted};text-align:center}
.rp-qa{width:120px;text-align:end;white-space:nowrap}
.rp-qa .rp-chip,.rp-counts .rp-chip,.rp-photos figcaption .rp-chip{position:relative;top:4px}
.rp-ph{color:${C.muted};white-space:nowrap}
.rp-ph svg{vertical-align:-2px}
.rp-notes{margin:0;font-size:13.5px;line-height:1.8;white-space:pre-wrap;padding:12px 14px;background:#FAF9F5;border-radius:10px}
.rp-photos{display:grid;grid-template-columns:1fr 1fr;gap:14px}
.rp-photos figure{margin:0}
.rp-photo{height:220px;border-radius:10px;background-size:cover;background-position:center;border:1px solid ${C.line}}
.rp-photos figcaption{font-size:11.5px;color:${C.muted};margin-top:6px;line-height:1.6}
.rp-photos figcaption b{color:${C.ink}}
.rp-end{margin-top:6px;padding-top:12px;border-top:1px dashed ${C.line};font-size:11.5px;color:${C.muted};text-align:center}
`;

function newPage(root, n, s) {
  const p = document.createElement('div');
  p.className = 'rp-page' + (n === 1 ? ' first' : '');
  p.innerHTML = `${n === 1 ? '' : `<div class="rp-head"><span class="rp-brand">${logo(22)}<b>${t('app')}</b> · ${t('report.title')}</span><span>${esc(s.street)}</span></div>`}
    <div class="rp-body"></div>
    <div class="rp-foot"><span class="rp-dashes"></span><span class="rp-pn"></span><span>${t('report.generated', { date: fmtDate(Date.now()) })}</span></div>`;
  root.appendChild(p);
  return p;
}

function paginate(root, list, s) {
  let n = 1, page = newPage(root, n, s), body = page.querySelector('.rp-body');
  const fits = () => body.scrollHeight <= body.clientHeight + 1;
  list.forEach((html, i) => {
    const tmp = document.createElement('div');
    tmp.innerHTML = html.trim();
    const el = tmp.firstElementChild;
    body.appendChild(el);
    // a heading that would end up alone at the bottom moves on with the next block
    const isHeading = el.classList.contains('rp-h');
    if (!fits() || (isHeading && i + 1 < list.length && body.clientHeight - el.offsetTop - el.offsetHeight < 140)) {
      if (body.children.length > 1) {
        el.remove();
        page = newPage(root, ++n, s); body = page.querySelector('.rp-body');
        body.appendChild(el);
      }
    }
  });
  const pages = [...root.querySelectorAll('.rp-page')];
  pages.forEach((p, i) => (p.querySelector('.rp-pn').textContent = t('report.page', { a: i + 1, b: pages.length })));
  return pages;
}

const waitImages = root => Promise.all([...root.querySelectorAll('img')].map(img => img.complete ? 0 : new Promise(r => { img.onload = img.onerror = r; })));
function waitBackgrounds(root) {
  const urls = [...root.querySelectorAll('.rp-photo')].map(d => d.style.backgroundImage.slice(5, -2));
  return Promise.all(urls.map(u => new Promise(r => { const i = new Image(); i.onload = i.onerror = r; i.src = u; })));
}

export async function downloadReport(survey, me, onStep = () => {}) {
  onStep('libs');
  await Promise.all(LIBS.map(loadScript));
  onStep('map');
  const mapImg = await staticMap(survey.geometry, PAGE_W - 96, 290).catch(() => null);

  const style = document.createElement('style'); style.textContent = css;
  const root = document.createElement('div'); root.className = 'rp-root'; root.dir = lg() === 'ar' ? 'rtl' : 'ltr'; root.lang = lg();
  document.head.appendChild(style); document.body.appendChild(root);
  const scrollY = window.scrollY;
  try {
    await document.fonts.ready;
    // lay out the pages (photos must be loaded first so heights are right)
    const list = blocks(survey, me, mapImg);
    onStep('layout');
    const pages = paginate(root, list, survey);
    await waitImages(root); await waitBackgrounds(root);

    window.scrollTo(0, 0);
    const { jsPDF } = window.jspdf;
    const pdf = new jsPDF({ unit: 'pt', format: 'a4', compress: true });
    for (const [i, p] of pages.entries()) {
      onStep('page', i + 1, pages.length);
      const canvas = await window.html2canvas(p, { scale: 2, useCORS: true, backgroundColor: '#ffffff', logging: false, windowWidth: PAGE_W, scrollX: 0, scrollY: 0 });
      if (i) pdf.addPage();
      pdf.addImage(canvas.toDataURL('image/jpeg', 0.9), 'JPEG', 0, 0, 595.28, 841.89, undefined, 'FAST');
    }
    pdf.setProperties({ title: `${t('report.title')} — ${survey.street}`, author: survey.ownerName, creator: t('app') });
    const d = new Date(survey.createdAt);
    const ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    pdf.save(`${t('report.file')}-${survey.street.replace(/[\\/:*?"<>|]+/g, ' ').trim()}-${ymd}.pdf`);
  } finally {
    root.remove(); style.remove();
    window.scrollTo(0, scrollY);
  }
}
