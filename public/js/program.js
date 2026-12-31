// The correlation editor: lets a user write their own rule for a run without a gauge. The sums and checks are in lib.js (checkOwn, runOwn).
// app.js calls Program.open(run, hooks): saved() the current one or null, near() gauges by distance, read(g), rain(), start() starting numbers, save(c), remove().
window.Program = (() => {
'use strict';
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const L = Lib, ABC = L.ABC, copy = o => JSON.parse(JSON.stringify(o)), $ = s => document.querySelector(s);
const OUT = [['level', 'Low, medium or high'], ['in', 'In, too low or too high'], ['cfs', 'A flow in cfs'], ['ft', 'A gauge height in feet']];
let h, run, d, list;
const val = (v, u) => u === 'ft' ? v.toFixed(2) + ' ft' : (v >= 100 ? Math.round(v) : +v.toPrecision(3)).toLocaleString('en-US') + ' ' + u;
const key = g => g.id + '|' + g.u, blank = k => ({ x: k, op: '>=', v: null });
const opts = (a, v) => a.map(([k, n]) => `<option value="${esc(k)}"${k === v ? ' selected' : ''}>${esc(n)}</option>`).join('');
const box = (p, v, label, w = '') => `<input type="number" step="any" inputmode="decimal" data-p="${p}" value="${v == null ? '' : v}" aria-label="${esc(label)}"${w}>`;
const pick = (p, a, v, label) => `<select data-p="${p}" aria-label="${esc(label)}">${opts(a, v)}</select>`;
const inputs = () => [...d.g.map((g, i) => [ABC[i], `Gauge ${ABC[i]} (${g.u})`]), ['R', 'Rain, prior 24 h (in)']];

function open(r, hooks) { h = hooks; run = r; list = h.near(); const v = h.saved(), s = v && !L.checkOwn(v) ? v : null; const a = s ? null : h.start(); d = s ? copy(s) : { g: a.g.slice(0, 1), start: a, out: 'level', rules: [{ if: [{ x: 'A', op: '<', v: null }], then: 'low' }, { if: [{ x: 'A', op: '>=', v: null }], then: 'high' }], other: 'med' };
  d.m = d.m || d.g.map(() => null); d.rain = d.rain ?? 0; d.add = d.add ?? 0; d.low = d.low ?? null; d.high = d.high ?? null; draw(); const w = $('#program'); if (!w.open) w.showModal(); w.scrollTop = 0; }

function draw(focus) { const n = L.numeric(d), rn = h.rain(), used = d.g.map(key);
  const gauges = d.g.map((g, i) => { const opt = list.filter(x => key(x) === key(g) || !d.g.some(y => y.id === x.id)), z = h.read(g); return `<div class="pg"><b>${ABC[i]}</b><select data-g="${i}" aria-label="Gauge ${ABC[i]}">${opt.map(x => `<option value="${esc(key(x))}"${key(x) === key(g) ? ' selected' : ''}>${esc(x.n)}, ${x.mi} mi</option>`).join('')}</select>${d.g.length > 1 ? `<button type="button" class="btn sq" data-do="nog" data-i="${i}" aria-label="Remove gauge ${ABC[i]}">×</button>` : ''}<span class="mute sm">${z ? `Now ${val(z[1], g.u)}, read ${h.age(z[0])}` : 'No recent reading'}</span></div>`; }).join('');
  const then = (r, i) => n ? `<span>then</span>${pick(`rules.${i}.then.op`, [['*', 'multiply by'], ['+', 'add']], r.then.op, 'What to do')}${box(`rules.${i}.then.v`, r.then.v, 'Amount')}` : `<span>then</span>${pick(`rules.${i}.then`, L.CHOICES[d.out].map(k => [k, L.LEVELS[k][0]]), r.then, 'Result')}`;
  const rules = d.rules.map((r, i) => `<fieldset class="rule"><legend>Rule ${i + 1}</legend>${r.if.map((q, j) => `<div class="cond"><span>${j ? 'and' : 'If'}</span>${pick(`rules.${i}.if.${j}.x`, inputs(), q.x, 'Compare')}${pick(`rules.${i}.if.${j}.op`, [['>=', 'is at least'], ['<', 'is below']], q.op, 'How')}${box(`rules.${i}.if.${j}.v`, q.v, 'Number')}${r.if.length > 1 ? `<button type="button" class="btn sq" data-do="noif" data-i="${i}" data-j="${j}" aria-label="Remove this condition">×</button>` : ''}</div>`).join('')}<div class="cond then">${then(r, i)}</div>
    <div class="racts">${r.if.length < 4 ? `<button type="button" class="btn" data-do="if" data-i="${i}">And…</button>` : ''}${i ? `<button type="button" class="btn" data-do="up" data-i="${i}">Move up</button>` : ''}<button type="button" class="btn" data-do="norule" data-i="${i}">Remove rule</button></div></fieldset>`).join('');
  $('#program').innerHTML = `<h2>Your correlation</h2><p class="mute sm">${esc(run.river)}: ${esc(run.section)}. Only your dashboard uses this.</p>
  <h3>1. Gauges to use</h3>${gauges}${d.g.length < 3 && list.length > d.g.length ? '<button type="button" class="btn" data-do="g">Add a gauge</button>' : ''}
  <p class="sm">Rain in the prior 24 hours: <b>${rn ? rn.sum.toFixed(2) + ' in' : 'not available'}</b>${rn ? ` <span class="${rn.stale ? 'warn' : 'mute'}">${esc(rn.note)}</span>` : ''}</p>
  <h3>2. What the result should be</h3>${pick('out', OUT, d.out, 'Result type')}
  ${n ? `<h3>3. The sum</h3><div class="sum">${d.g.map((g, i) => `<label><span>Gauge ${ABC[i]} ×</span>${box('m.' + i, d.m[i], 'Multiply gauge ' + ABC[i] + ' by')}</label>`).join('')}<label><span>Rain, per inch</span>${box('rain', d.rain, 'Add for each inch of rain')}</label><label><span>Plus</span>${box('add', d.add, 'Always add')}</label></div><p class="mute sm">These are added together. Use 0 to leave one out.${d.auto && d.out === 'cfs' ? ' The starting numbers come from our automatic estimate for this month.' : ''}</p>
  <h3>4. When it is in</h3><div class="sum"><label><span>Too low below</span>${box('low', d.low, 'Too low below')}</label><label><span>Too high above</span>${box('high', d.high, 'Too high above')}</label></div><p class="mute sm">In ${d.out}. Leave both empty to show the estimate without judging it.</p>
  <h3>5. Adjustments, if any</h3><p class="mute sm">Every rule that is true changes the sum, from top to bottom.</p>` : '<h3>3. Rules</h3><p class="mute sm">Read from top to bottom. The first rule that is true decides.</p>'}
  ${rules}${d.rules.length < 8 ? `<button type="button" class="btn" data-do="rule">Add a rule</button>` : ''}
  ${n ? '' : `<label class="other"><span>If no rule is true</span>${pick('other', L.CHOICES[d.out].map(k => [k, L.LEVELS[k][0]]), d.other, 'If no rule is true')}</label>`}
  <div id="pnow" role="status"></div><div class="foot">${h.saved() ? '<button type="button" class="btn" data-do="del">Delete</button>' : ''}<button type="button" class="btn" data-do="x">Cancel</button><button type="button" class="btn main" data-do="save">Save</button></div>`;
  now(); if (focus) { const e = $('#program').querySelector(focus); if (e) e.focus(); } }

// What it says with today's readings, updated as you type.
function now(tried) { const rn = h.rain(), x = L.runOwn(clean(), h.read, rn, Date.now() / 1000), names = m => m.map(k => k === 'R' ? 'rain in the prior 24 hours' : 'gauge ' + k).join(' and '); let t;
  if (x.bad) t = `<b>Not ready yet.</b> ${esc(x.bad)}`; else if (x.miss) t = `<b>No answer right now:</b> no recent reading for ${names(x.miss)}. You can still save.`;
  else { const s = L.status(L.ownRun(run, clean(), x), null, Date.now() / 1000), why = x.hits.length ? `Rule ${x.hits.map(i => i + 1).join(', ')} ${x.hits.length > 1 ? 'are' : 'is'} true.` : d.rules.length ? 'No rule is true.' : ''; t = `Right now: <span class="res"><span class="bar" style="background:${s.colour}"></span><b>${x.v != null ? '≈ ' + val(x.v, d.out) + (d.low == null ? '' : ', ' + esc(s.label.toLowerCase())) : esc(s.label)}</b></span> <span class="mute">${why}</span>`; }
  const p = $('#pnow'); p.innerHTML = t; p.classList.toggle('warn', !!(tried && x.bad)); return x; }
// Only what the chosen result type uses is saved.
function clean() { const c = { g: d.g.map(g => ({ id: g.id, u: g.u })), out: d.out, rules: d.rules }; return L.numeric(d) ? { ...c, m: d.m, rain: d.rain, add: d.add, low: d.low, high: d.high } : { ...c, other: d.other }; }

function set(path, v) { const k = path.split('.'); let o = d; while (k.length > 1) o = o[k.shift()]; o[k[0]] = v; }
function onInput(e) { const p = e.target.dataset.p; if (!p || e.target.tagName !== 'INPUT') return; set(p, e.target.value === '' || !isFinite(e.target.value) ? null : +e.target.value); if (/^m\./.test(p)) d.auto = false; now(); }
function onChange(e) { const el = e.target; if (el.tagName !== 'SELECT') return; if (el.dataset.g) { const [id, u] = el.value.split('|'); d.g[+el.dataset.g] = { id, u }; d.auto = false; return draw(`[data-g="${el.dataset.g}"]`); }
  const p = el.dataset.p, was = d.out; set(p, el.value); if (p !== 'out') return now(); // a new result type keeps the conditions and resets what they lead to
  const n = L.numeric(d); if (n !== (was === 'cfs' || was === 'ft')) d.rules = n ? [] : [{ if: [{ x: 'A', op: '<', v: null }], then: 'low' }, { if: [{ x: 'A', op: '>=', v: null }], then: 'high' }]; d.low = d.high = null; if (d.out === 'ft' || was === 'ft') { d.m = d.g.map(() => null); d.rain = d.add = 0; d.auto = false; } if (d.start && d.g.length === 1 && key(d.g[0]) === key(d.start.g[0])) { if (d.out === 'cfs') { Object.assign(d, copy({ g: d.start.g, m: d.start.m, auto: d.start.auto })); } else { d.g = d.g.slice(0, 1); d.m = [null]; } } if (!n) { const C = L.CHOICES[d.out], fix = k => C.includes(k) ? k : C[C.length >> 1]; d.rules.forEach(r => r.then = fix(r.then)); d.other = fix(d.other); } draw('[data-p="out"]'); }
function onClick(e) { const b = e.target.closest('[data-do]'); if (!b) return; const i = +b.dataset.i, j = +b.dataset.j, w = $('#program'), y = w.scrollTop, a = b.dataset.do; let f = '[data-do="rule"]';
  if (a === 'x') return w.close(); if (a === 'del') { h.remove(); return w.close(); }
  if (a === 'save') { if (now(true).bad) { $('#pnow').scrollIntoView({ block: 'center' }); return; } h.save(copy(clean())); return w.close(); }
  if (a === 'g') { const x = list.find(x => !d.g.some(g => g.id === x.id)); d.g.push({ id: x.id, u: x.u }); d.m[d.g.length - 1] = 0; f = `[data-g="${d.g.length - 1}"]`; }
  if (a === 'nog') { const gone = ABC[i]; d.g.splice(i, 1); d.m.splice(i, 1); d.auto = false; for (const r of d.rules) r.if = r.if.filter(q => q.x !== gone).map(q => ({ ...q, x: ABC.indexOf(q.x) > i ? ABC[ABC.indexOf(q.x) - 1] : q.x })); d.rules = d.rules.filter(r => r.if.length); f = '[data-g="0"]'; }
  if (a === 'rule') { d.rules.push({ if: [blank('R')], then: L.numeric(d) ? { op: '*', v: null } : d.out === 'in' ? 'in' : 'med' }); f = `[data-p="rules.${d.rules.length - 1}.if.0.x"]`; }
  if (a === 'norule') d.rules.splice(i, 1); if (a === 'up') { d.rules.splice(i - 1, 0, d.rules.splice(i, 1)[0]); f = `[data-p="rules.${i - 1}.if.0.x"]`; }
  if (a === 'if') { d.rules[i].if.push(blank(d.rules[i].if.some(q => q.x === 'R') ? 'A' : 'R')); f = `[data-p="rules.${i}.if.${d.rules[i].if.length - 1}.x"]`; } if (a === 'noif') { d.rules[i].if.splice(j, 1); f = `[data-p="rules.${i}.if.0.x"]`; }
  draw(f); w.scrollTop = y; }
const w = $('#program'); w.addEventListener('input', onInput); w.addEventListener('change', onChange); w.addEventListener('click', onClick);
return { open };
})();
