import type { World } from '../sim/world';
import { N, Z, LC, dayOffsets } from '../sim/world';
import { evalLatent, allocLatent, FULL, type Latent } from '../observe/latent';
import { cloudParams } from '../observe/sensors';
import { expn, canopyFactor, MATERIALS, MAT_KEYS, SOILS, CURV } from '../spectral/materials';

/**
 * State textures for the 3D view. They are computed from the same latent surface as every satellite image.
 * a: surface colour under the canopy (sqrt-encoded reflectance / 0.6), water fraction
 * b: canopy colour, nadir canopy cover
 * c: crop height / 3 m, furrow amplitude / 8 cm, moisture, residue cover
 * d (nearest): crop id * 20, row direction, stubble height / 0.5 m, char cover
 * e: ear fraction, standing stubble / 4 t/ha, weathering, ash
 */
export interface TexData { a: Uint8Array; b: Uint8Array; c: Uint8Array; d: Uint8Array; e: Uint8Array }
/** Extra brightness of green canopy per R, G, B in the 3D view only: sunlit leaves seen from the side also transmit light. */
const TRANS = [0.95, 0.60, -0.15];
let scratch: Latent | null = null;
export function buildTextures(w: World, t: number, shadeField = -1): TexData {
  const lt = scratch = evalLatent(w, t, FULL, scratch ?? allocLatent(FULL)), n = N * N, mk = () => new Uint8Array(n * 4), a = mk(), b = mk(), c = mk(), d = mk(), e = mk(), sf = SOILS[w.soil].f, m = MATERIALS, L = w.layout, bi = [2, 1, 0];
  const dry = bi.map(q => m.soilDry.r[q] * sf[q]), wet = bi.map(q => m.soilWet.r[q] * sf[q]), sd = bi.map(q => m.strawDry.r[q]), sw = bi.map(q => m.strawWeathered.r[q]), ch = bi.map(q => m.char.r[q]), as = bi.map(q => m.ash.r[q]), wa = bi.map((q, i) => 0.6 * m.water.r[q] + 0.4 * wet[i]), cg = bi.map(q => m.canopyGreen.r[q]), cs = bi.map(q => m.canopySenescent.r[q]), cu = CURV[2];
  const st = MAT_KEYS.map(k => bi.map(q => m[k].r[q])), enc = (v: number) => (v <= 0 ? 0 : v >= 0.6 ? 255 : (Math.sqrt(v / 0.6) * 255) | 0), lut = new Uint8Array(1024); for (let i = 0; i < 1024; i++) lut[i] = enc(i / 1024 * 0.6); const E = (v: number) => lut[v >= 0.6 ? 1023 : v < 0 ? 0 : (v * 1706.6) | 0];
  for (let i = 0; i < n; i++) {
    const j = i * 4, fid = L.fieldId[i], mt = lt.mat[i], sh = fid >= 0 && fid === shadeField ? 0.42 : 1;
    if (mt && L.lc[i] !== LC.FIELD) { const s = st[(L.crown[i] ? MAT_KEYS.indexOf('dirt') : mt - 1)], v = (L.lc[i] === LC.BUND ? 0.6 : 1) * Math.min(1.5, lt.shade[i]); for (let q = 0; q < 3; q++) a[j + q] = E(s[q] * v); a[j + 3] = L.lc[i] === LC.CANAL || L.lc[i] === LC.POND ? 255 : 0; continue; }
    const sm = lt.sm[i], es = expn(cu * sm), c0 = lt.char[i], a0 = lt.ash[i], f = lt.res[i], wt = lt.water[i], ws = lt.weath[i], sk = 1 - 0.35 * sm, T = lt.laiG[i] + lt.laiS[i], g = T > 1e-3 ? lt.laiG[i] / T : 0, er = lt.ear[i];
    for (let q = 0; q < 3; q++) {
      const rs = (wet[q] + (dry[q] - wet[q]) * es) * lt.shade[i], so = (sd[q] + (sw[q] - sd[q]) * ws) * sk; let v = c0 * ch[q] + a0 * as[q] + (1 - c0 - a0) * (f * so + (1 - f) * rs); v = wt * wa[q] + (1 - wt) * v; a[j + q] = E(v * sh);
      const can = g * cg[q] * canopyFactor(bi[q], lt.vig[i], lt.crop[i]) + (1 - g) * cs[q]; b[j + q] = E((can + (cs[q] - can) * 0.3 * er * g) * (1.18 + g * (TRANS[q] + 0.27)) * sh);
    }
    a[j + 3] = wt * 255; b[j + 3] = 255 * (1 - expn(0.62 * T)); c[j] = Math.min(255, lt.hgt[i] * 85); c[j + 1] = Math.min(255, lt.furr[i] * 32); c[j + 2] = sm * 255; c[j + 3] = f * 255; e[j] = er * 255; e[j + 1] = Math.min(255, lt.stub[i] * 64); e[j + 2] = ws * 255; e[j + 3] = Math.min(255, a0 * 600);
    if (fid >= 0) { d[j + 1] = L.fields[fid].rowDir * 255; d[j + 2] = Math.min(255, lt.stubH[i] * 510); d[j + 3] = c0 * 255; } else { b[j + 3] = Math.min(200, b[j + 3]); }
  }
  const ids = new Map<number, number>(); for (const s of w.sims) { const o = dayOffsets(s, t).a; ids.set(s.field.id, s.traj[0][o + Z.CROP]); for (let k = 0; k < s.field.cells.length; k++) d[s.field.cells[k] * 4] = (lt.hgt[s.field.cells[k]] > 0 ? s.traj[s.cellZone[k]][o + Z.CROP] : 0) * 20; }
  return { a, b, c, d, e };
}
export { cloudParams };
