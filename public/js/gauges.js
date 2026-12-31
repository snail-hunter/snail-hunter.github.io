// The plain gauge lists, one page per state (body data-state). Same data as the dashboard: data/runs.json, data/live.json and the newest USGS readings.
(async () => {
'use strict';
const $ = s => document.querySelector(s), L = Lib, now = () => Date.now() / 1000, H = L.HOUR;
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (v, u) => u === 'ft' ? v.toFixed(1) : (v >= 1000 ? Math.round(v / 10) * 10 : Math.round(v)).toLocaleString('en-US');
const age = s => s < 90 * 60 ? `${Math.max(1, Math.round(s / 60))} min ago` : s < 48 * H ? `${Math.round(s / H)} hr ago` : `${Math.round(s / 86400)} days ago`;
const notes = {}, notice = (k, t) => { notes[k] = t; const v = Object.values(notes).filter(Boolean), n = $('#notice'); n.hidden = !v.length; n.textContent = v.join('  '); };
let mine = {}, own = {}; try { const s = JSON.parse(localStorage.getItem('river-board-v1')); mine = s.ranges || {}; own = s.corr || {}; } catch (e) {}
const NAMES = { OR: 'Oregon', WA: 'Washington', CA: 'California' }; const state = document.body.dataset.state; let list = [], ests = [], live = { gauges: {} }, J, hy = null;

const json = async f => { const r = await fetch(`data/${f}.json`, { cache: 'no-cache' }); if (!r.ok) throw Error(f); return r.json(); };
try { J = await json('runs'); } catch (e) { $('#out').innerHTML = '<p>The gauge list could not be loaded. Reload the page to try again.</p>'; return; }
try { hy = await json('hydro'); } catch (e) {}

// One entry per gauge and unit, with the runs that are judged from it.
const by = {}; for (const r of J.runs) { if (J.gauges[r.gauge].none) continue; const k = r.gauge.split('@')[0] + r.unit; (by[k] = by[k] || { id: r.gauge, unit: r.unit, runs: [] }).runs.push({ ...r, ...(mine[r.id] ? { ...mine[r.id], mine: true } : {}) }); }
const most = a => { const c = {}; for (const x of a) if (x) c[x] = (c[x] || 0) + 1; return Object.keys(c).sort((x, y) => c[y] - c[x])[0]; };
const hucName = h => { const d = h && hy.drainages.find(x => x.id === h); return d ? d.name : 'Other'; };
for (const k in by) { const g = by[k], m = J.gauges[g.id], own = g.runs.filter(r => r.link !== 'indirect'), use = own.length ? own : g.runs; const huc = hy && most(use.map(r => (hy.runs[r.id] || {}).h)), d = hucName(huc);
  const usgs = m.usgs && { t: `USGS ${m.usgs}`, u: `https://waterdata.usgs.gov/monitoring-location/USGS-${m.usgs}/` }, noaa = m.nws && { t: `NOAA ${m.nws}`, u: `https://water.noaa.gov/gauges/${m.nws.toLowerCase()}` };
  const src = /^\d/.test(g.id) ? [usgs, noaa] : [noaa, usgs]; // the first is where our reading comes from
  list.push({ ...g, name: L.gaugeName(m.name), state: most(use.map(r => r.state)), drainage: d, src: src.filter(Boolean), text: [L.gaugeName(m.name), m.name, m.usgs, m.nws, d, ...g.runs.map(r => r.river + ' ' + r.section)].join(' ').toLowerCase() }); }
// Runs with no gauge of their own: their flow is worked out from the 3 nearest live gauges (see Lib.estimate).
if (hy) for (const r of J.runs) if (L.needsEst(r, J.gauges, hy)) { const h = hy.runs[r.id]; ests.push({ r, t: { ...h, at: [r.lat, r.lon] }, state: r.state, drainage: hucName(h.h), name: r.river + r.section, text: `${r.river} ${r.section} ${hucName(h.h)}`.toLowerCase() }); }
ests.sort((a, b) => a.drainage.localeCompare(b.drainage) || a.name.localeCompare(b.name));
list.sort((a, b) => a.drainage.localeCompare(b.drainage) || a.name.localeCompare(b.name));

function row(g) {
  const o = live.gauges[g.id], obs = o ? o.obs : [], z = obs[obs.length - 1], a = z ? now() - z[0] : null, dead = a == null || a > 24 * H, tr = dead ? null : L.trend(obs);
  const lv = dead ? '<span class="mute">No current reading</span>' : `${num(z[1], g.unit)} <small>${g.unit}</small>`;
  const ch = tr == null ? '' : Math.abs(tr) <= 0.03 ? 'steady' : `${tr > 0 ? '▲ up' : '▼ down'} ${Math.round(Math.abs(tr) * 100)}%`;
  const runs = g.runs.map(r => { if (own[r.id] && hy && L.needsEst(r, J.gauges, hy)) return `<a class="rn" href="./#run=${encodeURIComponent(r.id)}"><i style="background:#8b96ab"></i>${esc(r.river)}: ${esc(r.section)} <span>Uses your own correlation: open to see it</span></a>${places(r)}`; const s = L.status(r, o, now()), rg = r.low == null ? '' : r.high == null ? `, ${num(r.low, r.unit)}+` : `, ${num(r.low, r.unit)} to ${num(r.high, r.unit)}`; return `<a class="rn" href="./#run=${encodeURIComponent(r.id)}"><i style="background:${s.colour}"></i>${esc(r.river)}: ${esc(r.section)} <span>${esc(s.label)}${rg}</span></a>${places(r)}`; }).join('');
  return `<tr class="r"><td class="nm"><a class="name" href="${g.src[0].u}" target="_blank" rel="noopener">${esc(g.name)}</a><span class="ids">${g.src.map(s => `<a href="${s.u}" target="_blank" rel="noopener">${esc(s.t)}</a>`).join(', ')}</span></td><td class="lv">${lv}</td><td class="ch">${ch}</td><td class="rd${a > L.STALE ? ' old' : ''}">${a == null ? '' : age(a)}</td><td class="rs">${runs}</td></tr>`;
}
const places = r => { const x = L.access(r); return x ? `<span class="pl">${[['Put-in', x.putin], ['Takeout', x.takeout]].map(([w, e]) => `<a href="${e.url}" target="_blank" rel="noopener" aria-label="${w}${e.known ? '' : ', our estimate'}, ${esc(r.river)}: ${esc(r.section)}, on Google Maps">${w}${e.known ? '' : ' (est.)'}</a>`).join('')}</span>` : ''; };
const r2s = v => (v >= 10 ? +v.toPrecision(2) : Math.round(v)).toLocaleString('en-US');
function estRow({ r, t }) {
  const e = L.estimate(t, hy, live.near || {}, now()), name = `<td class="nm"><a class="name" href="./#run=${encodeURIComponent(r.id)}">${esc(r.river)}</a><span class="ids">${esc(r.section)}</span>${places(r)}</td>`;
  if (!e) return `<tr class="r e">${name}<td class="lv mute">Not possible now</td><td class="lk"></td><td class="rs">Fewer than three nearby gauges have a fresh reading.</td></tr>`;
  return `<tr class="r e">${name}<td class="lv">≈ ${r2s(e.v)} <small>cfs</small></td><td class="lk">${r2s(e.lo)} to ${r2s(e.hi)}</td><td class="rs">${e.parts.map(p => `<span class="pt"><a href="https://waterdata.usgs.gov/monitoring-location/USGS-${p.g.id}/" target="_blank" rel="noopener">${esc(L.gaugeName(p.g.n))}</a> <span>${r2s(p.v)} cfs × ${p.f < 0.1 ? p.f.toPrecision(1) : p.f.toFixed(2)} = ${r2s(p.est)}, counts ${Math.round(p.w * 100)}%, ${Math.round(p.k / 1.609)} mi away, read ${age(now() - p.t)}</span></span>`).join('')}</td></tr>`;
}
function table(cls, heads, rows, make) { let d = null, h = `<table class="g ${cls}"><thead><tr>${heads.map(([c, t]) => `<th class="${c}" scope="col">${t}</th>`).join('')}</tr></thead><tbody>`; for (const g of rows) { if (g.drainage !== d) { d = g.drainage; h += `<tr class="dr"><th colspan="${heads.length}" scope="colgroup">${esc(d)}</th></tr>`; } h += make(g); } return h + '</tbody></table>'; }
function draw() {
  const q = $('#q').value.trim(), words = q.toLowerCase().split(/\s+/).filter(Boolean), ok = g => words.every(w => g.text.includes(w)), here = g => g.state === state, G1 = list.filter(g => here(g) && ok(g)), E1 = ests.filter(g => here(g) && ok(g)), T = hy && hy.test; let h = '';
  const open = $('#how') && $('#how').open;
  if (G1.length) h += `<section><h2 id="measured">Measured</h2>${table('m', [['c1', 'Gauge'], ['c2', 'Level'], ['c3', 'Last 6 hours'], ['c4', 'Read'], ['', 'Runs and their range']], G1, row)}</section>`;
  if (E1.length) h += `<section><h2 id="estimated">Estimated, not measured</h2><p class="sm">These runs have no gauge of their own, or are judged from one on another stretch. We work out a flow near the put-in from the 3 nearest live gauges. It does not set the colours on the map.</p>
    <details id="how"${open ? ' open' : ''}><summary>How good are these?</summary><p class="sm">Each gauge's flow is multiplied by how much water USGS says the two streams normally carry this month, then the three are averaged, with closer gauges counting more.</p><p class="sm">We tested this by hiding ${T.gauges} real gauges, one at a time, for a year. For half of them, the typical day was within ${T.half} times the real flow. For 8 in 10 it was within ${T.most} times, which is the likely range shown. The typical correlation (r) was ${T.r}, where 1 is perfect. That is for the method as a whole, not for any one run.</p><p class="sm">It is weakest for small creeks, sudden local storms and snowmelt, and it does not know about dams or diversions.</p></details>
    ${table('est3', [['c1', 'Run'], ['c2', 'Estimate'], ['c3', 'Likely, cfs'], ['', 'The 3 gauges behind it']], E1, estRow)}</section>`;
  const away = words.length ? Object.keys(NAMES).filter(s => s !== state).map(s => [s, [...list, ...ests].filter(g => g.state === s && ok(g)).length]).filter(x => x[1]) : [];
  $('#out').innerHTML = (h || `<p>Nothing in ${NAMES[state]} matches. Try a shorter word.</p>`) + (away.length ? `<p class="away">Also found: ${away.map(([s, n]) => `<a href="gauges-${NAMES[s].toLowerCase()}.html?q=${encodeURIComponent(q)}">${n} in ${NAMES[s]}</a>`).join(', ')}</p>` : '');
  $('#jump').innerHTML = [G1.length && `<a href="#measured">${G1.length} gauge${G1.length === 1 ? '' : 's'}</a>`, E1.length && `<a href="#estimated">${E1.length} estimated flow${E1.length === 1 ? '' : 's'}</a>`].filter(Boolean).join(' and ');
}
async function load() { try { live = await json('live'); notice('load', ''); const bad = ['usgs', 'nwps', 'nearby'].filter(k => live.status[k] && !live.status[k].ok); notice('src', bad.length ? 'Some gauges could not be updated. Check the time beside each reading.' : ''); } catch (e) { notice('load', 'Readings could not be loaded. Check your connection.'); } }
// The newest USGS readings, asked for directly, so levels stay fresh between scheduled updates.
async function topUp() { if (document.hidden) return; await Promise.all([['cfs', '00060'], ['ft', '00065']].map(async ([u, code]) => { const ids = list.filter(g => g.unit === u && /^\d/.test(g.id)).map(g => g.id); if (!ids.length) return;
  try { const r = await fetch(`https://api.waterdata.usgs.gov/ogcapi/v1/collections/latest-continuous/items?f=json&skipGeometry=true&limit=500&parameter_code=${code}&properties=monitoring_location_id,time,value&monitoring_location_id=${ids.map(i => 'USGS-' + i.split('@')[0])}`); if (!r.ok) return;
    for (const { properties: p } of (await r.json()).features) { const n = p.monitoring_location_id.slice(5), g = live.gauges[ids.find(i => i.split('@')[0] === n)], t = Math.round(+new Date(p.time) / 1000); if (g && p.value != null && +p.value > -900 && (!g.obs.length || t > g.obs[g.obs.length - 1][0])) g.obs.push([t, +p.value]); } } catch (e) {} })); draw(); }
$('#q').value = new URLSearchParams(location.search).get('q') || ''; $('#q').oninput = draw;
await load(); draw(); topUp(); setInterval(() => load().then(draw).then(topUp), 15 * 60e3); setInterval(draw, 60e3);
document.addEventListener('visibilitychange', () => { if (!document.hidden) load().then(draw).then(topUp); });
})();
