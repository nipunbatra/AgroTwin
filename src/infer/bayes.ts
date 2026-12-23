import { RNG, hash } from '../core/rng';
import { dayOf } from '../core/dates';
import { PRACTICES } from '../sim/config';
import { residueSteps, mkEv, order, type Ev } from '../sim/plan';
import { integrate, World, S, Z, dayOffsets, type FieldSim } from '../sim/world';
import { initial } from '../sim/state';
import { reflect, BI, SOILS, type Band } from '../spectral/materials';
import { zoneSurf } from '../observe/latent';
import { sigmaSurf } from '../observe/sar';
import { observe, SENSORS, acquisitions, cloudParams, type ObsOpts, type SensorId, type Image } from '../observe/sensors';
import { firePasses } from '../observe/fire';

/**
 * Event inference under partial observability.
 *   z_{t+1} = f(z_t, a_t, w_t),   x_t = h_s(z_t) + e_t
 * Particles are complete harvest-to-sowing histories drawn from the practice library. Each is run through the same
 * f and compared with field-level observations (dark and bright fifths of the pixels). The posterior is therefore the answer of an observer who knows the
 * simulator but not the events: an optimistic bound on what any detector could infer from the same images.
 */
export const CLASSES = ['burnComplete', 'burnPartial', 'burnLocal', 'tillage', 'removal', 'retained'] as const;
export type Cls = (typeof CLASSES)[number];
export const CLASS_LABEL: Record<Cls, string> = { burnComplete: 'Complete burning', burnPartial: 'Partial burning', burnLocal: 'Localised burning', tillage: 'Incorporation or tillage', removal: 'Residue removal', retained: 'Residue retained or mulched' };
const LIB: Record<Cls, string[]> = { burnComplete: ['burnComplete'], burnPartial: ['burnPartial'], burnLocal: ['burnLocal'], tillage: ['conventional', 'incorporate', 'superSeeder'], removal: ['bale', 'zeroTill', 'manual'], retained: ['happySeeder', 'mulch', 'retained'] };
export const classOf = (practice: string): Cls | null => CLASSES.find(c => LIB[c].includes(practice)) ?? null;
export const STATES = ['Standing rice', 'Stubble or straw', 'Burn scar', 'Bare or tilled soil', 'Wet soil', 'Wheat canopy'] as const;
export interface Particle { cls: Cls; practice: string; harvest: number; burn: number | null; frac: number; fr: number[]; traj: Float32Array[] }
export interface Bank { from: number; to: number; parts: Particle[]; soil: string }
export interface Obs { sensor: SensorId; day: number; t: number; bands: string[]; y: number[]; n: number; fire?: number }

const D0 = (y: number) => dayOf(y, 9, 12), D1 = (y: number) => dayOf(y + 1, 1, 10);
export const windowOf = (day: number): number | null => { for (const y of [2024, 2025]) if (day >= D0(y) && day <= D1(y)) return y; return null; };

