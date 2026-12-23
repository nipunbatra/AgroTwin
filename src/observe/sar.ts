import type { Latent } from './latent';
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
export function sigma0(l: Latent, pol: 'VV' | 'VH'): Float32Array {
  const n = l.mat.length, o = new Float32Array(n), st = MAT_KEYS.map(k => (ST[k] ? db(ST[k][pol === 'VV' ? 0 : 1]) : 0));
  for (let i = 0; i < n; i++) o[i] = l.mat[i] ? st[l.mat[i] - 1] : sigmaPoint(pol, l.laiG[i], l.laiS[i], l.sm[i], l.rough[i], l.water[i], l.loose[i] + l.stub[i]); return o;
}
export const sigmaSurf = (pol: 'VV' | 'VH', s: Surf, rough: number, residue: number) => sigmaPoint(pol, s.laiG, s.laiS, s.sm, rough, s.water, residue);
