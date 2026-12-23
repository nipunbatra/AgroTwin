import type { Latent } from './latent';
import { N, type Layout } from '../landscape/layout';
import { MAT_KEYS, expn } from '../spectral/materials';
import type { Surf } from '../spectral/materials';
const db = (x: number) => Math.pow(10, x / 10);
/** Illustrative parameters, tuned so that rice VH falls near -21 dB at flooding and near -15 dB at heading (order of values in rice2025). */
export const SARP = { VV: { s0: -16.5, sm: 7.5, ro: 6.5, w: db(-20.5), A: 0.105, B: 0.13, bounce: 0.055, straw: 0.0015 }, VH: { s0: -25, sm: 6, ro: 8, w: db(-23.5), A: 0.036, B: 0.10, bounce: 0.004, straw: 0.0009 } };
/** Water-cloud backscatter (linear power) for one surface point. */
export function sigmaPoint(pol: 'VV' | 'VH', laiG: number, laiS: number, sm: number, rough: number, water: number, residue: number): number {
  const p = SARP[pol], V = laiG + 0.35 * laiS, tau = expn(2 * p.B * V / 0.78), soil = db(p.s0 + p.sm * sm + p.ro * Math.log10(Math.max(0.3, rough)));
  return p.A * (V / (V + 1.1)) * (1 - tau) + tau * (water * p.w + (1 - water) * soil) + p.bounce * V * expn(0.8 * V) * water + p.straw * residue;
}
const ST: Record<string, [number, number]> = { asphalt: [-18, -27], dirt: [-14, -23], concrete: [-3, -12], brick: [-3, -12], treeCanopy: [-8, -14], water: [-21, -28] };
/**
 * Effects of height and of straight walls, which depend on where the radar stands. A morning Sentinel-1 pass over north India
 * looks west from the east at about 38 degrees: tall objects lean towards the radar, cast a shadow behind them, and a wall
 * that faces the radar returns a strong double bounce. mul scales the surface below, add is extra power (VV).
 */
const geo = new WeakMap<Layout, { mul: Float32Array; add: Float32Array }>();
export function sarGeometry(L: Layout) {
  const hit = geo.get(L); if (hit) return hit; const mul = new Float32Array(N * N).fill(1), add = new Float32Array(N * N), lean = 1 / Math.tan(0.663), dark = Math.tan(0.663);
  const spot = (cx: number, cy: number, rx: number, ry: number, f: (i: number) => void) => { for (let y = Math.max(0, Math.floor(cy - ry)); y < Math.min(N, cy + ry); y++) for (let x = Math.max(0, Math.floor(cx - rx)); x < Math.min(N, cx + rx); x++) if (((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2 < 1) f(y * N + x); };
  for (const t of L.trees) { spot(t.x - t.h * dark * 0.6, t.y, t.h * dark * 0.55 + 0.6, t.r * 0.9, i => { mul[i] = Math.min(mul[i], 0.25); }); spot(t.x + t.h * lean * 0.55, t.y, t.r, t.r, i => { add[i] = Math.max(add[i], 0.10); }); }
  for (const b of L.buildings) { const face = 0.35 + 0.65 * Math.cos(2 * L.theta) ** 2, w = b.w / 2, d = b.d / 2; spot(b.x - w - b.h * dark * 0.5, b.y, b.h * dark * 0.5 + 0.5, d, i => { mul[i] = Math.min(mul[i], 0.2); }); spot(b.x + w + 0.8, b.y, 2.2, d, i => { add[i] = Math.max(add[i], (0.7 + 1.9 * (b.tone * 5.7 % 1)) * face); }); }
  const o = { mul, add }; geo.set(L, o); return o;
}
export function sigma0(l: Latent, pol: 'VV' | 'VH', L?: Layout): Float32Array {
  const n = l.mat.length, o = new Float32Array(n), st = MAT_KEYS.map(k => (ST[k] ? db(ST[k][pol === 'VV' ? 0 : 1]) : 0));
  for (let i = 0; i < n; i++) o[i] = l.mat[i] ? st[l.mat[i] - 1] : sigmaPoint(pol, l.laiG[i], l.laiS[i], l.sm[i], l.rough[i], l.water[i], l.loose[i] + l.stub[i]);
  if (L) { const g = sarGeometry(L), win = l.win, x = pol === 'VV' ? 1 : 0.13; for (let i = 0; i < n; i++) { const X = i % win.w + win.x, Y = ((i / win.w) | 0) + win.y; if (X < 0 || Y < 0 || X >= N || Y >= N) continue; const k = Y * N + X; o[i] = o[i] * g.mul[k] + g.add[k] * x; } }
  return o;
}
export const sigmaSurf = (pol: 'VV' | 'VH', s: Surf, rough: number, residue: number) => sigmaPoint(pol, s.laiG, s.laiS, s.sm, rough, s.water, residue);
