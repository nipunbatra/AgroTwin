import { App, err, type Panel } from '../app';
import { h, btn, select, num } from '../dom';
import { line } from '../charts';
import { Wall, TILES, imageTiles, drawTile } from '../wall';
import { COMP_BANDS, type Over } from '../../render/imagery';
import { SENSORS, type SensorId } from '../../observe/sensors';
import { firesAt, fuelOf, smokeAt, airAt, skin, sunlight, FIRE } from '../../observe/heat';
import { zoneSurf } from '../../observe/latent';
import { variantWorld, type VariantSpec } from '../../challenge/compare';
import { dayOffsets, OPS, S, Z, type FieldSim, type World } from '../../sim/world';
import { END, fmt, fmtShort } from '../../core/dates';
import type { Ev } from '../../sim/plan';
import { fieldIdx, fieldSar } from './compare';

const UN = '#257de0', BU = '#f47230', clock = (t: number) => { const m = Math.round((t % 1) * 1440); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`; };
/** Losses per tonne of rice straw burned, kg. Sources: references.json (ijas_residue, fsoil2025, oanh2011). */
const LOSS = { N: 5.5, S: 1.2, C: 400, CO2: 1460, CO: 60 };
interface Case { ev: Ev; real: boolean; burned: VariantSpec; unburned: VariantSpec }
const mean = (s: FieldSim, t: number, f: (z: Float32Array, o: number) => number) => { const o = dayOffsets(s, t).a; return s.zones.reduce((a, z, j) => a + z.frac * f(s.traj[j], o), 0); };
/** The fire of a field nearest to time t or, if the field was never burned, a hypothetical one on its stubble. */
function findCase(a: App, id: number, t: number): Case | null {
  const s = a.w.sims[id], base = { field: id, year: 0, ops: [] }, burns = s.events.filter(e => e.op === 'burn').sort((p, q) => Math.abs(p.day - t) - Math.abs(q.day - t));
  if (burns.length) { const b = burns[0]; return { ev: b, real: true, burned: { ...base, edit: {} }, unburned: { ...base, edit: { drop: b.day } } }; }
  const hv = s.events.filter(e => OPS[e.op].harvest && e.day + 14 < END).sort((p, q) => Math.abs(p.day - t) - Math.abs(q.day - t));
  for (const v of hv) {
    const nx = s.events.find(e => e.day > v.day && !e.auto && ['tillage', 'establishment', 'residue', 'water'].includes(OPS[e.op].group)), last = Math.min(v.day + 6, (nx?.day ?? v.day + 9) - 4); let day = Math.max(v.day + 1, last); for (let d = last; d > v.day + 1; d--) if (a.w.weather.rain[d] < 1 && a.w.weather.rain[d - 1] < 2) { day = d; break; }
    if (mean(s, day + 0.4, (z, o) => z[o + Z.LOOSE] + z[o + Z.STUB]) < 1.5 || mean(s, day + 0.4, (z, o) => (z[o + Z.CROP] ? 1 : 0)) > 0.02) continue;
    const add = { day, h0: 14.4, dur: Math.max(0.6, Math.min(2.2, s.field.area / 7000)), hi: 0.97, salt: 4100 + id }, burned = { ...base, edit: { add } }, ev = variantWorld(a.w, burned).sims[id].events.find(e => e.op === 'burn' && e.day === day); if (ev) return { ev, real: false, burned, unburned: { ...base, edit: {} } };
  }
  return null;
}
interface Stage { l: string; t: number | null; fire?: boolean }
function stagesOf(s: FieldSim, e: Ev): Stage[] {
  const last = [...s.events].reverse().find(q => q.day < e.day && OPS[q.op].harvest), hv = last && s.events.find(q => OPS[q.op].harvest && q.day > last.day - 20), nx = s.events.find(q => q.day > e.day && !q.auto && ['tillage', 'establishment'].includes(OPS[q.op].group)), n = nx?.day ?? e.day + 12, ops = s.events.filter(q => q.day >= n && q.day < n + 7 && !q.auto && ['tillage', 'establishment'].includes(OPS[q.op].group)), done = ops.length ? ops[ops.length - 1].day : n, m = Math.min(n, e.day + 9), at = 10.9 / 24;
  return [{ l: 'Standing crop', t: hv ? hv.day - 3 + at : null }, { l: 'Stubble', t: e.day + at }, { l: 'Flaming', t: e.day + (e.h0 + e.dur * 0.5) / 24, fire: true }, { l: 'Smouldering', t: e.day + (e.h0 + e.dur + 0.25) / 24, fire: true }, { l: 'Fresh scar', t: n > e.day + 1 ? e.day + 1 + at : null }, { l: 'Weathered scar', t: m > e.day + 2 ? m - 1 + at : null }, { l: 'After tillage', t: done + 1 + at < END ? done + 1 + at : null }];
}
export function firePanel(a: App): Panel & { export(px?: number): Promise<unknown> } {
  let c: Case | null = null, w0: World, w1: World, split = false, wall: Wall, sheet = 0, sig = 'NBR'; const head = h('section', { class: 'span' }), did = h('section'), seen = h('section'), plot = h('section', { class: 'span' }), steps = h('div', { class: 'steps' });
  const sim = (w: World) => w.sims[a.field];
  const SIG: Record<string, { l: string; sd: number; d: number; at: number; f: (w: World, t: number) => number; by: string }> = {
    BRIGHT: { l: 'Visible brightness', by: '1 m, 3 m, Sentinel-2', sd: 0.012, d: 3, at: 10.9, f: (w, t) => fieldIdx(sim(w), t, 'BRIGHT', w.soil) },
    NBR: { l: 'Burn index NBR', by: 'Sentinel-2 shortwave', sd: 0.045, d: 2, at: 10.9, f: (w, t) => fieldIdx(sim(w), t, 'NBR', w.soil) },
    NDTI: { l: 'Residue index NDTI', by: 'Sentinel-2 shortwave', sd: 0.045, d: 2, at: 10.9, f: (w, t) => fieldIdx(sim(w), t, 'NDTI', w.soil) },
    NDVI: { l: 'Greenness NDVI', by: '1 m, 3 m, Sentinel-2', sd: 0.045, d: 2, at: 10.9, f: (w, t) => fieldIdx(sim(w), t, 'NDVI', w.soil) },
    TEMP: { l: 'Surface temperature at 12:30, °C', by: 'Thermal', sd: 1.5, d: 1, at: 12.5, f: (w, t) => { const q = airAt(w, t), o = dayOffsets(sim(w), t).a; return sim(w).zones.reduce((s, z, j) => s + z.frac * skin(q, zoneSurf(sim(w).traj[j], o)), 0); } },
    VV: { l: 'Radar VV, dB', by: 'Sentinel-1', sd: 1.2, d: 1, at: 5.9, f: (w, t) => fieldSar(sim(w), t, 'VV') }, VH: { l: 'Radar VH, dB', by: 'Sentinel-1', sd: 1.2, d: 1, at: 5.9, f: (w, t) => fieldSar(sim(w), t, 'VH') },
    SM: { l: 'Topsoil moisture', by: 'no direct view', sd: 0.08, d: 2, at: 10.9, f: (w, t) => mean(sim(w), t, (z, o) => z[o + Z.SM]) } };
  const view = () => { a.setVariants(c ? (split ? [c.unburned, c.burned] : c.real ? null : [c.burned]) : null, ['Not burned', 'Burned']); wall.variant = c && !c.real ? c.burned : undefined; };
  const go = (t: number) => { a.stop(); a.board(null); a.setT(t); };
  const options = () => { const real: [string, string][] = [], other: [string, string][] = []; for (const s of a.w.sims) { const b = s.events.filter(e => e.op === 'burn').sort((p, q) => Math.abs(p.day - a.t) - Math.abs(q.day - a.t))[0], n = `Field ${s.field.id + 1}, ${(s.field.area / 1e4).toFixed(1)} ha`; if (b) real.push([String(s.field.id), `${n}: burned ${fmtShort(b.day)}, ${Math.round((b.hi - b.lo) * 100)}%`]); else if (s.plan.system === 'rice-wheat') other.push([String(s.field.id), `${n}: not burned, hypothetical fire`]); } return [...real, ...other]; };
  const header = () => {
    if (!c) { head.replaceChildren(h('h2', null, 'No stubble on this field'), h('p', { style: 'margin:6px 0' }, 'This field has no harvest that leaves enough residue. Select a rice-wheat field in the 3D view or in the list.'), select('ff', 'Field', options(), String(a.field), v => pick(+v))); return; } const e = c.ev;
    head.replaceChildren(h('div', { class: 'hd' }, h('h2', null, `Field ${a.field + 1}: from stubble to sown field`), h('span', null, c.real ? `Burned ${fmt(e.day)}, ${clock(e.h0 / 24)} to ${clock((e.h0 + e.dur) / 24)}` : `Hypothetical fire, ${fmt(e.day)}`)), h('div', { class: 'row' }, select('ff', 'Field', options(), String(a.field), v => pick(+v), true), btn('Play the fire', () => { go(e.day + (e.h0 - 0.05) / 24); a.speed = 0.0035; const s = document.querySelector<HTMLSelectElement>('#speed'); if (s) s.value = '0.0035'; a.toggle(); }, { class: 'btn pri' }), btn(split ? 'Show burned only' : 'Split view: not burned', () => { split = !split; view(); a.setT(a.t, true); header(); }, { class: 'btn' }), btn('All stages, all sensors', () => void matrix(), { class: 'btn' })), steps, c.real ? '' : h('p', { class: 'cap' }, 'This field was not burned in the simulated record. The fire shown here is added to a copy of the scene, with the same weather and later operations.')); mark(); };
  const mark = () => { if (!c) return; const st = stagesOf(sim(w1), c.ev), near = st.reduce((p, q) => (q.t !== null && Math.abs(q.t - a.t) < Math.abs((p.t ?? 1e9) - a.t) ? q : p)); steps.replaceChildren(...st.map(s => h('button', { type: 'button', class: s.fire ? 'f' : '', disabled: s.t === null, 'aria-pressed': String(s === near && Math.abs(s.t! - a.t) < (s.fire ? 0.06 : 1.2)), onclick: () => s.t !== null && go(s.t) }, s.l, h('small', null, s.t === null ? 'did not occur' : `${fmtShort(Math.floor(s.t))}, ${clock(s.t)}`)))); };
  const effects = () => {
    if (!c) { did.replaceChildren(); seen.replaceChildren(); plot.replaceChildren(); return; } const e = c.ev, s = sim(w1), kg = fuelOf(s, e), t = kg / 1000, pre = mean(s, e.day + 0.4, (z, o) => z[o + Z.LOOSE] + z[o + Z.STUB]), post = mean(s, e.day + 1.4, (z, o) => z[o + Z.LOOSE] + z[o + Z.STUB]), mid = e.day + (e.h0 + e.dur / 2) / 24, f = firesAt(w1, mid).find(q => q.sim === s), sm = smokeAt(w1, mid), area = sm ? sm.pm.reduce((p, v) => p + (v > 60 ? 1 : 0), 0) * sm.g * sm.g / 1e4 : 0, k = (b: string, l: string) => h('div', null, h('b', null, b), l);
    did.replaceChildren(h('h2', null, 'What the fire did'), h('div', { class: 'kpi' }, k(num(t, 1) + ' t', 'straw burned'), k(num(kg * FIRE.pm / 1000, 0) + ' kg', 'PM2.5 released'), k(num(t * LOSS.CO2 / 1000, 1) + ' t', 'CO2 released'), k(num(t * LOSS.N, 0) + ' kg', 'nitrogen lost'), k(num(f?.frp ?? 0, 1) + ' MW', 'radiated at mid-fire'), k(num(area, 0) + ' ha', 'above 60 µg/m³ of extra PM2.5')), h('p', { class: 'sm' }, `Residue on the field fell from ${num(pre, 1)} to ${num(post, 1)} t/ha. About ${num(t * LOSS.C / 1000, 1)} t of carbon and ${num(t * LOSS.S, 0)} kg of sulphur left with the smoke, and ${num(t * LOSS.CO, 0)} kg of carbon monoxide formed.`), h('p', { class: 'cap' }, `Simulated straw multiplied by published values per tonne: 5.5 kg N, 1.2 kg S, 400 kg C, 1,460 kg CO2, 60 kg CO, and 8.3 kg PM2.5 (studies range from about 5 to 17). 60 µg/m³ is India's 24-hour limit; the smoke area is a snapshot within this scene only. See Methods.`));
    const d1 = Math.floor(e.day) + 1, d2 = d1 + 13, rows = Object.entries(SIG).map(([id, q]) => { const g = (w: World, d: number) => q.f(w, d + q.at / 24); const u = g(w0, d1), b = g(w1, d1); return { id, ...q, u, b, g1: Math.abs(b - u) / q.sd, g2: Math.abs(g(w1, d2) - g(w0, d2)) / q.sd }; }).sort((p, q) => q.g1 - p.g1), cell = (v: number) => h('td', { class: 'n' + (v >= 3 ? ' bigd' : '') }, num(v, 1));
    seen.replaceChildren(h('h2', null, 'Who can see it afterwards'), h('div', { class: 'scroll' }, h('table', { class: 'eff' }, h('thead', null, h('tr', null, h('th', null, 'Field mean'), h('th', { class: 'n' }, 'Not burned'), h('th', { class: 'n' }, 'Burned'), h('th', { class: 'n' }, 'Gap / sd next day'), h('th', { class: 'n' }, 'after 2 weeks'))), h('tbody', null, rows.map(r => h('tr', null, h('td', null, r.l, h('small', null, r.by)), h('td', { class: 'n' }, num(r.u, r.d)), h('td', { class: 'n' }, num(r.b, r.d)), cell(r.g1), cell(r.g2)))))), h('p', { class: 'cap' }, 'Same field, same weather, with and without the fire. Gap / sd divides the difference by an assumed spread between ordinary fields. Above about 3 (red) a single field stands out; below 2 it does not.'));
    chart();
  };
  const chart = () => { if (!c) return; const q = SIG[sig], e = c.ev, x: [number, number] = [e.day - 12, Math.min(END - 1, e.day + 45)], ser = (w: World) => { const p: [number, number][] = []; for (let d = x[0]; d <= x[1]; d++) p.push([d, q.f(w, d + q.at / 24)]); return p; }, A = ser(w0), B = ser(w1), v = [...A, ...B].map(p => p[1]), lo = Math.min(...v), hi = Math.max(...v), pd = (hi - lo) * 0.1 + 1e-3, marks = sim(w1).events.filter(k => !k.auto && k.day > e.day && k.day <= x[1] && ['tillage', 'establishment'].includes(OPS[k.op].group)).slice(0, 3).map(k => ({ x: k.day, l: OPS[k.op].group === 'tillage' ? 'Tillage' : 'Sowing' }));
    plot.replaceChildren(h('div', { class: 'hd' }, h('h2', null, 'How long the difference lasts'), select('fsig', 'Signal', Object.entries(SIG).map(([k, s]) => [k, s.l]), sig, k => { sig = k; chart(); }, true)), line({ label: q.l + ', burned and not burned', h: 190, x, y: [lo - pd, hi + pd], xt: [-10, 0, 10, 20, 30, 40].map(k => ({ v: e.day + k, l: fmtShort(e.day + k) })), fx: k => fmt(Math.round(k)), fy: k => num(k, q.d), series: [{ name: 'Not burned', color: UN, pts: A }, { name: 'Burned', color: BU, pts: B }], marks: [{ x: e.day, l: 'Fire' }, ...marks], now: Math.floor(a.t) }), h('p', { class: 'cap' }, `${q.l}: field mean before sensor noise.`)); };
  /** A part of the scene that holds the field and the start of its plume. */
  const downwind = (px: number): Over => { const f = a.w.layout.fields[a.field], d = a.w.weather.windDir[c!.ev.day], s = Math.min(720, Math.max(330, Math.sqrt(f.area) * 2.6)), q = (p: number) => Math.max(0, Math.min(720 - s, p)); return { span: s, x0: q(f.cx + Math.cos(d) * s * 0.18 - s / 2), y0: q(f.cy + Math.sin(d) * s * 0.18 - s / 2), px }; };
  /** Rows are sensors, columns are moments: the whole story on one sheet. */
  const matrix = async () => {
    if (!c) return; const id = ++sheet, st = stagesOf(sim(w1), c.ev).filter(s => s.t !== null), v = downwind(300), cv = new Map<string, HTMLCanvasElement>(), stat = h('p', { class: 'cap', role: 'status' }, 'Computing'), g = h('div', { class: 'sheet', style: `grid-template-columns:112px repeat(${st.length},minmax(96px,1fr));min-width:${130 + st.length * 100}px` }, h('span'), ...st.map(s => h('div', { class: 'h' }, s.l, h('div', { class: 'mut', style: 'font-weight:400' }, `${fmtShort(Math.floor(s.t!))}, ${clock(s.t!)}`))));
    for (const k of TILES) { g.append(h('div', null, h('b', null, k.title), h('div', { class: 'mut' }, k.res))); st.forEach((_, i) => { const q = h('canvas', { width: 10, height: 10 }); cv.set(k.id + i, q); g.append(h('div', { class: 'im' }, q)); }); }
    a.stop(); a.board(h('div', { class: 'hd' }, h('h2', null, `Field ${a.field + 1}, every stage and every sensor`), btn('Close', () => { sheet++; a.board(null); }, { class: 'btn' })), stat, h('div', { class: 'scroll' }, g));
    const J = new Map<SensorId, Set<string>>(); for (const k of imageTiles) { const b = J.get(k.sensor!) ?? new Set<string>(); COMP_BANDS(k.comp!).forEach(q => b.add(q)); J.set(k.sensor!, b); } const ks = [...J.keys()];
    try { for (let i = 0; i < st.length; i++) { const t = st[i].t!, d = Math.floor(t), r = await a.ea.ask('wall', { cfg: a.cfg, variant: wall.variant, obs: a.obs, hour: (t - d) * 24, list: ks.map(s => ({ sensor: s, day: d, bands: [...J.get(s)!], clear: true })) }, 'sheet' + i); if (!r || id !== sheet) return; for (const k of TILES) if (!(k.id === 'nbr' && sunlight((t - d) * 24) < 0.2)) drawTile(cv.get(k.id + i)!, k, w1, t, k.sensor && SENSORS[k.sensor].kind !== 'fire' ? r[ks.indexOf(k.sensor)] : null, v, a.field, a, a.truth); stat.textContent = i + 1 < st.length ? `Computing stage ${i + 2} of ${st.length}` : 'Synthetic images. Each column is one moment seen by every sensor at once, without cloud. Real satellites pass at fixed hours and would catch few of these.'; } } catch (e) { err(e); }
  };
  /** The same sheet as data, for the progress page (scripts/quality/measure.py). */
  const exportSheet = async (px = 240) => {
    if (!c) return null; const st = stagesOf(sim(w1), c.ev).filter(s => s.t !== null), v = downwind(px), J = new Map<SensorId, Set<string>>(), cells: string[][] = TILES.map(() => []); for (const k of imageTiles) { const b = J.get(k.sensor!) ?? new Set<string>(); COMP_BANDS(k.comp!).forEach(q => b.add(q)); J.set(k.sensor!, b); } const ks = [...J.keys()];
    for (const s of st) { const t = s.t!, d = Math.floor(t), r = (await a.ea.ask('wall', { cfg: a.cfg, variant: wall.variant, obs: a.obs, hour: (t - d) * 24, list: ks.map(q => ({ sensor: q, day: d, bands: [...J.get(q)!], clear: true })) }, 'export' + d))!; TILES.forEach((k, i) => { const cv = h('canvas'); drawTile(cv, k, w1, t, k.sensor && SENSORS[k.sensor].kind !== 'fire' ? r[ks.indexOf(k.sensor)] : null, v, a.field, a); cells[i].push(cv.toDataURL('image/png')); }); }
    return { field: a.field + 1, stages: st.map(s => ({ label: s.l, t: s.t!, when: `${fmtShort(Math.floor(s.t!))}, ${clock(s.t!)}` })), rows: TILES.map(k => ({ id: k.id, title: k.title, res: k.res, see: k.see })), cells };
  };
  const build = () => { sheet++; a.board(null); c = findCase(a, a.field, a.t); if (c) { w0 = variantWorld(a.w, c.unburned); w1 = variantWorld(a.w, c.burned); } view(); header(); effects(); };
  const pick = (id: number) => { a.field = id; const f = a.w.layout.fields[id]; a.px = [f.cx, f.cy]; a.v.select(id); a.tl.set(a.w, id, a.obs); build(); frame(); if (c) go(c.ev.day + (c.ev.h0 + c.ev.dur * 0.5) / 24); };
  /** Stand across the wind, so that the plume crosses the picture. */
  const frame = () => { if (a.view !== 'drone') a.setView('drone'); a.v.lookAtField(a.field, 'drone', true); if (c) { a.v.az = -a.w.weather.windDir[c.ev.day]; a.v.el = 0.40; a.v.dist = Math.max(170, Math.sqrt(a.w.layout.fields[a.field].area) * 2.1); } a.overlay(); };
  /** Cost of a fire whose field or smoke lies outside the scene. */
  const plume = (q: FieldSim, e: Ev) => { const d = a.w.weather.windDir[e.day], x = q.field.cx + Math.cos(d) * 150, y = q.field.cy + Math.sin(d) * 150; return Math.hypot(x - 360, y - 360) / 500; };
  const choose = () => { const s = a.w.sims[a.field], own = s.events.find(e => e.op === 'burn' && Math.abs(e.day - a.t) < 40 && e.h0 + e.dur / 2 < 17.3 && fuelOf(s, e) > 1800); if (own) return a.field; let best = a.field, m = -1; for (const q of a.w.sims) for (const e of q.events) if (e.op === 'burn') { const v = 1.4 * Math.min(1, fuelOf(q, e) / 2500) - Math.abs(e.day - a.t) / 400 - (e.h0 + e.dur / 2 > 17.3 ? 1.5 : 0) - (e.hi - e.lo < 0.7 ? 0.4 : 0) - plume(q, e); if (v > m) { m = v; best = q.field.id; } } return best; };
  return {
    export: exportSheet,
    enter() { wall = new Wall(a, true, () => a.mode === 'fire'); a.side.replaceChildren(head, wall.el, did, seen, plot); pick(choose()); a.tl.zoom(75); },
    leave() { sheet++; wall?.stop(); split = false; }, tick(q) { if (q === 'world') { pick(choose()); return; } if (q === 'field') { build(); a.textures(); } mark(); wall.update(); if (q === 't') { const d = Math.floor(a.t); if (d !== lastD) { lastD = d; chart(); } } } };
}
let lastD = -1; void S;