export function makeBank(w: World, year: number, M = 3000, seed = 1, hr?: [number, number]): Bank {
  const from = D0(year), to = D1(year), parts: Particle[] = [], r = new RNG(hash(seed, year, 909));
  for (let i = 0; i < M; i++) {
    const cls = CLASSES[i % CLASSES.length], practice = LIB[cls][r.int(0, LIB[cls].length - 1)], p = PRACTICES[practice], evs: Ev[] = [], h = hr ? r.int(hr[0], hr[1]) : r.int(dayOf(year, 9, 26), dayOf(year, 11, 16));
    const z = initial(), dur = r.int(93, 130); z[Z.CROP] = 1; z[Z.DUR] = dur; z[Z.DAS] = Math.max(20, dur + r.int(1, 12) - (h - from)); z[Z.VIG] = r.range(0.8, 1); z[Z.PUD] = 1; z[Z.SM] = 0.95; z[Z.SMR] = 0.95; z[Z.ROUGH] = 0.8; z[Z.LOOSE] = 0; z[Z.HGT] = 0.8;
    let hs = 1; if (r.chance(0.24)) { hs = r.range(0.35, 0.72); const salt = r.int(1, 1e6), h1 = h - r.int(1, 4); evs.push(mkEv(h1, p.harvest, r, { hi: hs, salt }), mkEv(h, p.harvest, r, { lo: hs, hi: 1, salt })); } else evs.push(mkEv(h, p.harvest, r)); const res = residueSteps(p.alt && r.chance(p.altP ?? 0) ? p.alt : p.steps, h, r, w.weather, dayOf(year, 10, 25), evs); Object.assign(res.ev!, { crop: 2, cropDur: 150 });
    evs.sort((a, b) => a.day - b.day || order(a.op) - order(b.op)); const pe = evs.filter(e => e.hi < 1 || e.lo > 0); let zs: [number, number][] = [[0, 1]];
    pe.forEach((e, j) => { if (e.lo > 0) return; const k = pe.findIndex(q => q.lo > 0 && q.salt === e.salt); zs = zs.flatMap(([g, f]) => [[g | (1 << j), f * e.hi], [k > 0 ? g | (1 << k) : g, f * (1 - e.hi)]] as [number, number][]); });
    const o = integrate(evs, pe, zs.map(q => q[0]), false, w.weather, to + 1, from, z); parts.push({ cls, practice, harvest: h, burn: res.burn, frac: res.frac, fr: zs.map(q => q[1]), traj: o.traj });
  }
  return { from, to, parts, soil: w.soil };
}
/** Share of the contrast between burned and unburned parts that survives a sensor's pixel size: 1 is fully resolved, 0 fully mixed. */
const RESOLVED: Record<string, [number, number]> = { vhr: [1, 0.85], planet: [0.95, 0.3], s2: [0.75, 0.05] };
/** Relative spread of the outer fifths within a uniform field, from vigour, moisture, residue rows and noise. Medians over uniform fields of seeds 9001 to 9003. */
const SPREAD: Record<string, number> = { vhr: 0.10, planet: 0.10, s2: 0.065 };
function predict(b: Bank, p: Particle, t: number, o: Obs, sar: boolean): number[] {
  const k = Math.max(0, Math.floor(t) - 1 - b.from) * S, bands = o.bands, n = bands.length, sf = SOILS[b.soil].f, m = bands.map(() => 0), R = p.traj.map(tr => { const s = zoneSurf(tr, k); return bands.map(q => (sar ? sigmaSurf(q as 'VV' | 'VH', s, tr[k + Z.ROUGH], tr[k + Z.LOOSE] + tr[k + Z.STUB]) : reflect(s, BI[q as Band], sf))); });
  R.forEach((r, j) => r.forEach((v, q) => { m[q] += p.fr[j] * v; })); if (sar) return m.map(v => 10 * Math.log10(v));
  const res = RESOLVED[o.sensor][p.cls === 'burnLocal' ? 1 : 0], sp = SPREAD[o.sensor], nir = Math.max(bands.indexOf('B8'), bands.indexOf('B8A')), out = new Array<number>(2 * n).fill(0), ord = R.map((_, j) => j).sort((i, j) => R[i][nir] - R[j][nir]);
  // Darkest and brightest fifth of a mixture of zones.
  for (const [off, seq, sg] of [[0, ord, -1], [n, ord.slice().reverse(), 1]] as [number, number[], number][]) { let left = 0.2; for (const j of seq) { const f = Math.min(left, p.fr[j]); left -= f; for (let q = 0; q < n; q++) out[off + q] += f / 0.2 * R[j][q]; } for (let q = 0; q < n; q++) out[off + q] = (m[q] + res * (out[off + q] - m[q])) * (1 + sg * sp); }
  return out;
}
export function stateLabel(z: Float32Array, o: number): number {
  if (z[o + Z.CROP] === 1) return 0; if (z[o + Z.CROP] === 2 && z[o + Z.LAIG] > 0.35) return 5; if (z[o + Z.CHAR] > 0.18) return 2;
  const s = zoneSurf(z, o); if (s.res > 0.42) return 1; return s.sm > 0.55 || s.water > 0.3 ? 4 : 3;
}
/** Area-weighted true state shares of a field. */
export function stateShares(fr: number[], traj: Float32Array[], o: number): number[] { const a = STATES.map(() => 0); traj.forEach((t, j) => { a[stateLabel(t, o)] += fr[j]; }); return a; }
export const trueShares = (s: FieldSim, t: number) => stateShares(s.zones.map(z => z.frac), s.traj, dayOffsets(s, t).a);

/**
 * Field summary of an actual simulated image, using only pixels the delivered mask calls clear.
 * Optical images are reduced to the mean of the darkest fifth and of the brightest fifth of the field (ordered by NIR),
 * which keeps the contrast that reveals partial events. Radar is reduced to its mean because of speckle.
 */
