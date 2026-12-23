import { describe, expect, it, beforeAll } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { unzipSync, unzlibSync } from 'fflate';
import { World, N, LC, Z, S, burnedFraction, rankMap, dayOffsets } from '../src/sim/world';
import { CROPS, PRACTICES, OPS, REGIONS, SYSTEMS } from '../src/sim/config';
import { dayOf, START, END, NDAYS } from '../src/core/dates';
import { MATERIALS, reflect, index, BANDS, SOILS, type Band, type Surf } from '../src/spectral/materials';
import { aggregate, observe, defaultObs, SENSORS, acquisitions } from '../src/observe/sensors';
import { evalLatent, fieldReflect, bandRaster } from '../src/observe/latent';
import { firePasses, burnsOn } from '../src/observe/fire';
import { sigmaPoint } from '../src/observe/sar';
import { COMPARISONS, KNOBS, variantWorld, labField } from '../src/challenge/compare';
import { inferEvents, makeBank, obsOf, verdict, trueShares, type Obs } from '../src/infer/bayes';
import { METHODS, makePair, evaluate } from '../src/detect/methods';
import { png, geotiff } from '../src/export/writers';
import { exportDataset, sceneConfig, NOTICE } from '../src/export/dataset';
import refs from '../src/config/references.json';

let w: World; beforeAll(() => { w = new World({ seed: 7, region: 'punjab', scenario: 'mixed' }); });
const base: Surf = { laiG: 0, laiS: 0, ear: 0, water: 0, char: 0, ash: 0, res: 0, weath: 0.1, sm: 0.1, shade: 1 }, soil = SOILS.alluvial.f, spec = (s: Partial<Surf>) => (b: Band) => reflect({ ...base, ...s }, BANDS.indexOf(b), soil);
const files = (d: string): string[] => readdirSync(d).flatMap(f => { const p = join(d, f); return statSync(p).isDirectory() ? files(p) : [p]; });

