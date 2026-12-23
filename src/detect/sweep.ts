import type { World } from '../sim/world';
import { N, dayOffsets, Z } from '../sim/world';
import { fieldReflect } from '../observe/latent';
import { SENSORS, isClearAt, observe, type ObsOpts, type SensorId } from '../observe/sensors';
import { RNG, hash } from '../core/rng';
import { evaluate, METHODS, type MethodId } from './methods';
import type { SweepRow } from '../engine/protocol';
import { toDate } from '../core/dates';

/** Performance against resolution (same dates and spectral bands, coarser sampling) and against revisit interval (field-mean dNBR). */
export function sweep(w: World, q: { method: MethodId; th: number; a: number; b: number; obs: ObsOpts; kind: 'resolution' | 'revisit' }, progress: (p: number) => void): SweepRow[] {
  if (q.kind === 'resolution') {
    const base = SENSORS.s2, m: MethodId = ['multi', 'fusion', 'calendar', 'series'].includes(q.method) ? 'dnbr' : q.method, th = m === q.method ? q.th : METHODS.find(x => x.id === 'dnbr')!.def, keep = { ...base, bands: { ...base.bands } }, rows: SweepRow[] = [];
    try { [3, 10, 20, 30, 60].forEach((g, i, all) => { base.gsd = g; for (const b in base.bands) base.bands[b] = g; const p = { before: observe(w, 's2', q.a, q.obs, ['B2', 'B3', 'B4', 'B8', 'B8A', 'B12']), after: observe(w, 's2', q.b, q.obs, ['B2', 'B3', 'B4', 'B8', 'B8A', 'B12']) }, e = evaluate(w, m, p, th, q.a, q.b, g); rows.push({ key: String(g), label: g + ' m', f1: e.f1, precision: e.precision, recall: e.recall }); progress((i + 1) / all.length); }); } finally { Object.assign(base, keep); }
    return rows;
  }
  // Revisit: a burned field counts as detected if any clear post-fire date shows a field-mean dNBR above threshold relative to the previous clear date.
  const y = toDate(q.b).getUTCFullYear(), th = 0.15, soil = w.soil, burns = w.sims.flatMap(s => s.plan.seasons.filter(k => k.year === y && k.burnDay !== null).map(k => ({ s, d: k.burnDay!, f: k.burnFrac })));
  return [1, 2, 5, 10, 16, 30, 90].map(iv => {
    let hit = 0, delay = 0, tot = 0; for (const { s, d } of burns) for (let off = 0; off < Math.min(iv, 10); off++) {
      tot++; let prev: number | null = null; const r = new RNG(hash(w.cfg.seed, 1213, s.field.id, iv, off)), st = off * Math.max(1, Math.floor(iv / 10));
      for (let t = d - 2 * iv - 10 + ((st - (d - 2 * iv - 10)) % iv + iv) % iv; t < d + 45; t += iv) { if (!isClearAt(w, 's2', t, q.obs, s.field.cx, s.field.cy).clear) continue; const v = fieldReflect(s, t + 0.45, [7, 9], soil), a = v[0] * (1 + r.normal(0, 0.03)), b = v[1] * (1 + r.normal(0, 0.03)), n = (a - b) / (a + b); if (t > d && prev !== null && prev - n > th && charLeft(s, t)) { hit++; delay += t - d; break; } prev = n; } }
    return { key: String(iv), label: iv + ' d', recall: tot ? hit / tot : 0, delay: hit ? delay / hit : NaN };
  });
}
/** Only drops that coincide with residual char are credited, so later tillage is not counted as detecting the fire. */
const charLeft = (s: World['sims'][number], t: number) => { const o = dayOffsets(s, t + 0.45).a; return s.traj.some(z => z[o + Z.CHAR] > 0.06); };
export type { SensorId }; void N;