export function fieldMean(w: World, sim: FieldSim, im: Image): { y: number[]; n: number; bands: string[] } {
  const f = sim.field, bands = Object.keys(im.bands), g = SENSORS[im.sensor].gsd, edge = Math.min(g * 0.9, 9), px = new Set<number>(), X = 720;
  for (let i = 0; i < f.cells.length; i++) { const c = f.cells[i]; if (f.edge[i] < edge) continue; const x = Math.floor((c % X - im.win.x) / g), y = Math.floor((((c / X) | 0) - im.win.y) / g); if (x < 0 || y < 0 || x >= im.w || y >= im.h || im.mask[y * im.w + x]) continue; if (g === 1 && (x % 3 || y % 3)) continue; px.add(y * im.w + x); }
  const rows = [...px].map(k => { const x = (k % im.w + 0.5) * g, y = (((k / im.w) | 0) + 0.5) * g; return bands.map(b => { const B = im.bands[b]; return B.d[Math.min(B.h - 1, Math.floor(y / B.gsd)) * B.w + Math.min(B.w - 1, Math.floor(x / B.gsd))]; }); }), n = rows.length, mean = (r: number[][]) => bands.map((_, k) => r.reduce((a, q) => a + q[k], 0) / Math.max(1, r.length));
  if (SENSORS[im.sensor].kind === 'sar') return { y: mean(rows), n, bands }; const nir = Math.max(bands.indexOf('B8'), bands.indexOf('B8A')), q = Math.max(1, Math.round(n / 5)); rows.sort((p, r) => p[nir] - r[nir]); return { y: [...mean(rows.slice(0, q)), ...mean(rows.slice(-q))], n, bands };
}
export const fieldWin = (sim: FieldSim, pad = 14, snap = 60) => { const [a, b, c, d] = sim.field.bbox, x = Math.max(0, Math.floor((a - pad) / snap) * snap), y = Math.max(0, Math.floor((b - pad) / snap) * snap); return { x, y, w: Math.min(720 - x, Math.ceil((c + pad - x) / snap) * snap), h: Math.min(720 - y, Math.ceil((d + pad - y) / snap) * snap) }; };
const INFER_BANDS: Partial<Record<SensorId, string[]>> = { vhr: ['B2', 'B4', 'B8'], planet: ['B2', 'B4', 'B8'], s2: ['B2', 'B4', 'B8A', 'B11', 'B12'], s1: ['VV', 'VH'] };
export function obsOf(w: World, sim: FieldSim, id: SensorId, day: number, o: ObsOpts, extra?: Parameters<typeof observe>[6]): Obs | null {
  if (SENSORS[id].kind === 'optical' && !extra?.clear && cloudParams(w, id, day, o).missing) return null;
  const im = observe(w, id, day, o, INFER_BANDS[id], fieldWin(sim), extra), m = fieldMean(w, sim, im); if (im.missing || m.n < 3) return null; return { sensor: id, day, t: day + SENSORS[id].hour / 24, bands: m.bands, y: m.y, n: m.n };
}
export function fireObs(w: World, sim: FieldSim, day: number, o: ObsOpts): Obs | null { const p = firePasses(w, 'viirs', day, o); if (!p.length || p.every(q => q.cloud)) return null; const hit = p.some(q => q.detections.some(d => d.inside.includes(sim.field.id))); return { sensor: 'viirs', day, t: day + 13.5 / 24, bands: [], y: [], n: 1, fire: hit ? 1 : 0 }; }
export function planObs(o: ObsOpts, from: number, to: number): { sensor: SensorId; day: number }[] { const r: { sensor: SensorId; day: number }[] = []; for (const s of ['vhr', 'planet', 's2', 's1', 'viirs'] as SensorId[]) for (const d of acquisitions(s, o, from, to)) if (s !== 'planet' || d % 2 === 0) r.push({ sensor: s, day: d }); return r.sort((a, b) => a.day - b.day); }

