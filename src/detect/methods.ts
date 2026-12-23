import type { World } from '../sim/world';
import { N, LC, Z, dayOffsets } from '../sim/world';
import { observe, sample, SENSORS, type Image, type ObsOpts, type SensorId } from '../observe/sensors';
import { index, type Band, type Idx } from '../spectral/materials';
import { toDate } from '../core/dates';
import weights from '../config/weights.json';

export type MethodId = 'rgb' | 'diff' | 'ndvi' | 'nbr' | 'dnbr' | 'multi' | 'series' | 'fusion' | 'calendar';
export interface Method { id: MethodId; label: string; unit: string; min: number; max: number; step: number; def: number; needs: 's2' | 'any'; how: string; fails: string }
export const METHODS: Method[] = [
  { id: 'rgb', label: 'Single-image RGB', unit: 'visible brightness below', min: 0.03, max: 0.25, step: 0.005, def: 0.105, needs: 'any', how: 'Flags pixels whose mean visible reflectance is below the threshold in one image.', fails: 'Wet soil, shadow, dense canopy and water are also dark.' },
  { id: 'diff', label: 'Before-and-after differencing', unit: 'brightness drop above', min: 0.005, max: 0.15, step: 0.005, def: 0.06, needs: 'any', how: 'Flags pixels that darkened between the two dates.', fails: 'Irrigation, tillage and a cloud shadow in the second image also darken a field.' },
  { id: 'ndvi', label: 'NDVI change', unit: 'NDVI drop above', min: 0.02, max: 0.6, step: 0.01, def: 0.2, needs: 'any', how: 'Flags loss of greenness between the two dates.', fails: 'Harvest removes the canopy without any fire, so it is flagged too.' },
  { id: 'nbr', label: 'NBR threshold', unit: 'NBR below', min: -0.35, max: 0.3, step: 0.01, def: -0.03, needs: 's2', how: 'Flags a low normalised burn ratio in the second image.', fails: 'Dry exposed soil also has NBR near zero.' },
  { id: 'dnbr', label: 'dNBR threshold', unit: 'dNBR above', min: 0.02, max: 0.7, step: 0.01, def: 0.2, needs: 's2', how: 'Flags a drop in NBR from the first to the second image.', fails: 'Harvest and tillage also lower NBR; the drop depends on what was there before.' },
  { id: 'multi', label: 'Multispectral classifier', unit: 'probability above', min: 0.05, max: 0.98, step: 0.01, def: 0.5, needs: 's2', how: 'Logistic regression on six bands of the second image, trained on other landscapes and years.', fails: 'Learns the dominant dark-field appearance and struggles with mixed pixels.' },
  { id: 'series', label: 'Time series', unit: 'largest step drop in NBR above', min: 0.02, max: 0.7, step: 0.01, def: 0.18, needs: 's2', how: 'Uses every clear Sentinel-2 date between the two images; flags the largest single NBR drop from a harvested, senescent state.', fails: 'Needs a clear view within days of the event.' },
  { id: 'fusion', label: 'Optical and radar fusion', unit: 'probability above', min: 0.05, max: 0.98, step: 0.01, def: 0.5, needs: 's2', how: 'Classifier on both optical dates plus VV and VH change. Tillage roughens soil; fire does not.', fails: 'Speckle and moisture blur the radar contribution on small fields.' },
  { id: 'calendar', label: 'Calendar-aware classifier', unit: 'probability above', min: 0.05, max: 0.98, step: 0.01, def: 0.5, needs: 's2', how: 'The fusion classifier with a prior for the residue window and evidence of a straw-covered earlier state.', fails: 'Will miss burning that departs from the expected calendar.' }
];
export const FEATS = { multi: ['B2', 'B3', 'B4', 'B8', 'B11', 'B12', 'NDVI', 'NBR', 'NDTI'], fusion: ['B2', 'B3', 'B4', 'B8', 'B11', 'B12', 'NDVI', 'NBR', 'NDTI', 'dB4', 'dB8', 'dB11', 'dB12', 'dNDVI', 'dNBR', 'dVV', 'dVH'] };
const get = (im: Image, x: number, y: number) => (b: Band) => sample(im, b === 'B8A' && !im.bands.B8A ? 'B8' : b, x, y);
export interface Pair { before: Image; after: Image; s1b?: Image; s1a?: Image; series?: Image[] }
export function features(p: Pair, x: number, y: number, set: 'multi' | 'fusion'): number[] {
  const a = get(p.after, x, y), b = get(p.before, x, y), o: number[] = [];
  for (const f of FEATS[set]) { if (f === 'dVV' || f === 'dVH') { const k = f.slice(1); o.push(p.s1a && p.s1b ? boxDb(p.s1a, k, x, y) - boxDb(p.s1b, k, x, y) : 0); } else if (f[0] === 'd') { const k = f.slice(1); o.push(k[0] === 'B' ? a(k as Band) - b(k as Band) : index(k as Idx, a) - index(k as Idx, b)); } else o.push(f[0] === 'B' && f !== 'BSI' ? a(f as Band) : index(f as Idx, a)); }
  return o;
}
/** 3 x 3 multilook to suppress speckle before use. */
function boxDb(im: Image, b: string, x: number, y: number) { let s = 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) s += sample(im, b, x + i * 10, y + j * 10); return s / 9; }
export interface LR { mu: number[]; sd: number[]; w: number[]; b: number }
export const prob = (m: LR, f: number[]) => { let s = m.b; for (let i = 0; i < f.length; i++) s += m.w[i] * (f[i] - m.mu[i]) / m.sd[i]; return 1 / (1 + Math.exp(-s)); };
/** Logistic regression by gradient descent with L2 penalty. */
export function trainLR(X: number[][], y: number[], it = 500, l2 = 1e-3): LR {
  const n = X.length, k = X[0].length, mu = Array(k).fill(0), sd = Array(k).fill(0); for (const r of X) r.forEach((v, i) => { mu[i] += v / n; }); for (const r of X) r.forEach((v, i) => { sd[i] += (v - mu[i]) ** 2 / n; }); for (let i = 0; i < k; i++) sd[i] = Math.sqrt(sd[i]) + 1e-6;
  const m: LR = { mu, sd, w: Array(k).fill(0), b: 0 }, np = y.reduce((a, b) => a + b, 0), wp = 1, wn = 1, Zs = X.map(r => r.map((v, i) => (v - mu[i]) / sd[i])), vel = Array(k + 1).fill(0);
  for (let t = 0; t < it; t++) { const g = Array(k + 1).fill(0); for (let i = 0; i < n; i++) { let s = m.b; for (let j = 0; j < k; j++) s += m.w[j] * Zs[i][j]; const e = (1 / (1 + Math.exp(-s)) - y[i]) * (y[i] ? wp : wn) / n; for (let j = 0; j < k; j++) g[j] += e * Zs[i][j]; g[k] += e; } for (let j = 0; j <= k; j++) { vel[j] = 0.9 * vel[j] - 0.8 * (g[j] + (j < k ? l2 * m.w[j] : 0)); if (j < k) m.w[j] += vel[j]; else m.b += vel[j]; } }
  return m;
}
const MODELS = weights as unknown as { multi: LR; fusion: LR; meta: Record<string, unknown> };
export const MODEL_META = MODELS.meta;

