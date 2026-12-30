// Fetches live data and writes public/data/live.json. No dependencies; needs Node 20+.
// Each source is independent: if one fails, its previous data is kept (with its original times) and the failure is recorded.
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const PUB = path.join(__dirname, '../public/data'), OUT = process.env.RIVER_LIVE || PUB + '/live.json';
const H = { 'User-Agent': 'kayak-dashboard (personal, non-commercial river conditions page)' };
const J = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const get = async (u, ms = 25000, extra = {}) => { for (let t = 0; ; t++) try { const r = await fetch(u, { headers: { ...H, ...extra }, signal: AbortSignal.timeout(ms) }); if (!r.ok) throw Object.assign(Error(`HTTP ${r.status}`), { status: r.status }); return r; } catch (e) { if (t || (e.status && e.status < 500)) throw e; await new Promise(z => setTimeout(z, 2000)); } };
const sec = d => Math.round(+new Date(d) / 1000), r2 = x => Math.round(x * 100) / 100;
const pool = async (xs, n, f) => { const q = [...xs]; await Promise.all([...Array(n)].map(async () => { while (q.length) await f(q.shift()); })); };
const STEPS = 12; // 6-hour forecast periods to keep (3 days)

// ---- NWRFC: classic NetCDF grids. The forecast file holds 10 days; we stop downloading once we have the first 3.
async function grid(url, varName, steps) {
  const r = await get(url, 60000), gun = zlib.createGunzip(); const parts = []; let len = 0, need = Infinity, head = null;
  const body = require('stream').Readable.fromWeb(r.body); body.on('error', () => {}); body.pipe(gun);
  try { for await (const c of gun) { parts.push(c); len += c.length; if (!head && len > 20000) { head = header(Buffer.concat(parts)); const v = head.vars[varName]; need = v.begin + 4 * head.ny * head.nx * Math.min(steps, head.nt); } if (len >= need) break; } }
  finally { body.destroy(); }
  const b = Buffer.concat(parts); if (len < need) throw Error('grid file ended early');
  const T = Math.min(steps, head.nt), v = head.vars[varName], ends = [...Array(T)].map((_, k) => b.readDoubleBE(head.vars.time.begin + 8 * k) * 60);
  if (/minutes since 1970/.test(head.vars.time.atts.units) === false || v.atts.units !== 'IN') throw Error('unexpected NWRFC units');
  return { ends, ny: head.ny, nx: head.nx, y0: b.readDoubleBE(head.vars.y.begin), x0: b.readDoubleBE(head.vars.x.begin),
    mean(k, cells) { let s = 0, n = 0; for (const [j, a, z] of cells) for (let i = a; i <= z; i++) { if (j < 0 || i < 0 || j >= head.ny || i >= head.nx) continue; const x = b.readFloatBE(v.begin + 4 * (k * head.ny * head.nx + j * head.nx + i)); if (x >= 0 && x < 100) { s += x; n++; } } return n ? r2(s / n) : null; } };
}
function header(b) {
  if (b.toString('latin1', 0, 3) !== 'CDF' || b[3] !== 1) throw Error('not classic NetCDF'); let p = 4; const SZ = [0, 1, 1, 2, 4, 4, 8];
  const i = () => (p += 4, b.readInt32BE(p - 4)), nm = () => { const n = i(), s = b.toString('utf8', p, p + n); p += (n + 3) & ~3; return s; };
  const atts = () => { i(); const o = {}; for (let n = i(); n--;) { const k = nm(), t = i(), c = i(); if (t === 2) o[k] = b.toString('latin1', p, p + c); p += (c * SZ[t] + 3) & ~3; } return o; };
  i(); i(); const dims = []; for (let n = i(); n--;) dims.push([nm(), i()]); atts(); i(); const vars = {};
  for (let n = i(); n--;) { const k = nm(); for (let d = i(); d--;) i(); const a = atts(); i(); i(); vars[k] = { atts: a, begin: i() }; }
  const D = Object.fromEntries(dims); return { vars, ny: D.y, nx: D.x, nt: D.time };
}
async function nwrfc(prev, B, DR) {
  const list = await (await get('https://www.nwrfc.noaa.gov/misc/downloads/downloads.php?type=netcdf_forcings&sortby=date&sortasc=false&filter=')).json();
  const base = 'https://www.nwrfc.noaa.gov' + list[0].path + '/', names = list.slice(1).map(x => x.fn), last = k => names.filter(n => n.startsWith(k + '.')).sort().pop();
  const fF = last('QPF'), fE = last('QPE'); if (!fF || !fE) throw Error('no NWRFC grid files listed today');
  const sig = require('crypto').createHash('md5').update(JSON.stringify([DR, B.cells])).digest('hex'); // redo the averages when the areas change, not only when the grid does
  if (prev && prev.files === fF + fE && prev.v === 2 && prev.sig === sig) return prev;
  const [F, E] = await Promise.all([grid(base + fF, 'QPF', STEPS), grid(base + fE, 'QPE', 4)]);
  for (const g of [F, E]) if (g.ny !== B.grid.ny || g.nx !== B.grid.nx || Math.abs(g.y0 - B.grid.y0) > 1e-3 || Math.abs(g.x0 - B.grid.x0) > 1e-3) throw Error('NWRFC grid layout changed: re-run build/build.js');
  if (E.ends[3] - E.ends[0] !== 64800) throw Error('unexpected NWRFC observed periods');
  const f = {}, o = {}, gf = {}, go = {}; const both = (cells, a, c, k) => { a[k] = F.ends.map((_, i) => F.mean(i, cells)); const e = [0, 1, 2, 3].map(i => E.mean(i, cells)); c[k] = e.includes(null) ? null : r2(e.reduce((x, y) => x + y)); };
  for (const k in B.cells) both(B.cells[k], f, o, k); for (const k in DR) if (DR[k].cells) both(DR[k].cells, gf, go, k);
  const ts = n => (list.find(x => x.fn === n) || {}).ts;
  return { v: 2, sig, files: fF + fE, issued: sec(ts(fF).replace(/P[SD]T/, m => m === 'PST' ? 'GMT-0800' : 'GMT-0700')), ends: F.ends, obsEnd: E.ends[3], basins: f, basinObs: o, gauges: gf, gaugeObs: go };
}
// ---- CNRFC: official basin averages (CSV forecast, text table of the last 24 h)
async function cnrfc(prev, B, DR) {
  const [csv, htm] = await Promise.all([get('https://www.cnrfc.noaa.gov/data/cnrfc_qpf.csv').then(r => r.text()), get('https://www.cnrfc.noaa.gov/awipsProducts/RNOWRKQPE.php').then(r => r.text())]);
  const L = csv.trim().split(/\r?\n/).map(l => l.split(',')), utc = s => { const m = /(\d+)\/(\d+)\/(\d{4}) (\d+):(\d+)/.exec(s); return Date.UTC(m[3], m[1] - 1, m[2], m[4], m[5]) / 1000; };
  const E = L.find(l => /^End Time \(UTC\)/.test(l[0])), S = L.find(l => /^Start Time \(UTC\)/.test(l[0])); if (!E || !S || !/Inches/.test(csv)) throw Error('CNRFC forecast layout changed');
  const ends = E.slice(3, 3 + STEPS).map(utc); if (ends[0] - utc(S[3]) !== 21600) throw Error('CNRFC periods are not 6-hourly');
  const f = {}; for (const l of L) if (/^[A-Z0-9]{5,6}$/.test(l[0])) f[l[0]] = l.slice(3, 3 + STEPS).map(x => x.trim() === '' || !(+x >= 0) ? null : +x);
  const t = htm.replace(/<[^>]+>/g, ''), w = /(\d\d)\/(\d\d)\/(\d\d) *- *(\d\d)\/(\d\d)\/(\d\d)/.exec(t); if (!w) throw Error('CNRFC observed table layout changed');
  const obsEnd = Date.UTC(2000 + +w[6], w[4] - 1, w[5], 12) / 1000, z = {}; for (const m of t.matchAll(/^\s*([A-Z0-9]{5})([A-Z]?)\s*:[^:\n]*:\s+(\d+\.\d+)\s+(\d+\.\d+)/gm)) (z[m[1]] = z[m[1]] || {})[m[2]] = +m[3];
  const o = {}; for (const k in z) { const q = Object.entries(z[k]).filter(([s]) => 'LMU'.includes(s)); let a = 0, s = 0; for (const [u, v] of q) { const c = u ? B.zones[k + u] : 1; if (!c) { a = NaN; } a += c * v; s += c; } if (a / s >= 0) o[k] = r2(a / s); }
  if (Object.keys(f).length < 200 || Object.keys(o).length < 150) throw Error('CNRFC tables look incomplete');
  const gf = {}, go = {}; for (const k in DR) if (DR[k].w) { const mix = pick => { let a = 0, s = 0; for (const [id, c] of Object.entries(DR[k].w)) { const v = pick(id); if (v != null) { a += c * v; s += c; } } return s >= 0.8 ? r2(a / s) : null; }; gf[k] = ends.map((_, i) => mix(id => f[id] && f[id][i])); go[k] = mix(id => o[id]); }
  return { issued: utc(L[0][1]), ends, obsEnd, basins: f, basinObs: o, gauges: gf, gaugeObs: go };
}
// ---- gauges
const hourly = a => { const o = []; let h = null; for (const p of a.sort((x, y) => x[0] - y[0])) { const k = Math.floor(p[0] / 3600); if (k !== h) { o.push(p); h = k; } } const z = a[a.length - 1]; if (z && o[o.length - 1] !== z) o.push(z); return o; };
// ids -> {id: [[t,v]...]} for the last 3 days. USGS limits requests per hour, so gauges we already have only ask for the last 6 hours, many at a time.
async function usgs(ids, unit, saved) {
  const now = Date.now() / 1000, last = i => { const o = saved(i); return o.length > 24 ? o[o.length - 1][0] : 0; }, top = ids.filter(i => now - last(i) < 5 * 3600), full = ids.filter(i => !top.includes(i));
  const out = {}, key = process.env.USGS_API_KEY ? { 'X-Api-Key': process.env.USGS_API_KEY } : {}, chunks = []; for (let i = 0; i < full.length; i += 12) chunks.push([full.slice(i, i + 12), 'PT72H']); for (let i = 0; i < top.length; i += 60) chunks.push([top.slice(i, i + 60), 'PT6H']);
  await pool(chunks, 3, async ([c, span]) => { let u = `https://api.waterdata.usgs.gov/ogcapi/v1/collections/continuous/items?f=json&monitoring_location_id=${c.map(x => 'USGS-' + x)}&parameter_code=${unit === 'ft' ? '00065' : '00060'}&time=${span}&properties=monitoring_location_id,time,value&skipGeometry=true&limit=10000`;
    for (let n = 0; u && n < 5; n++) { const j = await (await get(u, 40000, key)).json(); for (const { properties: p } of j.features) if (p.value != null && +p.value > -900) (out[p.monitoring_location_id.slice(5)] = out[p.monitoring_location_id.slice(5)] || []).push([sec(p.time), +p.value]); u = (j.links.find(l => l.rel === 'next') || {}).href; } });
  for (const k in out) out[k] = hourly([...(top.includes(k) ? saved(k).filter(p => p[0] > now - 259200 && p[0] < out[k].reduce((a, q) => Math.min(a, q[0]), 1e12)) : []), ...out[k]]); return out;
}
async function nearby(ids) { // newest flow only, for the gauges used to estimate streams that have none
  const out = {}, key = process.env.USGS_API_KEY ? { 'X-Api-Key': process.env.USGS_API_KEY } : {}; for (let i = 0; i < ids.length; i += 100) { const j = await (await get(`https://api.waterdata.usgs.gov/ogcapi/v1/collections/latest-continuous/items?f=json&skipGeometry=true&limit=1000&parameter_code=00060&properties=monitoring_location_id,time,value&monitoring_location_id=${ids.slice(i, i + 100).map(x => 'USGS-' + x)}`, 40000, key)).json(); for (const { properties: p } of j.features) { const k = p.monitoring_location_id.slice(5), t = sec(p.time); if (p.value != null && +p.value > 0 && (!out[k] || t > out[k][0])) out[k] = [t, +p.value]; } }
  if (!Object.keys(out).length) throw Error('no readings returned'); return out;
}
function nwps(j, unit) { const side = j.primaryUnits === unit || (unit === 'cfs' && j.primaryUnits === 'kcfs') ? 'primary' : j.secondaryUnits === unit || (unit === 'cfs' && j.secondaryUnits === 'kcfs') ? 'secondary' : null; if (!side) return []; const m = j[side + 'Units'] === 'kcfs' ? 1000 : 1; return (j.data || []).filter(d => d[side] > -900).map(d => [sec(d.validTime), r2(d[side] * m)]); }

