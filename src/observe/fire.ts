import { RNG, hash } from '../core/rng';
import { N, World } from '../sim/world';
import { firesAt, FIRE, airAt, radiance, brightness, fuelOf } from './heat';
import { SENSORS, type ObsOpts, type SensorId } from './sensors';
export interface Burn { field: number; start: number; dur: number; area: number; frac: number }
export interface Detection { sensor: SensorId; day: number; hour: number; x: number; y: number; size: number; cx: number; cy: number; burning: number[]; inside: number[]; conf: 'low' | 'nominal' | 'high'; /** Fire radiative power, MW, with 15% noise. */ frp: number }
export interface FirePass { sensor: SensorId; day: number; hour: number; cloud: boolean; detections: Detection[]; grid: { x0: number; y0: number; size: number } }
/** All residue fires of the day: the latent truth. */
export function burnsOn(w: World, day: number): Burn[] { const r: Burn[] = []; for (const s of w.sims) for (const e of s.events) { if (e.day > day) break; if (e.day === day && e.op === 'burn') r.push({ field: s.field.id, start: e.h0, dur: e.dur, frac: e.hi - e.lo, area: (e.hi - e.lo) * s.field.area }); } return r; }
const PASS: Partial<Record<SensorId, number[]>> = { viirs: [12.75, 13.55], modis: [13.5] };
/** Active-fire passes. Detection needs flaming at the overpass, enough flaming area for the footprint, and a view through cloud and smoke. */
/** `at` replaces the overpass hour, for a hypothetical pass at another moment. */
export function firePasses(w: World, id: SensorId, day: number, o: ObsOpts, at?: number): FirePass[] {
  if (at === undefined && (!o.interval[id] || day % o.interval[id] !== 0)) return []; const sz = SENSORS[id].gsd, burns = burnsOn(w, day);
  return (at === undefined ? PASS[id] ?? [] : [at]).map((h, k) => {
    const r = new RNG(hash(w.cfg.seed, 99, day, k, sz)), hour = at !== undefined ? (r.normal(), at) : h + r.normal(0, 0.25), x0 = -r.range(0, sz), y0 = -r.range(0, sz), cloud = r.chance(Math.min(0.95, w.weather.cloud[day] * o.cloudMul * 0.8)), det: Detection[] = [];
    for (let y = y0; y < N; y += sz) for (let x = x0; x < N; x += sz) {
      const inside: number[] = [], burning: number[] = []; let A = 0;
      for (const s of w.sims) if (s.field.cx >= x && s.field.cx < x + sz && s.field.cy >= y && s.field.cy < y + sz) inside.push(s.field.id);
      for (const b of burns) if (inside.includes(b.field) && hour >= b.start && hour <= b.start + b.dur) { burning.push(b.field); A += b.area * Math.min(1, 0.22 / b.dur); }
      if (!A || cloud) continue; const half = id === 'viirs' ? 420 : 1500, pr = 1 / (1 + Math.exp(-(Math.log(A / half)) / 0.4)) * (1 - 0.45 * w.weather.haze[day]);
      if (r.chance(pr)) det.push({ sensor: id, day, hour, x, y, size: sz, cx: x + sz / 2, cy: y + sz / 2, burning, inside, conf: pr > 0.8 ? 'high' : pr > 0.4 ? 'nominal' : 'low', frp: frpAt(w, day, hour, burning) });
    }
    return { sensor: id, day, hour, cloud, detections: det, grid: { x0, y0, size: sz } };
  });
}
const frpAt = (w: World, day: number, hour: number, fields: number[]) => firesAt(w, day + hour / 24).filter(f => fields.includes(f.sim.field.id)).reduce((a, f) => a + f.frp, 0) * Math.exp(new RNG(hash(w.cfg.seed, 98, day, Math.round(hour * 60))).normal(0, 0.15));
/** Mid-infrared (3.74 um) brightness temperature of each cell of a pass, in K. Cells reach beyond the simulated scene, where only background is known. */
export interface MidIR { x0: number; y0: number; size: number; n: number; T: Float32Array }
export function midInfrared(w: World, p: FirePass, x0: number, span: number, top = x0): MidIR {
  const sz = p.grid.size, i0 = Math.floor((x0 - p.grid.x0) / sz), j0 = Math.floor((top - p.grid.y0) / sz), n = Math.ceil(span / sz) + 1, T = new Float32Array(n * n), t = p.day + p.hour / 24, a = airAt(w, t), r = new RNG(hash(w.cfg.seed, 97, p.day, Math.round(p.hour * 60), sz)), hot = radiance(3.74, FIRE.T), fires = firesAt(w, t);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const X = p.grid.x0 + (i + i0) * sz, Y = p.grid.y0 + (j + j0) * sz; let L = radiance(3.74, 273.15 + a.T + 9 * a.sun + r.normal(0, 0.7)), A = 0; for (const f of fires) { const c = f.sim.field; if (c.cx >= X && c.cx < X + sz && c.cy >= Y && c.cy < Y + sz) A += f.frp * 1e3 / (5.67e-11 * FIRE.T ** 4); } L += hot * A / (sz * sz); T[j * n + i] = p.cloud ? 275 + r.normal(0, 3) : Math.min(367, brightness(3.74, L)); }
  return { x0: p.grid.x0 + i0 * sz, y0: p.grid.y0 + j0 * sz, size: sz, n, T };
}
export { fuelOf };
