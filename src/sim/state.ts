import { OPS, CROP_BY_ID } from './config';
import type { Ev } from './plan';
import type { Weather } from './weather';

/** Components of the latent agricultural state z_t (one vector per homogeneous zone, end of day). */
export const Z = { SM: 0, SMR: 1, PD: 2, ROUGH: 3, FURR: 4, LAIG: 5, LAIS: 6, HGT: 7, EAR: 8, STUB: 9, STUBH: 10, LOOSE: 11, CHAR: 12, ASH: 13, WEATH: 14, INCORP: 15, CROP: 16, DAS: 17, DUR: 18, WIND: 19, BALES: 20, DEPTH: 21, ROOT: 22, VIG: 23, BURNAGE: 24, HARVAGE: 25, TILLAGE: 26, SOWAGE: 27, PUD: 28, CUTS: 29 } as const;
export const S = 30;
const sm01 = (x: number) => { x = x < 0 ? 0 : x > 1 ? 1 : x; return x * x * (3 - 2 * x); };

export function initial(): Float32Array { const z = new Float32Array(S); z[Z.SM] = 0.35; z[Z.SMR] = 0.6; z[Z.ROUGH] = 1.5; z[Z.FURR] = 1.5; z[Z.WEATH] = 0.5; z[Z.INCORP] = 1; z[Z.VIG] = 1; z[Z.LOOSE] = 0.4; z[Z.BURNAGE] = z[Z.HARVAGE] = z[Z.TILLAGE] = z[Z.SOWAGE] = 999; return z; }

/** Apply one operation. This is the a_t part of z_{t+1} = f(z_t, a_t, w_t). */
export function applyOp(z: Float32Array, e: Ev): number {
  const o = OPS[e.op]; let water = 0;
  if (o.harvest && z[Z.CROP] > 0) {
    const c = CROP_BY_ID[z[Z.CROP]], straw = c.straw * (0.45 + 0.55 * z[Z.VIG]) * (1 - (o.carry ?? 0));
    z[Z.STUB] = straw * (o.carry ? 0.8 : o.standFrac!); z[Z.LOOSE] = z[Z.LOOSE] * 0.5 + straw * (o.carry ? 0.2 : 1 - o.standFrac!);
    z[Z.STUBH] = o.stubble!; z[Z.WIND] = o.windrow ?? 0; z[Z.WEATH] = 0.05; z[Z.LAIG] = c.key === 'rice' ? 0.28 : 0.06; z[Z.LAIS] = 0; z[Z.HGT] = 0; z[Z.EAR] = 0; z[Z.CROP] = 0; z[Z.DAS] = 0; z[Z.HARVAGE] = 0; z[Z.ROOT] *= 0.9; z[Z.BALES] = 0;
  }
  if (o.burn && z[Z.CROP] === 0) {
    const fuel = z[Z.STUB] + z[Z.LOOSE];
    if (fuel > 0.35) {
      const k = o.burn * (1 - 0.35 * z[Z.SM]) * (0.75 + 0.25 * (1 - Math.exp(-fuel)));
      z[Z.CHAR] = Math.max(z[Z.CHAR], Math.min(0.92, 1.06 * k * (1 - Math.exp(-fuel / 1.3)))); z[Z.ASH] = 0.13 * k * Math.min(1, fuel / 4);
      z[Z.LOOSE] *= 1 - k; z[Z.STUB] *= 1 - 0.72 * k; z[Z.STUBH] *= 0.55; z[Z.LAIG] = 0; z[Z.BURNAGE] = 0; z[Z.WIND] *= 0.3;
    }
  }
  if (o.collect) { z[Z.LOOSE] *= 1 - o.collect; z[Z.STUB] *= o.stubble ? 0.25 : 0.55; if (o.stubble) z[Z.STUBH] = Math.min(z[Z.STUBH], o.stubble); z[Z.WIND] = 0; }
  if (o.bales !== undefined) z[Z.BALES] = o.bales;
  if (o.knock) { const m = z[Z.STUB] * o.knock; z[Z.STUB] -= m; z[Z.LOOSE] += m; z[Z.STUBH] *= 1 - 0.6 * o.knock; z[Z.LAIG] *= z[Z.CROP] ? 1 : 1 - o.knock; }
  if (o.spread) z[Z.WIND] = 0.05;
  if (o.bury) { const m = z[Z.LOOSE] * o.bury, m2 = z[Z.STUB] * o.bury; z[Z.LOOSE] -= m; z[Z.STUB] -= m2; z[Z.INCORP] += m + m2; if (o.group === 'tillage' && o.bury > 0.2) z[Z.WIND] = 0; }
  if (o.charKeep !== undefined) { z[Z.CHAR] *= o.charKeep; z[Z.ASH] *= o.charKeep; }
  if (o.rough !== undefined) z[Z.ROUGH] = o.rough; if (o.furrow !== undefined) z[Z.FURR] = o.furrow;
  if (o.depth) {
    z[Z.DEPTH] = o.depth;
    // Inversion or mixing brings moister soil to the surface.
    const mix = Math.min(1, o.depth / 16) * (e.op === 'plank' ? 0 : 0.7); z[Z.SM] = z[Z.SM] * (1 - mix) + Math.max(z[Z.SM], z[Z.SMR] * 0.8) * mix;
    if (o.group === 'tillage') { z[Z.TILLAGE] = 0; if (e.op !== 'puddle') z[Z.PUD] = o.depth > 8 ? z[Z.PUD] * 0.25 : z[Z.PUD]; }
  }
  if (e.op === 'puddle') z[Z.PUD] = 1;
  if (o.pond) water = o.pond;
  if (o.sow && e.crop) { z[Z.CROP] = e.crop; z[Z.DAS] = 0; z[Z.DUR] = e.cropDur!; z[Z.VIG] = 1; z[Z.SOWAGE] = 0; z[Z.LAIS] = 0; z[Z.EAR] = 0; z[Z.CUTS] = 0; z[Z.ROOT] = 3; if (e.op === 'transplant') { z[Z.LAIG] = 0.22; z[Z.HGT] = 0.2; } }
  return water;
}

