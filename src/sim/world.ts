import { hash, fbm, noise2, hash01, RNG } from '../core/rng';
import { NDAYS, END } from '../core/dates';
import { makeLayout, N, LC, type Field, type Layout } from '../landscape/layout';
import { makeWeather, type Region, type Weather } from './weather';
import { REGIONS, SCENARIOS, CROPS, OPS, type Pattern } from './config';
import { planField, order, type Ev, type Plan } from './plan';
import { S, Z, applyOp, initial, irrigationRule, stepDay } from './state';

export interface Cfg { seed: number; region: string; scenario: string; soil?: string; fieldScale?: number }
export interface Zone { sig: number; frac: number; count: number }
/** Trajectory of one field: a small set of zones, each a full dynamical system. */
export interface FieldSim { field: Field; plan: Plan; events: Ev[]; zones: Zone[]; cellZone: Uint8Array; traj: Float32Array[]; from: number }

/** Rank-normalised spatial ordering in [0,1): thresholding at p selects exactly a fraction p of the cells. */
const rankCache = new WeakMap<Field, Map<string, Float32Array>>();
export function rankMap(f: Field, L: Layout, pattern: Pattern, salt: number): Float32Array {
  let m = rankCache.get(f); if (!m) rankCache.set(f, m = new Map());
  const key = pattern + salt, hit = m.get(key); if (hit) return hit;
  const n = f.cells.length, q = new Float32Array(n), s = salt & 0xffff, along = f.rowDir ? f.vcoord : f.ucoord, across = f.rowDir ? f.ucoord : f.vcoord;
  let a0 = 1e9, a1 = -1e9, c0 = 1e9; for (let i = 0; i < n; i++) { a0 = Math.min(a0, along[i]); a1 = Math.max(a1, along[i]); c0 = Math.min(c0, across[i]); }
  const rev = hash01(salt, 1) < 0.5, ang = hash01(salt, 2) * 6.283;
  for (let i = 0; i < n; i++) {
    const c = f.cells[i], x = c % N, y = (c / N) | 0, u = f.ucoord[i], v = f.vcoord[i];
    if (pattern === 'strip') { const k = Math.floor((across[i] - c0) / 4.3), t = (along[i] - a0) / (a1 - a0 + 1e-6); q[i] = (rev ? -k : k) + ((k & 1) !== +rev ? t : 1 - t) * 0.98 * (rev ? -1 : 1); }
    else if (pattern === 'front') q[i] = u * Math.cos(ang) + v * Math.sin(ang) + (fbm(x / 22, y / 22, s, 3) - 0.5) * 46 + (noise2(x / 3, y / 3, s + 5) - 0.5) * 5;
    else if (pattern === 'patch') q[i] = fbm(x / 30, y / 30, s, 4) * 100 + (u * Math.cos(ang) + v * Math.sin(ang)) * 0.22 + (noise2(x / 2.5, y / 2.5, s + 9) - 0.5) * 7;
    else if (pattern === 'windrow') { const k = (across[i] - c0) / 4.3, d = Math.abs(k - Math.floor(k) - 0.5); q[i] = (d < 0.19 ? 0 : 60 + d * 40) + fbm(along[i] / 16 + Math.floor(k) * 7.3, Math.floor(k) * 0.37, s, 2) * 40; }
    else q[i] = i;
  }
  const idx = new Uint32Array(n); for (let i = 0; i < n; i++) idx[i] = i;
  const ord = Array.from(idx).sort((a, b) => q[a] - q[b]), out = new Float32Array(n); for (let i = 0; i < n; i++) out[ord[i]] = i / n;
  if (m.size > 24) m.delete(m.keys().next().value!); m.set(key, out); return out;
}

/** Integrate z_{t+1} = f(z_t, a_t, w_t) for every distinct combination of partial operations in the field. */
export function simulateField(field: Field, plan: Plan, L: Layout, w: Weather, days = NDAYS, z0?: Float32Array, from = 0): FieldSim {
  const evs = plan.events.filter(e => e.day >= from && e.day < days).sort((a, b) => a.day - b.day || order(a.op) - order(b.op));
  const partial = evs.filter(e => e.lo > 0 || e.hi < 1), n = field.cells.length, sig = new Uint32Array(n);
  partial.slice(0, 31).forEach((e, k) => { const q = rankMap(field, L, e.pattern, e.salt); for (let i = 0; i < n; i++) if (q[i] >= e.lo && q[i] < e.hi) sig[i] |= 1 << k; });
  const cnt = new Map<number, number>(); for (let i = 0; i < n; i++) cnt.set(sig[i], (cnt.get(sig[i]) ?? 0) + 1);
  const zones = [...cnt.entries()].sort((a, b) => b[1] - a[1]).map(([s, c]) => ({ sig: s, count: c, frac: c / n }));
  const zi = new Map(zones.map((z, i) => [z.sig, i])), cellZone = new Uint8Array(n); for (let i = 0; i < n; i++) cellZone[i] = zi.get(sig[i])!;
  const r = integrate(evs, partial, zones.map(z => z.sig), plan.rainfed, w, days, from, z0);
  return { field, plan, events: r.events, zones, cellZone, traj: r.traj, from };
}
export function integrate(evs: Ev[], partial: Ev[], sigs: number[], rainfed: boolean, w: Weather, days: number, from: number, z0?: Float32Array) {
  const traj = sigs.map(() => new Float32Array((days - from) * S)), cur = sigs.map(() => z0 ? z0.slice() : initial()), auto: Ev[] = []; let k = 0;
  const pi = new Map(partial.map((e, i) => [e, i]));
  for (let d = from; d < days; d++) {
    const today: Ev[] = []; while (k < evs.length && evs[k].day <= d) today.push(evs[k++]);
    let irr = irrigationRule(cur[0], w, d, rainfed);
    if (irr) auto.push({ day: d, op: 'irrigate', lo: 0, hi: 1, pattern: 'front', salt: 7 + (d % 5), h0: 7, dur: 8, auto: true });
    for (let j = 0; j < cur.length; j++) {
      const z = cur[j]; let water = irr;
      for (const e of today) { const b = pi.get(e); if (b !== undefined && !(sigs[j] & (1 << b))) continue; water += applyOp(z, e); }
      stepDay(z, w, d, water); traj[j].set(z, (d - from) * S);
    }
  }
  return { traj, events: [...evs, ...auto].sort((a, b) => a.day - b.day) };
}