/** Likelihood settings: additive and relative model error, and the tempering exponent. Chosen by the calibration check in tests/ and docs/. */
export const TUNE = { a: 0.01, b: 0.12, lam: 0.5, ess: 5, out: 0.04 };
const llCache = new WeakMap<Bank, WeakMap<Obs, { l: Float32Array; k: number }>>();
/** log p(x | particle) for every particle. Robust: a small share (TUNE.out) of observations may be contaminated by unmasked shadow or haze. */
function logLik(b: Bank, o: Obs): Float32Array {
  let mc = llCache.get(b); if (!mc) llCache.set(b, mc = new WeakMap()); const hit = mc.get(o); if (hit && hit.k === TUNE.a + TUNE.b + TUNE.out) return hit.l; const l = new Float32Array(b.parts.length), sar = SENSORS[o.sensor].kind === 'sar', nb = 3.5 / Math.max(3.5, o.y.length);
  b.parts.forEach((p, i) => {
    if (o.fire !== undefined) { const on = p.burn === o.day; l[i] = Math.log(o.fire ? (on ? 0.10 : 0.018) : on ? 0.90 : 0.982); return; }
    const m = predict(b, p, o.t, o, sar); let q = 0; for (let k = 0; k < m.length; k++) { const u = (o.y[k] - m[k]) / (sar ? 1.5 : TUNE.a + TUNE.b * m[k]); q += u * u; }
    l[i] = Math.log((1 - TUNE.out) * Math.exp(-0.5 * q * nb) + TUNE.out * Math.exp(-6));
  });
  mc.set(o, { l, k: TUNE.a + TUNE.b + TUNE.out }); return l;
}
export interface Post { classes: Record<Cls, number>; burned: number; burnedSoFar: number; states: number[]; frac: [number, number, number]; harvest: [number, number]; ess: number; lam: number; nObs: number }
/** Importance-weighted posterior at time t using observations up to t. Tempering accounts for correlated model error and for the finite particle set. */
export function posterior(b: Bank, obs: Obs[], t: number): Post {
  const use = obs.filter(o => o.t <= t + 1e-6), W = new Float64Array(b.parts.length); let mx = -1e9;
  for (const o of use) { const l = logLik(b, o); for (let i = 0; i < W.length; i++) W[i] += l[i]; }
  // Errors of the forward model repeat from image to image, so long series are tempered more than a few images.
  // Temper further until at least TUNE.ess particles carry the weight, so that a lucky single match cannot look like certainty.
  const LL = W.slice(); const nImg = use.filter(o => o.fire === undefined).length; let s2 = 0, lam = Math.max(TUNE.lam, Math.min(1, 3 / Math.max(1, nImg))); for (const v of LL) mx = Math.max(mx, v);
  for (let k = 0; k < 14; k++) { let s = 0; s2 = 0; for (let i = 0; i < W.length; i++) { W[i] = Math.exp((LL[i] - mx) * lam); s += W[i]; } for (let i = 0; i < W.length; i++) { W[i] /= s; s2 += W[i] * W[i]; } if (1 / s2 >= TUNE.ess) break; lam *= 0.8; }
  const classes = Object.fromEntries(CLASSES.map(c => [c, 0])) as Record<Cls, number>, states = STATES.map(() => 0); let burned = 0, sofar = 0; const k = Math.max(0, Math.min(b.to, Math.floor(t)) - 1 - b.from) * S; const fr: [number, number][] = [], hv: [number, number][] = [];
  b.parts.forEach((p, i) => { const q = W[i]; classes[p.cls] += q; if (p.burn !== null) { burned += q; if (p.burn < Math.floor(t)) sofar += q; } if (q > 1e-6) { fr.push([p.burn !== null && p.burn < Math.floor(t) ? p.frac : 0, q]); hv.push([p.harvest, q]); const a = stateShares(p.fr, p.traj, k); a.forEach((v, j) => { states[j] += v * q; }); } });
  const qt = (a: [number, number][], u: number) => { a.sort((x, y) => x[0] - y[0]); let c = 0; for (const [v, q] of a) { c += q; if (c >= u) return v; } return a[a.length - 1]?.[0] ?? 0; };
  return { classes, burned, burnedSoFar: sofar, states, frac: [qt(fr, 0.1), qt(fr, 0.5), qt(fr, 0.9)], harvest: [qt(hv, 0.1), qt(hv, 0.9)], ess: 1 / s2, lam, nObs: use.length };
}
/**
 * Two-stage importance sampling. The harvest-date prior is uniform and independent of the pathway, so once the first pass has
 * confined the harvest to a few days, a second bank drawn only from that interval targets the same posterior with more particles.
 */
export function inferEvents(w: World, year: number, b: Bank, obs: Obs[], t: number, cache?: Map<string, Bank>, key = ''): Post {
  const p = posterior(b, obs, t), a = Math.max(dayOf(year, 9, 26), p.harvest[0] - 3), z = Math.min(dayOf(year, 11, 16), p.harvest[1] + 3); if (z - a > 24) return p;
  const k = `${key}|${a}|${z}`; let c = cache?.get(k); if (!c) { c = makeBank(w, year, 2400, 2, [a, z]); if (cache) { while (cache.size > 2) cache.delete(cache.keys().next().value!); cache.set(k, c); } } return posterior(c, obs, t);
}
/** Verdict wording shared by the interface and the challenge. */
export function verdict(p: number): 'burned' | 'not burned' | 'not identifiable' { return p > 0.85 ? 'burned' : p < 0.15 ? 'not burned' : 'not identifiable'; }