async function main() {
  const t0 = Date.now(), prev = fs.existsSync(OUT) ? J(OUT) : {}, { runs, gauges } = J(PUB + '/runs.json'), B = J(__dirname + '/basin-cells.json'), DR = J(__dirname + '/drainage.json');
  const status = {}, now = sec(Date.now()); const run = async (name, f, old) => { try { const v = await f(); status[name] = { ok: true, at: now }; return v; } catch (e) { status[name] = { ok: false, at: now, error: String(e.message || e).slice(0, 200) }; return old; } };
  const unit = {}; for (const r of runs) unit[r.gauge] = r.unit; const G = {}; const old = prev.gauges || {};
  for (const k in gauges) G[k] = { obs: (old[k] || {}).obs || [], fc: (old[k] || {}).fc || null };
  const us = u => Object.keys(gauges).filter(k => /^\d/.test(k) && unit[k] === u);
  const [nw, cn] = await Promise.all([
    run('nwrfc', () => nwrfc((prev.precip || {}).NWRFC, B, DR), (prev.precip || {}).NWRFC), run('cnrfc', () => cnrfc(null, B, DR), (prev.precip || {}).CNRFC),
    run('usgs', async () => { const [a, b] = await Promise.all(['cfs', 'ft'].map(u => usgs(us(u).map(k => k.split('@')[0]), u, i => { const o = old[us(u).find(k => k.split('@')[0] === i)]; return (o && o.obs) || []; }))); let n = 0; for (const [u, d] of [['cfs', a], ['ft', b]]) for (const k of us(u)) { const v = d[k.split('@')[0]]; if (v) { G[k].obs = v; n++; } } if (!n) throw Error('no readings returned'); }),
    run('nwps', async () => { let bad = 0, n = 0; await pool(Object.keys(gauges).filter(k => gauges[k].nws), 6, async k => { n++; const b = 'https://api.water.noaa.gov/nwps/v1/gauges/' + gauges[k].nws + '/stageflow/'; try {
      const f = await (await get(b + 'forecast', 15000)).json(), d = nwps(f, unit[k]).filter(p => p[0] > now - 21600); G[k].fc = d.length ? { issued: sec(f.issuedTime), data: d } : null;
      if (k.startsWith('nws:')) { const o = hourly(nwps(await (await get(b + 'observed', 20000)).json(), unit[k]).filter(p => p[0] > now - 259200 && p[0] <= now + 900)); if (o.length) G[k].obs = o; }
    } catch (e) { bad++; } }); if (bad > n / 4) throw Error(`${bad} of ${n} NOAA river pages failed`); }) ]);
  const HY = PUB + '/hydro.json', near = fs.existsSync(HY) ? await run('nearby', () => nearby(J(HY).gauges.map(g => g.id)), prev.near || {}) : {};
  for (const k in G) { G[k].obs = G[k].obs.filter(p => p[0] > now - 604800); if (G[k].fc && !G[k].fc.data.some(p => p[0] > now)) G[k].fc = null; } // never show an expired forecast
  const tmp = OUT + '.tmp'; fs.writeFileSync(tmp, JSON.stringify({ generated: now, status, precip: { NWRFC: nw, CNRFC: cn }, gauges: G, near })); fs.renameSync(tmp, OUT);
  console.log(new Date().toISOString(), Object.entries(status).map(([k, s]) => k + (s.ok ? ' ok' : ' FAILED: ' + s.error)).join(' | '), `${((Date.now() - t0) / 1000).toFixed(1)}s ${Math.round(fs.statSync(OUT).size / 1024)}KB`);
  return status;
}
module.exports = { main, header, nwps, hourly };
if (require.main === module) main().then(s => { if (Object.values(s).every(x => !x.ok)) process.exit(1); });
