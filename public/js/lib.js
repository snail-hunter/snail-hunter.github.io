// Pure calculations, shared by the page and the tests. No DOM, no network.
(function (root, make) { typeof module === 'object' ? module.exports = make() : root.Lib = make(); })(this, function () {
  const HOUR = 3600, STALE = 3 * HOUR, DEAD = 24 * HOUR;
  // Position of a reading inside a run's range: 0 = low limit, 1 = high limit. Flow is compared on a log scale, stage (ft) linearly.
  function position(v, run) {
    const { low, high, unit } = run; if (v == null || low == null) return null;
    if (high == null) return v < low ? (v > 0 ? Math.log(v / low) : -9) : 0.5;
    if (unit === 'ft') return (v - low) / (high - low);
    return v <= 0 ? -9 : Math.log(v / low) / Math.log(high / low);
  }
  const STOPS = [[-0.6, [150, 28, 44]], [-0.001, [255, 112, 88]], [0, [190, 218, 84]], [0.3, [62, 201, 104]], [0.7, [38, 194, 122]], [1, [52, 205, 190]], [1.001, [84, 168, 255]], [1.6, [52, 92, 255]]];
  function colour(t) {
    if (t == null) return '#8b96ab'; if (t <= STOPS[0][0]) t = STOPS[0][0]; const z = STOPS[STOPS.length - 1]; if (t >= z[0]) t = z[0];
    let i = 0; while (i < STOPS.length - 2 && t > STOPS[i + 1][0]) i++; const [a, A] = STOPS[i], [b, B] = STOPS[i + 1], k = Math.min(1, Math.max(0, (t - a) / (b - a)));
    return '#' + A.map((x, n) => Math.round(x + (B[n] - x) * k).toString(16).padStart(2, '0')).join('');
  }
  // A run judged by the user's own correlation carries its result in run.live (see ownRun), which replaces the gauge.
  function status(run, gauge, now) {
    if (run.live) { gauge = run.live; if (gauge.miss) return { key: 'none', label: 'Correlation needs data', t: null, colour: colour(null) };
      if (gauge.q) { const [label, t] = LEVELS[gauge.q], age = now - gauge.t; return { key: t < 0 ? 'low' : t > 1 ? 'high' : 'in', label: age > STALE ? 'Was ' + label.toLowerCase() : label, t, colour: colour(t), time: gauge.t, age, stale: age > STALE }; } }
    const last = gauge && gauge.obs && gauge.obs.length ? gauge.obs[gauge.obs.length - 1] : null; if (!last) return { key: 'none', label: /^none:/.test(run.gauge) ? 'No live gauge' : 'No reading', t: null, colour: colour(null) };
    const age = now - last[0], v = last[1], t = position(v, run);
    if (age > DEAD) return { key: 'none', label: 'No current reading', t: null, colour: colour(null), v, time: last[0], age, stale: true };
    const key = t == null ? 'none' : t < 0 ? 'low' : t > 1 ? 'high' : 'in', label = t == null ? 'No range yet' : t < 0 ? (run.link === 'log' && !run.mine ? 'Below range' : 'Too low') : t < 0.15 && run.high != null ? 'Low end' : t <= 0.85 || run.high == null ? 'Runnable' : t <= 1 ? 'High end' : run.link === 'log' && !run.mine ? 'Above range' : 'Too high';
    return { key, label: age > STALE && t != null ? 'Was ' + label.toLowerCase() : label, t, colour: colour(t), v, time: last[0], age, stale: age > STALE };
  }
  // Which class button a run belongs to. A run with one harder rapid, like IV (V), stays with its main class.
  const GROUPS = ['I-II', 'III', 'IV', 'V', 'V+', '?'];
  const group = r => r.max == null ? '?' : r.max >= 5.5 ? 'V+' : r.max >= 5 ? 'V' : r.max >= 4 ? 'IV' : r.max >= 3 ? 'III' : 'I-II';
  // Change over about 6 hours, as a fraction. Needs a reading 5 to 8 hours before the latest.
  function trend(obs) { if (!obs || obs.length < 2) return null; const z = obs[obs.length - 1]; let best = null; for (const p of obs) { const d = z[0] - p[0]; if (d >= 5 * HOUR && d <= 8 * HOUR && (!best || Math.abs(d - 6 * HOUR) < Math.abs(z[0] - best[0] - 6 * HOUR))) best = p; } return best && best[1] ? (z[1] - best[1]) / Math.abs(best[1]) : null; }
  // Four whole 6-hour forecast periods, starting with the one we are in now.
  function next24(ends, vals, now) { if (!ends || !vals) return null; const i = ends.findIndex(e => e > now); if (i < 0 || ends[i] - now > 6 * HOUR || i + 4 > ends.length) return null; const s = vals.slice(i, i + 4); if (s.length < 4 || s.some(x => x == null)) return null; return { sum: Math.round(s.reduce((a, b) => a + b, 0) * 100) / 100, from: ends[i] - 6 * HOUR, to: ends[i + 3], parts: s }; }
  function last24(end, val, now) { return val == null || !end ? null : { sum: val, from: end - 24 * HOUR, to: end, stale: now - end > 36 * HOUR }; }
  // Does the official forecast keep this run in range for the next 24 h?
  function outlook(run, gauge, now) { const d = gauge && gauge.fc ? gauge.fc.data.filter(p => p[0] > now && p[0] <= now + 24 * HOUR) : []; if (!d.length) return null; for (const p of d) { const t = position(p[1], run); if (t < 0) return { stays: false, way: 'low', at: p[0] }; if (t > 1) return { stays: false, way: 'high', at: p[0] }; } return { stays: true }; }
  const gaugeKey = r => r.live ? 'own:' + r.id : r.gauge.split('@')[0]; // runs on one gauge are listed together
  // "Likely to be in": see README for the plain-language version of this.
  function picks(runs, gauges, drive, opt, now) {
    const all = []; for (const run of runs) { const g = run.live || gauges[run.gauge], s = status(run, g, now), min = drive[run.id]; if (s.key !== 'in' || s.stale || min == null || min > opt.maxDrive || !opt.classes.includes(group(run))) continue;
      const o = outlook(run, g, now), tr = trend(g.obs), why = []; if (o && !o.stays && o.at - now < 6 * HOUR) continue; let score = 100 - Math.abs(s.t - 0.5) * 50 - min / opt.maxDrive * 12;
      if (o && o.stays) why.push('official forecast keeps it in range for 24 h'); else if (o) { score -= 45; why.push(`forecast to go too ${o.way}`); } else { score -= 12; why.push(run.live ? 'worked out by your own correlation' : 'no official forecast for this gauge'); if (tr != null && ((tr > 0.15 && s.t > 0.7) || (tr < -0.1 && s.t < 0.2))) score -= 20; }
      if (run.link === 'indirect') { score -= 10; why.push('judged from a gauge on another stretch'); } if (run.miles > 25) { score -= 20; why.push('long or multi-day run'); }
      all.push({ run, s, min, o, tr, why, score }); }
    all.sort((a, b) => b.score - a.score); const by = {}, out = []; for (const p of all) { const k = gaugeKey(p.run); if (by[k]) { by[k].also.push(p); continue; } if (out.length === 5) continue; p.also = []; by[k] = p; out.push(p); } return { list: out, eligible: all.length };
  }
  // "What's running": the nearest runs (by drive) whose fresh reading is in range and at least a third of the way up it.
  // One run per gauge; others that qualify on the same gauge go in .also. Runs above their range are only counted.
  const MEDIUM = 1 / 3;
  function running(runs, gauges, drive, opt, now, n = 5) {
    const all = []; let above = 0; for (const run of runs) { const g = run.live || gauges[run.gauge], s = status(run, g, now), min = drive[run.id]; const q = run.live && run.live.q; if (s.t == null || s.stale || (run.high == null && !q) || q === 'in' || min == null || !opt.classes.includes(group(run))) continue; if (s.key === 'high') { if (min <= opt.maxDrive) above++; continue; } if (s.key !== 'in' || s.t < MEDIUM) continue; all.push({ run, s, min, o: outlook(run, g, now), level: s.t < 2 / 3 ? 'Medium' : 'High', far: min > opt.maxDrive, also: [] }); }
    all.sort((a, b) => a.min - b.min || b.s.t - a.s.t); const by = {}, list = []; for (const p of all) { const k = gaugeKey(p.run); if (by[k]) by[k].also.push(p); else if (list.length < n) list.push(by[k] = p); }
    return { list, above };
  }
  const km = (a, b, c, d) => { const r = Math.PI / 180, h = Math.sin((c - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin((d - b) * r / 2) ** 2; return 12742 * Math.asin(Math.sqrt(h)); };
  const roughDrive = (la, lo, r) => Math.round(km(la, lo, r.lat, r.lon) * 1.4 / 70 * 60); // fallback only: straight line x1.4 at 70 km/h
  function sun(la, lo, date) { // sunrise/sunset, good to a couple of minutes
    const r = Math.PI / 180, J = Math.floor(date / 864e5) + 2440587.5 + 0.5, n = Math.round(J - 2451545 + lo / 360 + 0.0008), Js = n - lo / 360, M = (357.5291 + 0.98560028 * Js) % 360, C = 1.9148 * Math.sin(M * r) + 0.02 * Math.sin(2 * M * r), L = (M + C + 180 + 102.9372) % 360, T = 2451545 + Js + 0.0053 * Math.sin(M * r) - 0.0069 * Math.sin(2 * L * r), d = Math.asin(Math.sin(L * r) * Math.sin(23.44 * r)), w = Math.acos((Math.sin(-0.833 * r) - Math.sin(la * r) * Math.sin(d)) / (Math.cos(la * r) * Math.cos(d))) / r; const ms = j => (j - 2440587.5) * 864e5; return { rise: ms(T - w / 360), set: ms(T + w / 360) }; }
  function nwpsSeries(j) { const k = (j.primaryUnits || '').includes('cfs') ? 'primary' : (j.secondaryUnits || '').includes('cfs') ? 'secondary' : null, side = k || 'primary', raw = j[side + 'Units'], m = raw === 'kcfs' ? 1000 : 1; const data = (j.data || []).filter(d => d[side] > -900).map(d => [Math.round(+new Date(d.validTime) / 1000), Math.round(d[side] * m * 100) / 100]); return { unit: raw === 'kcfs' ? 'cfs' : raw, data }; }
  // Flow of an ungauged stream, from its 3 nearest live gauges. Each gauge's reading is scaled by how much water the two
  // streams normally carry this month (USGS model); nearer gauges count for more. hy.test is how far off this was on real gauges.
  function estimate(t, hy, near, now) { const m = new Date(now * 1000).getMonth(); if (!hy || !t || !t.q || !(t.q[m] > 0)) return null;
    const P = hy.gauges.filter(g => { const r = near[g.id]; return r && r[1] > 0 && now - r[0] < 6 * HOUR && now - r[0] > -900 && Math.max(g.da / t.da, t.da / g.da) < 25; }).map(g => ({ g, k: km(g.at[0], g.at[1], t.at[0], t.at[1]) })).sort((a, b) => a.k - b.k).slice(0, 3); if (P.length < 3) return null;
    let s = 0, w = 0; for (const p of P) { p.v = near[p.g.id][1]; p.t = near[p.g.id][0]; p.f = hy.method === 'area' ? t.da / p.g.da : t.q[m] / p.g.q[m]; p.est = p.v * p.f; p.w = 1 / Math.max(p.k, 3); s += p.w * Math.log(p.est); w += p.w; } for (const p of P) p.w /= w;
    const v = Math.exp(s / w), e = hy.test.most; return { v, lo: v / e, hi: v * e, parts: P, far: P[2].k }; }
  // USGS writes names like "NF AMERICAN R A NORTH FORK DAM CA". Spell them out; leave names that are already mixed case.
  const WORDS = { ef: 'East Fork', wf: 'West Fork', rd: 'Road', pt: 'Point', us: 'US', id: 'ID', se: 'SE', sw: 'SW', th: 'th', de: 'de', la: 'La', nf: 'North Fork', sf: 'South Fork', mf: 'Middle Fork', fk: 'Fork', n: 'North', no: 'North', s: 'South', e: 'East', w: 'West', m: 'Middle', r: 'River', rv: 'River', c: 'Creek', ck: 'Creek', crk: 'Creek', cr: 'Creek', und: 'und', a: 'at', nr: 'near', blw: 'below', bl: 'below', ab: 'above', abv: 'above', br: 'Bridge', rpds: 'Rapids', pwrplnt: 'Powerplant', at: 'at', near: 'near', above: 'above', below: 'below', of: 'of' };
  function gaugeName(n) { if (/[a-z]/.test(n.replace(/Mc(?=[A-Z])/g, ''))) return n; const s = n.replace(/\.$/, '').replace(/[ ,]+(OR|WA|CA)$/, '').replace(/JOHN C\.\s*/, 'JOHN@ ').replace(/,(?=\S)/g, ', ').toLowerCase().replace(/[a-z]+/g, (w, i, t) => /@/.test(t[i - 1] || '') ? w : WORDS[w] || w.replace(/^mc(?=.)/, 'mc_').replace(/^[a-z]|_[a-z]/g, x => x.replace('_', '').toUpperCase())).replace('John@', 'John C.'); return s[0].toUpperCase() + s.slice(1); }
  function needsEst(r, gauges, hy) { const h = hy && hy.runs[r.id], m = gauges[r.gauge]; if (!h || r.link === 'named') return false; if (m.none) return true; const g = (hy.gl || {})[r.gauge.split('@')[0]]; return g ? g.lp !== h.lp || Math.max(g.da / h.da, h.da / g.da) > 1.6 : false; }
  // Put-in and takeout of a run, with Google Maps links. known: matched to a named place, bridge or confluence. guess: that end is
  // our estimate. Neither: placed roughly, or by measuring the guide's mileage along the river.
  function access(r) {
    if (!r.line || r.line.length < 2) return null; const q = p => p[0].toFixed(4) + '%2C' + p[1].toFixed(4), G = 'https://www.google.com/maps/', L = [r.line[0], r.line[r.line.length - 1]];
    const say = e => !e || /we estimated$/.test(e) ? '' : e === 'mouth' ? 'the mouth of the creek or river' : e.replace(/^where/, 'the point where');
    const P = [0, 1].map(i => { const guess = !!(r.guess && r.guess[i]), at = !guess && r.spots && r.spots[i] || L[i]; return { at, place: say(r.ends && r.ends[i]), guess, known: !guess && !!r.ends && !(r.near && r.near[i]), url: `${G}search/?api=1&query=${q(at)}` }; });
    return { putin: P[0], takeout: P[1], drive: r.guess ? null : `${G}dir/?api=1&origin=${q(P[0].at)}&destination=${q(P[1].at)}&travelmode=driving` };
  }
  // ---------- a user's own correlation for a run without a gauge
  // c = { g: [{ id, u }] 1 to 3 gauges, called A, B, C; out: 'cfs' | 'ft' | 'level' | 'in'; rules: [{ if: [{ x: 'A'|'B'|'C'|'R', op: '>='|'<', v }], then }] }
  // Numbers: m (a multiplier per gauge), rain (per inch), add, then every rule that is true changes the result: then = { op: '*'|'+', v }. low and high are the range.
  // Words: the first rule that is true decides: then = a key of LEVELS. If none is true, other decides. R = inches of rain in the prior 24 h.
  const LEVELS = { low: ['Too low', -0.3], lo: ['Low', 0.15], med: ['Medium', 0.5], hi: ['High', 0.85], in: ['In', 0.5], high: ['Too high', 1.3] }, CHOICES = { level: ['low', 'lo', 'med', 'hi', 'high'], in: ['low', 'in', 'high'] }, ABC = ['A', 'B', 'C'];
  const isN = v => typeof v === 'number' && isFinite(v), numeric = c => c.out === 'cfs' || c.out === 'ft';
  // What is wrong with it, in plain words. '' = ready to use.
  function checkOwn(c) { if (!c || !Array.isArray(c.g) || !c.g.length || c.g.length > 3 || c.g.some(g => !g || !g.id)) return 'Pick one to three gauges.'; if (new Set(c.g.map(g => g.id)).size < c.g.length) return 'Pick a different gauge each time.';
    if (!numeric(c) && !CHOICES[c.out]) return 'Pick what the result should be.'; if (!Array.isArray(c.rules)) return 'The rules could not be read.'; const K = [...ABC.slice(0, c.g.length), 'R'];
    if (numeric(c)) { if (!Array.isArray(c.m) || c.g.some((_, i) => !isN(c.m[i]))) return 'Give each gauge a number to multiply by. Use 0 to leave it out of the sum.'; if (!isN(c.rain) || !isN(c.add)) return 'Fill in the rain and "plus" boxes. Use 0 for none.'; if (c.high != null && c.low == null) return 'Fill in "too low below", or leave both range boxes empty.'; if (c.low != null && !(c.low > 0) || c.high != null && !(c.high > c.low)) return 'The high number must be bigger than the low one, and both above zero.'; }
    for (const [i, r] of c.rules.entries()) { const n = 'Rule ' + (i + 1); if (!r || !Array.isArray(r.if) || !r.if.length) return n + ' needs a condition.'; if (r.if.some(q => !q || !K.includes(q.x) || !['>=', '<'].includes(q.op) || !isN(q.v))) return n + ' has a condition without a number.'; if (numeric(c) ? !r.then || !['*', '+'].includes(r.then.op) || !isN(r.then.v) : !CHOICES[c.out].includes(r.then)) return n + ' needs a result.'; }
    return numeric(c) || CHOICES[c.out].includes(c.other) ? '' : 'Pick what to show when no rule is true.'; }
  // read(gauge) -> [time, value]; rain = last24(). Anything it needs that is missing or old gives { miss }, never a guess.
  function runOwn(c, read, rain, now) { const bad = checkOwn(c); if (bad) return { bad, miss: [], V: {}, hits: [] }; const V = {}, miss = []; let t = Infinity;
    const uses = i => numeric(c) && c.m[i] !== 0 || c.rules.some(r => r.if.some(q => q.x === ABC[i])), any = c.g.some((_, i) => uses(i)); // a gauge nothing refers to cannot block the answer
    c.g.forEach((g, i) => { if (any && !uses(i)) return; const z = read(g); if (!z || now - z[0] > DEAD || !isN(z[1])) miss.push(ABC[i]); else { V[ABC[i]] = z[1]; t = Math.min(t, z[0]); } });
    if (rain && !rain.stale) V.R = rain.sum; else if (numeric(c) && c.rain || c.rules.some(r => r.if.some(q => q.x === 'R'))) miss.push('R'); if (miss.length) return { miss, V, hits: [] };
    const hits = c.rules.map((r, i) => r.if.every(q => q.op === '<' ? V[q.x] < q.v : V[q.x] >= q.v) ? i : -1).filter(i => i >= 0);
    if (!numeric(c)) return { t, V, hits: hits.slice(0, 1), q: hits.length ? c.rules[hits[0]].then : c.other };
    let v = c.add + (c.rain ? c.rain * V.R : 0); c.g.forEach((_, i) => { if (c.m[i]) v += c.m[i] * V[ABC[i]]; }); const base = v; for (const i of hits) { const e = c.rules[i].then; v = e.op === '*' ? v * e.v : v + e.v; } return { t, V, hits, base, v: Math.max(0, v) }; }
  function ownRun(run, c, res) { const n = numeric(c); return { ...run, own: c, res, unit: n ? c.out : '', low: n && c.low != null ? c.low : null, high: n && c.high != null ? c.high : null, link: 'own', mine: true, live: { obs: res.v != null ? [[res.t, res.v]] : [], q: res.q, t: res.t, miss: res.bad || res.miss ? res.miss : null } }; }
  // Settings from two devices. base = how both looked when last in step. A change on one side wins; if both changed the same thing, mine wins.
  const canon = o => Array.isArray(o) ? '[' + o.map(canon) + ']' : o && typeof o === 'object' ? '{' + Object.keys(o).sort().filter(k => o[k] !== undefined).map(k => JSON.stringify(k) + ':' + canon(o[k])) + '}' : JSON.stringify(o) || 'null';
  const sameSettings = (a, b) => canon(a) === canon(b);
  function mergeSettings(base, mine, theirs) { const out = {}, plain = o => o && typeof o === 'object' && !Array.isArray(o);
    for (const k of new Set([...Object.keys(theirs), ...Object.keys(mine)])) { const b = (base || {})[k], m = mine[k], t = theirs[k];
      const v = sameSettings(m, b) ? t : sameSettings(t, b) ? m : Array.isArray(m) && Array.isArray(t) ? [...t.filter(x => m.includes(x) || !(b || []).includes(x)), ...m.filter(x => !t.includes(x) && !(b || []).includes(x))] : ['ranges', 'cls', 'show', 'corr'].includes(k) && plain(m) && plain(t) ? mergeSettings(b, m, t) : m;
      if (v !== undefined) out[k] = v; }
    return out; }
  // Weather Service grid: {uom, values:[{validTime:'start/duration', value}]} -> inches between two times (seconds). null unless the forecast covers all of it.
  const span = v => { const [s, d] = v.split('/'), m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?$/.exec(d || ''); return m ? [Date.parse(s) / 1e3, (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60] : null; };
  function gridInches(q, from, to) { if (!q || !Array.isArray(q.values) || !/(^|:)mm$/.test(q.uom || '')) return null; let sum = 0, got = 0;
    for (const x of q.values) { const p = span(x.validTime); if (!p || !p[1] || x.value == null) continue; const o = Math.min(to, p[0] + p[1]) - Math.max(from, p[0]); if (o > 0) { sum += x.value * o / p[1]; got += o; } }
    return got >= to - from - 1 ? sum / 25.4 : null; }
  const inches = v => v == null ? 'no estimate' : v < 0.001 ? '0 in' : v < 0.01 ? 'under 0.01 in' : v.toFixed(2) + ' in';
  // The model's own freezing level is the lowest one, which drops to the ground on a frosty morning even with milder air above. Use the highest: the top of the uppermost layer above 0 °C.
  const FZ_LEVELS = [1000, 975, 950, 925, 900, 850, 800, 700, 600, 500];
  function freezeTop(h, i) { let top = h.freezing_level_height[i]; if (top == null) return null; const P = FZ_LEVELS.map(p => [(h['geopotential_height_' + p + 'hPa'] || [])[i], (h['temperature_' + p + 'hPa'] || [])[i]]).filter(([z, t]) => z != null && t != null).sort((a, b) => a[0] - b[0]);
    for (let k = 1; k < P.length; k++) { const [z0, t0] = P[k - 1], [z1, t1] = P[k]; if (t0 > 0 && t1 <= 0) top = Math.max(top, z0 + (z1 - z0) * t0 / (t0 - t1)); } return top; }
  // Hourly freezing level in metres -> lowest and highest over the 24 h from a given time, to the nearest 100 ft. null when hours are missing.
  function freezing(h, from) { if (!h || !h.time) return null; const v = h.time.map((t, i) => [t, freezeTop(h, i)]).filter(([t, x]) => t > from - 3600 && t <= from + 86400 && x != null).map(p => Math.max(0, p[1])); if (v.length < 22) return null; const r = x => Math.round(x * 3.28084 / 100) * 100; return { now: r(v[0]), low: r(Math.min(...v)), high: r(Math.max(...v)) }; }
  return { LEVELS, CHOICES, ABC, numeric, checkOwn, runOwn, ownRun, FZ_LEVELS, gridInches, inches, freezing, mergeSettings, sameSettings, access, needsEst, gaugeName, estimate, position, colour, status, trend, next24, last24, outlook, picks, running, km, roughDrive, sun, nwpsSeries, GROUPS, group, HOUR, STALE };
});