export class World {
  layout: Layout; weather: Weather; region: Region; sims: FieldSim[]; soil: string;
  /** Persistent cell-level heterogeneity: vigour, moisture and residue variation. */
  hetV: Float32Array; hetM: Float32Array; hetF: Float32Array; cellIdx: Int32Array;
  constructor(public cfg: Cfg, layout?: Layout) {
    this.region = REGIONS[cfg.region]; const sc = SCENARIOS[cfg.scenario]; this.soil = cfg.soil ?? this.region.soil;
    this.layout = layout ?? makeLayout(cfg.seed, { fieldScale: cfg.fieldScale });
    this.weather = makeWeather(this.region, cfg.seed, { rainScale: sc.rainScale, onsetShift: sc.monsoon });
    const hs = hash(cfg.seed, 55) & 0xffff; this.hetV = new Float32Array(N * N); this.hetM = new Float32Array(N * N); this.hetF = new Float32Array(N * N); this.cellIdx = new Int32Array(N * N).fill(-1);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const i = y * N + x; this.hetV[i] = (fbm(x / 34, y / 34, hs, 3) - 0.5) * 2 + (hash01(x, y, hs) - 0.5) * 0.35; this.hetM[i] = (fbm(x / 48, y / 48, hs + 31, 2) - 0.5) * 2; this.hetF[i] = hash01(x, y, hs + 3) * 2 - 1; }
    const r = new RNG(hash(cfg.seed, 404));
    this.sims = this.layout.fields.map(f => { const sys = r.weighted(this.region.mix); return simulateField(f, planField(cfg.seed, f.id, sys, this.region, sc, this.weather), this.layout, this.weather); });
    this.layout.fields.forEach(f => { for (let i = 0; i < f.cells.length; i++) this.cellIdx[f.cells[i]] = i; });
  }
  /** A world that differs only in one field: the counterfactual used by the comparison laboratory. */
  withField(id: number, sim: FieldSim): World { const w: World = Object.create(World.prototype); Object.assign(w, this); w.sims = this.sims.slice(); w.sims[id] = sim; return w; }
  fieldAt(x: number, y: number): FieldSim | null { const xi = x | 0, yi = y | 0; if (xi < 0 || yi < 0 || xi >= N || yi >= N) return null; const f = this.layout.fieldId[yi * N + xi]; return f < 0 ? null : this.sims[f]; }
}

/** Operation in progress on day d, if any, that spreads across the field through the day. */
export function activeOp(s: FieldSim, t: number): { e: Ev; p: number } | null {
  const d = Math.floor(t), h = (t - d) * 24; let best: Ev | null = null;
  for (const e of s.events) { if (e.day < d) continue; if (e.day > d) break; if (!best || order(e.op) < order(best.op)) best = e; }
  if (!best) return null; return { e: best, p: Math.max(0, Math.min(1, (h - best.h0) / best.dur)) };
}
/** Offsets into the zone trajectories for time t. During an operation, cells already reached show the end-of-day state. */
export function dayOffsets(s: FieldSim, t: number): { a: number; b: number; rank: Float32Array | null; thr: number; op: Ev | null } {
  const d = Math.min(END, Math.floor(t)), act = activeOp(s, t), last = (s.traj[0].length / S) - 1, k = Math.max(0, Math.min(last, d - s.from)), b = k * S, a = Math.max(0, k - 1) * S;
  if (!act) return { a, b: a, rank: null, thr: 0, op: null };
  if (act.p >= 1) return { a: b, b, rank: null, thr: 1, op: act.e }; if (act.p <= 0) return { a, b: a, rank: null, thr: 0, op: act.e };
  return { a, b, rank: null, thr: act.e.lo + act.p * (act.e.hi - act.e.lo), op: act.e };
}
/** Exact latent fraction of the field burned in the current residue cycle (since the last harvest). */
export function burnedFraction(s: FieldSim, t: number, within = 60): number { const o = dayOffsets(s, t).b; let f = 0; s.zones.forEach((z, j) => { if (s.traj[j][o + Z.BURNAGE] < within) f += z.frac; }); return f; }
export function mainZone(s: FieldSim, t: number): Float32Array { const o = dayOffsets(s, t).b; return s.traj[0].subarray(o, o + S); }
export { N, LC, Z, S, OPS, CROPS };