/** 1 m truth: cells burned after day a and before the acquisition on day b. */
export function burnTruth(w: World, a: number, b: number): Uint8Array { const o = new Uint8Array(N * N); for (const s of w.sims) { const off = dayOffsets(s, b + 0.45).a, hit = s.zones.map((_, j) => s.traj[j][off + Z.BURNAGE] <= b - a); for (let i = 0; i < s.field.cells.length; i++) if (hit[s.cellZone[i]]) o[s.field.cells[i]] = 1; } return o; }
export interface Eval { g: number; w: number; h: number; truth: Float32Array; crop: Float32Array; score: Float32Array; pred: Uint8Array; valid: Uint8Array; tp: number; fp: number; fn: number; tn: number; precision: number; recall: number; f1: number; areaTrue: number; areaPred: number; fpBy: Record<string, number>; byFrac: Row[]; bySize: Row[] }
export interface Row { label: string; n: number; recall: number }
export function gridFrac(src: Uint8Array | ((i: number) => number), g: number): { w: number; h: number; d: Float32Array } { const w = Math.floor(N / g), h = Math.floor(N / g), d = new Float32Array(w * h); for (let y = 0; y < h * g; y++) for (let x = 0; x < w * g; x++) { const i = y * N + x; d[((y / g) | 0) * w + ((x / g) | 0)] += (typeof src === 'function' ? src(i) : src[i]) / (g * g); } return { w, h, d }; }
/** Continuous score, higher = more burn-like. The threshold is applied by `evaluate`. */
export function scoreMap(m: MethodId, p: Pair, g: number): { w: number; h: number; d: Float32Array } {
  const w = Math.floor(N / g), h = Math.floor(N / g), d = new Float32Array(w * h), mon = toDate(p.after.day).getUTCMonth(), pri = mon === 9 || mon === 10 ? 0.2 : mon === 3 || mon === 4 ? -0.4 : -2.5;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const X = (x + 0.5) * g, Y = (y + 0.5) * g, a = get(p.after, X, Y), b = get(p.before, X, Y); let s = 0;
    switch (m) {
      case 'rgb': s = -index('BRIGHT', a); break; case 'diff': s = index('BRIGHT', b) - index('BRIGHT', a); break; case 'ndvi': s = index('NDVI', b) - index('NDVI', a); break;
      case 'nbr': s = -index('NBR', a); break; case 'dnbr': s = index('NBR', b) - index('NBR', a); break;
      case 'series': { const q = [p.before, ...(p.series ?? []), p.after].filter(i => i.mask[Math.min(i.h - 1, (Y / 10) | 0) * i.w + Math.min(i.w - 1, (X / 10) | 0)] === 0); s = -1; for (let k = 1; k < q.length; k++) { const u = get(q[k - 1], X, Y), v = get(q[k], X, Y), dn = index('NBR', u) - index('NBR', v), dry = index('NDVI', u) < 0.55 ? 1 : 0.55, dark = index('BRIGHT', v) < index('BRIGHT', u) ? 1 : 0.4; s = Math.max(s, dn * dry * dark); } break; }
      case 'multi': s = prob(MODELS.multi, features(p, X, Y, 'multi')); break;
      case 'fusion': s = prob(MODELS.fusion, features(p, X, Y, 'fusion')); break;
      case 'calendar': { const q = prob(MODELS.fusion, features(p, X, Y, 'fusion')), straw = index('NDTI', b) > 0.12 ? 0.2 : -1.2; const l = Math.log(q / (1 - q + 1e-9) + 1e-9) + pri + straw; s = 1 / (1 + Math.exp(-l)); break; }
    }
    d[y * w + x] = s;
  }
  return { w, h, d };
}
export const signed = (m: MethodId, th: number) => (m === 'rgb' || m === 'nbr' ? -th : th);
export function evaluate(wd: World, m: MethodId, p: Pair, th: number, a: number, b: number, g: number, sc = scoreMap(m, p, g)): Eval {
  const lc = wd.layout.lc, cr = wd.layout.crown, T = gridFrac(burnTruth(wd, a, b), g), C = gridFrac(i => (lc[i] === LC.FIELD && !cr[i] ? 1 : 0), g), n = T.d.length, pred = new Uint8Array(n), valid = new Uint8Array(n), t = signed(m, th), k = p.after.w / T.w;
  let tp = 0, fp = 0, fn = 0, tn = 0, at = 0, ap = 0; const fpBy: Record<string, number> = {}, off = new Map<number, number>(), fT = new Float32Array(wd.sims.length), fH = new Float32Array(wd.sims.length);
  for (let i = 0; i < n; i++) {
    const x = i % T.w, y = (i / T.w) | 0; if (C.d[i] < 0.7) continue; const mk = p.after.mask[Math.min(p.after.h - 1, ((y + 0.5) * k) | 0) * p.after.w + Math.min(p.after.w - 1, ((x + 0.5) * k) | 0)] || (m !== 'rgb' && m !== 'nbr' && m !== 'multi' ? p.before.mask[Math.min(p.before.h - 1, ((y + 0.5) * k) | 0) * p.before.w + Math.min(p.before.w - 1, ((x + 0.5) * k) | 0)] : 0);
    at += T.d[i] * g * g; if (mk) continue; valid[i] = 1; const q = sc.d[i] > t ? 1 : 0, tr = T.d[i] >= 0.5 ? 1 : 0; pred[i] = q; if (q) ap += g * g;
    const c = Math.min(N - 1, ((y + 0.5) * g) | 0) * N + Math.min(N - 1, ((x + 0.5) * g) | 0), f = wd.layout.fieldId[c]; if (f >= 0 && T.d[i] > 0.3) { fT[f]++; if (q) fH[f]++; }
    if (q && tr) tp++; else if (q) { fp++; let l = 'Field edge or mixed pixel'; const im = p.after, si = Math.min(im.h - 1, ((y + 0.5) * k) | 0) * im.w + Math.min(im.w - 1, ((x + 0.5) * k) | 0); if (im.shadow[si] > 0.3) l = 'Cloud shadow'; else if (T.d[i] > 0.05) l = 'Partly burned pixel'; else if (f >= 0) { const s = wd.sims[f]; let o = off.get(f); if (o === undefined) off.set(f, o = dayOffsets(s, b + 0.45).a); const zz = s.traj[s.cellZone[wd.cellIdx[c]]]; l = zz[o + Z.SM] > 0.6 && !zz[o + Z.CROP] ? 'Wet soil' : zz[o + Z.TILLAGE] < b - a + 1 ? 'Tilled soil' : zz[o + Z.HARVAGE] < b - a + 1 ? 'Harvested stubble' : zz[o + Z.CROP] ? (zz[o + Z.CROP] === 2 ? 'Young wheat' : 'Standing crop') : 'Straw or old stubble'; } fpBy[l] = (fpBy[l] ?? 0) + 1; }
    else if (tr) fn++; else tn++;
  }
  const byFrac: Row[] = [[0.01, 0.3, 'under 30%'], [0.3, 0.8, '30-80%'], [0.8, 1.01, 'over 80%']].map(([lo, hi, l]) => agg(l as string, s => s.f >= (lo as number) && s.f < (hi as number))), bySize: Row[] = [[0, 0.5, 'under 0.5 ha'], [0.5, 1, '0.5-1 ha'], [1, 9, 'over 1 ha']].map(([lo, hi, l]) => agg(l as string, s => s.a >= (lo as number) && s.a < (hi as number)));
  function agg(label: string, q: (s: { f: number; a: number }) => boolean): Row { let c = 0, h = 0, t = 0; wd.sims.forEach((s, i) => { if (!fT[i]) return; const o = dayOffsets(s, b + 0.45).a; let f = 0; s.zones.forEach((zz, j) => { if (s.traj[j][o + Z.BURNAGE] <= b - a) f += zz.frac; }); if (q({ f, a: s.field.area / 1e4 })) { c++; h += fH[i]; t += fT[i]; } }); return { label, n: c, recall: t ? h / t : NaN }; }
  const precision = tp / Math.max(1, tp + fp), recall = tp / Math.max(1, tp + fn); return { g, w: T.w, h: T.h, truth: T.d, crop: C.d, score: sc.d, pred, valid, tp, fp, fn, tn, precision, recall, f1: 2 * precision * recall / Math.max(1e-9, precision + recall), areaTrue: at, areaPred: ap, fpBy, byFrac, bySize };
}
/** Assemble the images a method needs. */
export function makePair(w: World, id: SensorId, a: number, b: number, o: ObsOpts, series = false): Pair {
  const near = (d: number) => { for (let k = 0; k < 7; k++) { if ((d - k - SENSORS.s1.offset) % 6 === 0) return d - k; } return d; }, p: Pair = { before: observe(w, id, a, o), after: observe(w, id, b, o) };
  if (id === 's2') { p.s1b = observe(w, 's1', near(a), o); p.s1a = observe(w, 's1', near(b), o); if (series) { p.series = []; for (let d = a + 1; d < b; d++) if ((d - SENSORS.s2.offset) % 5 === 0) { const im = observe(w, 's2', d, o, ['B2', 'B3', 'B4', 'B8', 'B8A', 'B12']); if (!im.missing) p.series.push(im); } } }
  return p;
}
