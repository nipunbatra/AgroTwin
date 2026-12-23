import { RNG, hash } from '../core/rng';
import { N, World } from '../sim/world';
import { SENSORS, type ObsOpts, type SensorId } from './sensors';
export interface Burn { field: number; start: number; dur: number; area: number; frac: number }
export interface Detection { sensor: SensorId; day: number; hour: number; x: number; y: number; size: number; cx: number; cy: number; burning: number[]; inside: number[]; conf: 'low' | 'nominal' | 'high' }
export interface FirePass { sensor: SensorId; day: number; hour: number; cloud: boolean; detections: Detection[]; grid: { x0: number; y0: number; size: number } }
/** All residue fires of the day: the latent truth. */
export function burnsOn(w: World, day: number): Burn[] { const r: Burn[] = []; for (const s of w.sims) for (const e of s.events) { if (e.day > day) break; if (e.day === day && e.op === 'burn') r.push({ field: s.field.id, start: e.h0, dur: e.dur, frac: e.hi - e.lo, area: (e.hi - e.lo) * s.field.area }); } return r; }
const PASS: Partial<Record<SensorId, number[]>> = { viirs: [12.75, 13.55], modis: [13.5] };
/** Active-fire passes. Detection needs flaming at the overpass, enough flaming area for the footprint, and a view through cloud and smoke. */
export function firePasses(w: World, id: SensorId, day: number, o: ObsOpts): FirePass[] {
  if (!o.interval[id] || day % o.interval[id] !== 0) return []; const sz = SENSORS[id].gsd, burns = burnsOn(w, day);
  return (PASS[id] ?? []).map((h, k) => {
    const r = new RNG(hash(w.cfg.seed, 99, day, k, sz)), hour = h + r.normal(0, 0.25), x0 = -r.range(0, sz), y0 = -r.range(0, sz), cloud = r.chance(Math.min(0.95, w.weather.cloud[day] * o.cloudMul * 0.8)), det: Detection[] = [];
    for (let y = y0; y < N; y += sz) for (let x = x0; x < N; x += sz) {
      const inside: number[] = [], burning: number[] = []; let A = 0;
      for (const s of w.sims) if (s.field.cx >= x && s.field.cx < x + sz && s.field.cy >= y && s.field.cy < y + sz) inside.push(s.field.id);
      for (const b of burns) if (inside.includes(b.field) && hour >= b.start && hour <= b.start + b.dur) { burning.push(b.field); A += b.area * Math.min(1, 0.22 / b.dur); }
      if (!A || cloud) continue; const half = id === 'viirs' ? 420 : 1500, pr = 1 / (1 + Math.exp(-(Math.log(A / half)) / 0.4)) * (1 - 0.45 * w.weather.haze[day]);
      if (r.chance(pr)) det.push({ sensor: id, day, hour, x, y, size: sz, cx: x + sz / 2, cy: y + sz / 2, burning, inside, conf: pr > 0.8 ? 'high' : pr > 0.4 ? 'nominal' : 'low' });
    }
    return { sensor: id, day, hour, cloud, detections: det, grid: { x0, y0, size: sz } };
  });
}