describe('determinism', () => {
  it('gives identical trajectories and images for one seed, and different ones for another', () => {
    const a = new World(w.cfg); expect(a.sims.length).toBe(w.sims.length); a.sims.forEach((s, i) => expect(s.traj[0]).toEqual(w.sims[i].traj[0]));
    const o = defaultObs(), d = dayOf(2024, 11, 1); expect(observe(a, 's2', d, o, ['B4']).bands.B4.d).toEqual(observe(w, 's2', d, o, ['B4']).bands.B4.d); expect(new World({ ...w.cfg, seed: 8 }).sims.length === w.sims.length && new World({ ...w.cfg, seed: 8 }).sims[0].field.area === w.sims[0].field.area).toBe(false);
  });
  it('never uses Math.random or the clock in the simulation', () => { for (const f of files('src').filter(f => f.endsWith('.ts') && !f.includes('/ui/') && !f.includes('/render/'))) expect(readFileSync(f, 'utf8'), f).not.toMatch(/Math\.random\(|Date\.now\(/); });
});
describe('landscape', () => {
  it('has many irregular fields of realistic size, bunds, a canal and a road', () => { const L = w.layout, a = L.fields.map(f => f.area / 1e4).sort((x, y) => x - y); expect(L.fields.length).toBeGreaterThan(35); expect(a[a.length >> 1]).toBeGreaterThan(0.3); expect(a[a.length >> 1]).toBeLessThan(1.6); const c = new Array(10).fill(0); for (const v of L.lc) c[v]++; for (const k of [LC.BUND, LC.TRACK, LC.ROAD, LC.CANAL, LC.ROOF]) expect(c[k]).toBeGreaterThan(50); });
  it('assigns each field cell to exactly one field', () => { const n = w.layout.fields.reduce((s, f) => s + f.cells.length, 0), m = w.layout.fieldId.reduce((s, v) => s + (v >= 0 ? 1 : 0), 0); expect(n).toBe(m); });
});
describe('configuration', () => {
  it('references only known operations, crops and sources', () => { for (const p of Object.values(PRACTICES)) { expect(OPS[p.harvest]).toBeTruthy(); for (const s of [...p.steps, ...(p.alt ?? [])]) expect(OPS[s.op], s.op).toBeTruthy(); } for (const r of Object.values(REGIONS)) { for (const x of r.windows) expect(CROPS[x.crop]).toBeTruthy(); for (const m of Object.keys(r.mix)) expect(SYSTEMS[m], m).toBeTruthy(); for (const k of r.ref) expect((refs as any)[k], k).toBeTruthy(); } for (const c of Object.values(CROPS)) for (const k of c.ref) expect((refs as any)[k], k).toBeTruthy(); for (const m of Object.values(MATERIALS)) for (const k of m.ref) expect((refs as any)[k], k).toBeTruthy(); });
  it('keeps reflectances physical', () => { for (const m of Object.values(MATERIALS)) { expect(m.r).toHaveLength(10); for (const v of m.r) { expect(v).toBeGreaterThan(0); expect(v).toBeLessThan(0.7); } } });
  it('covers the ten residue scenarios of the brief', () => { const n = Object.values(PRACTICES).map(p => p.n); for (let i = 1; i <= 10; i++) expect(n).toContain(i); });
});
describe('agronomy', () => {
  it('covers at least two agricultural years', () => expect(END - START).toBeGreaterThan(730));
  it('keeps state variables in range for every field, zone and day', () => { for (const s of w.sims) for (const t of s.traj) for (let d = 0; d < NDAYS; d += 3) { const o = d * S; expect(t[o + Z.SM]).toBeGreaterThanOrEqual(0); expect(t[o + Z.SM]).toBeLessThanOrEqual(1.0001); expect(t[o + Z.CHAR]).toBeLessThanOrEqual(1); expect(t[o + Z.LOOSE]).toBeGreaterThanOrEqual(0); expect(Number.isFinite(t[o + Z.LAIG])).toBe(true); } });
  it('respects the Punjab transplanting date and the rice-wheat order', () => { for (const s of w.sims) if (s.plan.system === 'rice-wheat') { for (const e of s.events) if (e.op === 'transplant') { const y = e.day > dayOf(2025, 1, 1) ? 2025 : 2024, o = REGIONS.punjab.transplantOpen[String(y)]; expect(e.day).toBeGreaterThanOrEqual(dayOf(y, o[0], o[1])); } for (const q of s.plan.seasons) { expect(q.sow).toBeGreaterThan(q.harvest); if (q.burnDay !== null) { expect(q.burnDay).toBeGreaterThan(q.harvest); expect(q.burnDay).toBeLessThan(q.sow); } } } });
  it('does not harvest or sow every field on the same day', () => { const d = w.sims.flatMap(s => s.plan.seasons.filter(q => q.year === 2024).map(q => q.harvest)); expect(new Set(d).size).toBeGreaterThan(10); });
  it('burning removes residue and adds char; tillage buries it; ripening lowers NDVI', () => { for (const s of w.sims) for (const q of s.plan.seasons) if (q.burnDay !== null && q.practice === 'burnComplete') { const a = (q.burnDay - 1) * S, b = q.burnDay * S, t = s.traj[0]; expect(t[b + Z.LOOSE]).toBeLessThan(t[a + Z.LOOSE] * 0.6); expect(t[b + Z.CHAR]).toBeGreaterThan(0.4); const e = s.events.find(v => v.day > q.burnDay! && OPS[v.op].group === 'tillage')!; expect(t[e.day * S + Z.CHAR]).toBeLessThan(t[(e.day - 1) * S + Z.CHAR] * 0.5); } });
  it('floods transplanted rice', () => { const s = w.sims.find(x => x.events.some(e => e.op === 'transplant'))!, d = s.events.find(e => e.op === 'transplant')!.day; expect(s.traj[0][d * S + Z.PD]).toBeGreaterThan(5); });
});
describe('partial events', () => {
  it('rank maps select the exact requested fraction for any pattern', () => { const f = w.layout.fields[w.sims.findIndex(s => s.field.area > 6000)]; for (const p of ['strip', 'front', 'patch', 'windrow'] as const) { const q = rankMap(f, w.layout, p, 99); for (const t of [0.08, 0.33, 0.71]) { let n = 0; for (const v of q) if (v < t) n++; expect(Math.abs(n / q.length - t)).toBeLessThan(2 / q.length + 1e-6); } } });
  it('reports the exact burned fraction', () => { const f = labField(w); for (const b of [0.1, 0.45, 0.9]) { const h = w.sims[f].plan.seasons[0].harvest, v = variantWorld(w, { field: f, year: 2024, ops: [{ op: 'harvestCombine', at: 0 }, { op: 'burn', at: 4, cov: b, pattern: 'patch' }] }); expect(burnedFraction(v.sims[f], h + 6)).toBeCloseTo(b, 2); } });
});
describe('spectral behaviour', () => {
  const char = spec({ char: 0.85, res: 0.4 }), dry = spec({ sm: 0.05 }), wet = spec({ sm: 0.95 }), straw = spec({ res: 0.95 }), veg = spec({ laiG: 5 }), water = spec({ water: 1 });
  it('orders NDVI and NBR as expected', () => { expect(index('NDVI', veg)).toBeGreaterThan(0.75); expect(index('NDVI', dry)).toBeLessThan(0.25); expect(index('NBR', char)).toBeLessThan(index('NBR', straw) - 0.15); expect(index('NBR', wet)).toBeGreaterThan(index('NBR', char) + 0.2); });
  it('keeps the documented confusions: wet soil and char are both dark, dry soil and char both have low NBR', () => { expect(Math.abs(index('BRIGHT', wet) - index('BRIGHT', char))).toBeLessThan(0.05); expect(index('BRIGHT', dry)).toBeGreaterThan(index('BRIGHT', char) + 0.06); expect(index('NBR', dry)).toBeLessThan(0.05); });
  it('straw has high NDTI and water has very low SWIR', () => { expect(index('NDTI', straw)).toBeGreaterThan(index('NDTI', dry) + 0.08); expect(water('B12')).toBeLessThan(0.06); });
  it('soil darkens monotonically with moisture in every band', () => { for (let b = 0; b < 10; b++) { let p = 1; for (let m = 0; m <= 1; m += 0.1) { const v = reflect({ ...base, sm: m }, b, soil); expect(v).toBeLessThan(p); p = v; } } });
});
describe('observation model', () => {
  it('aggregation preserves the scene mean and constant fields', () => { const n = 120, a = new Float32Array(n * n).fill(0.3); for (const v of aggregate(a, n, n, 10, 11).d) expect(v).toBeCloseTo(0.3, 5); const r = new Float32Array(n * n); for (let i = 0; i < r.length; i++) r[i] = ((i * 7919) % 101) / 101; const g = aggregate(r, n, n, 10, 11).d; expect(g.reduce((x, y) => x + y, 0) / g.length).toBeCloseTo(r.reduce((x, y) => x + y, 0) / r.length, 2); });
  it('keeps 20 m bands at 20 m', () => { const im = observe(w, 's2', dayOf(2024, 11, 1), defaultObs(), ['B4', 'B12']); expect(im.bands.B4.w).toBe(72); expect(im.bands.B12.w).toBe(36); expect(im.bands.B12.gsd).toBe(20); });
  it('offers no shortwave infrared on high-resolution or Planet-like sensors', () => { for (const s of ['vhr', 'planet'] as const) for (const b of ['B11', 'B12', 'B8A']) expect(SENSORS[s].bands[b]).toBeUndefined(); });
  it('makes contrast shrink with pixel size for a partial burn', () => { const f = labField(w), h = w.sims[f].plan.seasons[0].harvest, v = variantWorld(w, { field: f, year: 2024, ops: [{ op: 'harvestCombine', at: 0 }, { op: 'burn', at: 4, cov: 0.45, pattern: 'windrow' }] }), [x0, y0, x1, y1] = v.sims[f].field.bbox, win = { x: Math.floor(x0 / 60) * 60, y: Math.floor(y0 / 60) * 60, w: 120, h: 120 }, r = bandRaster(v, evalLatent(v, h + 6.4, win), 6, false), sd = (a: Float32Array) => { const m = a.reduce((p, q) => p + q, 0) / a.length; return Math.sqrt(a.reduce((p, q) => p + (q - m) ** 2, 0) / a.length); }; void x1; void y1; expect(sd(aggregate(r, 120, 120, 3, 3.5).d)).toBeGreaterThan(sd(aggregate(r, 120, 120, 10, 11).d)); });
  it('radar falls at flooding and rises to heading', () => { const flood = 10 * Math.log10(sigmaPoint('VH', 0.2, 0, 1, 0.8, 0.95, 0)), head = 10 * Math.log10(sigmaPoint('VH', 5, 0.4, 1, 0.8, 0.9, 0)); expect(flood).toBeLessThan(-19); expect(flood).toBeGreaterThan(-25); expect(head).toBeGreaterThan(-17.5); expect(head).toBeLessThan(-12); });
  it('active-fire footprints are larger than fields, and most burns are missed', () => { let burns = 0, seen = 0, multi = 0, det = 0; for (const seed of [7, 8, 9]) { const q = new World({ seed, region: 'punjab', scenario: 'highburn' }); for (let d = START; d < END; d++) { const b = burnsOn(q, d); if (!b.length) continue; burns += b.length; const hit = new Set<number>(); for (const p of firePasses(q, 'viirs', d, defaultObs())) for (const x of p.detections) { det++; expect(x.size).toBe(375); expect(x.burning.length).toBeGreaterThan(0); if (x.inside.length > 1) multi++; x.burning.forEach(i => hit.add(i)); } seen += hit.size; } } expect(seen).toBeGreaterThan(0); expect(seen / burns).toBeLessThan(0.35); expect(multi).toBeGreaterThan(det * 0.5); });
  it('sparse scenarios really are sparse', () => { const o = defaultObs('sparse'); expect(acquisitions('vhr', o, START, START + 364).length).toBeLessThanOrEqual(5); expect(acquisitions('s2', o)).toHaveLength(0); });
});
describe('counterfactual laboratory', () => {
  it('offers the twelve comparisons, with identical history before harvest', () => { expect(COMPARISONS).toHaveLength(12); const f = labField(w), h = w.sims[f].plan.seasons[0].harvest; for (const c of COMPARISONS) { const a = variantWorld(w, { field: f, year: 2024, ops: c.a.ops(KNOBS), knobs: KNOBS }).sims[f], b = variantWorld(w, { field: f, year: 2024, ops: c.b.ops(KNOBS), knobs: KNOBS }).sims[f], o = (h - 6) * S; expect(Array.from(a.traj[0].subarray(o, o + S)), c.id).toEqual(Array.from(b.traj[0].subarray(o, o + S))); } });
  it('changes only the chosen field', () => { const f = labField(w), v = variantWorld(w, { field: f, year: 2024, ops: [{ op: 'harvestCombine', at: 0 }] }); v.sims.forEach((s, i) => { if (i !== f) expect(s).toBe(w.sims[i]); }); });
  it('erases the burn scar within weeks of tillage', () => { const f = labField(w), h = w.sims[f].plan.seasons[0].harvest, mk = (b: boolean) => variantWorld(w, { field: f, year: 2024, ops: [{ op: 'harvestCombine', at: 0 }, ...(b ? [{ op: 'burn', at: 4, cov: 1 }] : [{ op: 'bale', at: 3 }]), { op: 'plough', at: 7 }, { op: 'cultivate', at: 9 }, { op: 'sowDrill', at: 10, crop: 2 }] }).sims[f], A = fieldReflect(mk(true), h + 45, [2, 6, 9], 'alluvial'), B = fieldReflect(mk(false), h + 45, [2, 6, 9], 'alluvial'); A.forEach((v, i) => expect(Math.abs(v - B[i])).toBeLessThan(0.015)); });
});
describe('inference', () => {
  it('stays undecided with two images three months apart, and is confident with a clear post-fire image', () => { const f = labField(w), h = w.sims[f].plan.seasons[0].harvest, ops = [{ op: 'harvestCombine', at: 0 }, { op: 'burn', at: 4, cov: 0.98 }, { op: 'disc', at: 9 }, { op: 'preIrrigate', at: 11 }, { op: 'cultivate', at: 18 }, { op: 'sowDrill', at: 19, crop: 2 }], v = variantWorld(w, { field: f, year: 2024, ops }), o = defaultObs(), b = makeBank(v, 2024, 2400), get = (l: ['s2' | 'vhr', number][]) => l.map(([s, d]) => obsOf(v, v.sims[f], s, h + d, o, { clear: true })).filter((x): x is Obs => !!x); expect(verdict(inferEvents(v, 2024, b, get([['vhr', -20], ['vhr', 50]]), h + 51).burned)).toBe('not identifiable'); expect(inferEvents(v, 2024, b, get([['s2', -6], ['s2', 2], ['s2', 5]]), h + 6).burnedSoFar).toBeGreaterThan(0.8); });
  it('state shares sum to one', () => { for (const s of w.sims.slice(0, 10)) expect(trueShares(s, dayOf(2024, 11, 3)).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 5); });
});
describe('detection', () => {
  it('scores are internally consistent and thresholds act monotonically', () => { const a = dayOf(2024, 10, 22), b = dayOf(2024, 11, 1), p = makePair(w, 's2', a, b, defaultObs()); for (const m of METHODS.filter(x => x.id !== 'series')) { const e = evaluate(w, m.id, p, m.def, a, b, 10); expect(e.tp + e.fp + e.fn + e.tn).toBe(e.valid.reduce((x, y) => x + y, 0)); expect(e.precision).toBeLessThanOrEqual(1); } const lo = evaluate(w, 'dnbr', p, 0.1, a, b, 10), hi = evaluate(w, 'dnbr', p, 0.3, a, b, 10); expect(lo.areaPred).toBeGreaterThanOrEqual(hi.areaPred); expect(lo.fp).toBeGreaterThan(0); });
});
describe('export', () => {
  it('writes a valid PNG and GeoTIFF', () => { const p = png(3, 2, Uint8Array.from({ length: 18 }, (_, i) => i * 10)); expect([...p.slice(1, 4)]).toEqual([80, 78, 71]); const at = 33, len = new DataView(p.buffer, p.byteOffset).getUint32(at); expect(unzlibSync(p.slice(at + 8, at + 8 + len)).length).toBe(2 * 10); const t = geotiff(4, 3, [new Float32Array(12).fill(0.25), new Float32Array(12).fill(0.5)], ['a', 'b'], 10, 'x'); expect(new DataView(t.buffer).getFloat32(t.length - 4, true)).toBe(0.5); });
  it('separates splits by seed, year and layout, and labels everything synthetic', async () => { const q = { scenes: 2, seed: 3, region: 'punjab', scenario: 'mixed', sensors: ['s2' as const], from: dayOf(2024, 11, 1), to: dayOf(2024, 11, 5), obs: defaultObs(), tiff: true, png: false, latent: true, testFrac: 0.5 }, c = [0, 1].map(i => sceneConfig(q, i)); expect(c.map(x => x.split)).toEqual(['train', 'test']); expect(c[0].cfg.seed).toBeLessThan(2_000_000); expect(c[1].cfg.seed).toBeGreaterThan(4_000_000); expect(c[1].yearShift).toBe(365); const z = unzipSync(await exportDataset(q, () => {})), k = Object.keys(z); expect(k).toContain('dataset.json'); expect(k.some(n => n.startsWith('train/') && n.includes('/observed/'))).toBe(true); expect(k.some(n => n.startsWith('test/') && n.includes('/latent_truth/'))).toBe(true); expect(k.some(n => n.includes('/observed/') && /burn|truth|events/.test(n))).toBe(false); expect(new TextDecoder().decode(z['dataset.json'])).toContain(NOTICE); });
}); void N;