/** Water balance, growth, residue weathering and char decay for one day: the w_t part of f. */
export function stepDay(z: Float32Array, w: Weather, d: number, irr: number): void {
  const rain = w.rain[d], et = w.et0[d], capS = 18, capR = 150;
  let pd = Math.min(140, z[Z.PD] + rain + irr);
  const lai = z[Z.LAIG] + z[Z.LAIS], cov = 1 - Math.exp(-0.55 * lai), resid = 1 - Math.exp(-0.5 * z[Z.LOOSE]);
  // Infiltration, limited by the puddled layer when present.
  let inf = Math.min(pd, z[Z.PUD] > 0.5 ? 9 : 48); const fs = Math.min(inf, (1 - z[Z.SM]) * capS); z[Z.SM] += fs / capS; pd -= fs; inf -= fs;
  const fr = Math.min(Math.max(0, inf), (1 - z[Z.SMR]) * capR); z[Z.SMR] += fr / capR; pd -= Math.min(pd, Math.max(fr, inf)); 
  if (pd > 0) pd = Math.max(0, pd - et * (1 - 0.4 * cov));
  else { z[Z.SM] = Math.max(0.03, z[Z.SM] - et * (1 - 0.75 * cov) * (1 - 0.5 * resid) * Math.pow(z[Z.SM], 0.7) * 1.35 / capS); }
  z[Z.SMR] = Math.max(0.08, z[Z.SMR] - et * (0.12 + 0.95 * cov * Math.min(1, z[Z.SMR] * 2.2)) / capR);
  if (z[Z.SMR] > 0.75 && pd <= 0) z[Z.SMR] -= 0.012;
  z[Z.PD] = pd;
  const c = z[Z.CROP] > 0 ? CROP_BY_ID[z[Z.CROP]] : null;
  if (c) {
    z[Z.DAS] += 1; const f = z[Z.DAS] / z[Z.DUR], stress = z[Z.SMR] < 0.32 ? (0.32 - z[Z.SMR]) * 0.05 : 0, wl = !c.flooded && pd > 5 ? 0.02 : 0;
    z[Z.VIG] = Math.max(0.35, z[Z.VIG] - stress - wl);
    const f0 = c.key === 'wheat' ? 0.36 : c.key === 'rice' ? 0.27 : 0.34, up = 1 / (1 + Math.exp(-(f - f0) / 0.068)) - 1 / (1 + Math.exp(f0 / 0.068));
    let pk = c.laiMax * z[Z.VIG]; const sen = sm01((f - 0.72) / 0.27);
    if (c.key === 'berseem') { const cyc = ((z[Z.DAS] - 50) % 32) / 32; pk *= z[Z.DAS] < 50 ? 1 : 0.18 + 0.82 * sm01(cyc * 1.3); }
    const base = c.key === 'rice' && z[Z.DAS] < 40 ? 0.2 : 0;
    z[Z.LAIG] = Math.max(base, pk * up) * (1 - 0.90 * sen * (c.key === 'sugarcane' || c.key === 'berseem' ? 0.3 : 1)); z[Z.LAIS] = pk * 0.62 * sen * (c.key === 'berseem' ? 0 : 1);
    z[Z.EAR] = sm01((f - 0.64) / 0.2); z[Z.HGT] = Math.max(z[Z.HGT] * (c.key === 'berseem' ? 0 : 1), c.height * (0.75 + 0.25 * z[Z.VIG]) * (c.key === 'berseem' ? pk / c.laiMax : sm01(f / 0.68) * 0.97 + 0.03));
    z[Z.ROOT] = Math.max(z[Z.ROOT], c.rootMax * sm01(f / 0.62));
  } else { z[Z.LAIG] *= 0.88; if (rain > 8 && z[Z.TILLAGE] > 14 && z[Z.PUD] < 0.5) z[Z.LAIG] = Math.min(0.3, z[Z.LAIG] + 0.03); }
  z[Z.WEATH] += (1 - z[Z.WEATH]) * (0.010 + (rain > 1 ? 0.02 : 0)); z[Z.LOOSE] *= 0.9975; z[Z.STUB] *= 0.998; z[Z.INCORP] *= 0.99;
  z[Z.CHAR] *= Math.exp(-(0.028 + 0.012 * Math.sqrt(rain) + 0.004 * w.wind[d])); z[Z.ASH] *= Math.exp(-(0.16 + 0.05 * w.wind[d] + 0.05 * Math.sqrt(rain)));
  z[Z.ROUGH] = 0.7 + (z[Z.ROUGH] - 0.7) * Math.exp(-0.004 * rain - 0.002); z[Z.FURR] = 0.3 + (z[Z.FURR] - 0.3) * Math.exp(-0.006 * rain - 0.004);
  for (const a of [Z.BURNAGE, Z.HARVAGE, Z.TILLAGE, Z.SOWAGE]) if (z[a] < 999) z[a] += 1;
}

/** Rule-based irrigation policy pi(z_t), evaluated on the largest zone of an irrigated field. */
export function irrigationRule(z: Float32Array, w: Weather, d: number, rainfed: boolean): number {
  const id = z[Z.CROP]; if (!id || rainfed) return 0; const c = CROP_BY_ID[id], das = z[Z.DAS], dur = z[Z.DUR];
  if (c.flooded) { if (das > dur - 15) return 0; if (z[Z.PUD] < 0.5) return z[Z.SMR] < 0.72 ? 50 : 0; if (das < 15) return z[Z.PD] < 12 ? 40 : 0; return z[Z.PD] <= 0 && z[Z.SM] < 0.9 ? 50 : 0; }
  if (das > dur - 24 || w.rain[d] > 8) return 0;
  if (id === 2 && das === 22 && z[Z.SMR] < 0.98) return 55;
  return das > 26 && z[Z.SMR] < 0.52 ? 60 : 0;
}
