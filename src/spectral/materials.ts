import cfg from '../config/materials.json';
export const BANDS = ['B2', 'B3', 'B4', 'B5', 'B6', 'B7', 'B8', 'B8A', 'B11', 'B12'] as const;
export type Band = (typeof BANDS)[number];
export const BI: Record<Band, number> = Object.fromEntries(BANDS.map((b, i) => [b, i])) as Record<Band, number>;
export const WAVELENGTH = cfg.wavelengths_nm;
export const BAND_NAME: Record<Band, string> = { B2: 'Blue', B3: 'Green', B4: 'Red', B5: 'Red edge 1', B6: 'Red edge 2', B7: 'Red edge 3', B8: 'NIR', B8A: 'Narrow NIR', B11: 'SWIR 1', B12: 'SWIR 2' };
type M = { label: string; r: number[]; sd: number; ref: string[] };
export const MATERIALS = cfg.materials as Record<string, M>;
export const MAT_KEYS = Object.keys(MATERIALS);
export const K_EXT = cfg.extinction_k.v;
/** Factor on green-canopy reflectance for cell vigour v and crop id: pale, open canopies against dark, dense ones. */
export const canopyFactor = (b: number, v: number, crop: number) => Math.exp(cfg.canopyVigour.v[b] * v + ((b < 4 ? cfg.cropCanopy.vis : cfg.cropCanopy.nir)[crop] ?? 0));
export const CURV = BANDS.map((_, i) => (i >= 8 ? cfg.soilMoistureCurvature.swir : cfg.soilMoistureCurvature.vnir));
/** Regional soil colour, expressed as band multipliers on the alluvial endmembers. */
export const SOILS: Record<string, { label: string; f: number[] }> = {
  alluvial: { label: 'Alluvial loam', f: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1] },
  sandy: { label: 'Sandy loam', f: [1.15, 1.18, 1.2, 1.2, 1.2, 1.2, 1.2, 1.2, 1.18, 1.15] },
  clay: { label: 'Clay loam', f: [0.88, 0.84, 0.8, 0.8, 0.8, 0.8, 0.8, 0.8, 0.82, 0.78] },
  black: { label: 'Black cotton soil (Vertisol)', f: [0.62, 0.54, 0.47, 0.47, 0.48, 0.49, 0.5, 0.5, 0.62, 0.62] }
};
const T = 2048, XM = 14; const ex = new Float32Array(T + 1); for (let i = 0; i <= T; i++) ex[i] = Math.exp(-i / T * XM);
/** Table lookup for exp(-x), x >= 0. */
export const expn = (x: number) => (x >= XM ? 0 : ex[(x * (T / XM) + 0.5) | 0]);

/** Physical surface description of one point: the interface between the farm model and every sensor. */
export interface Surf { laiG: number; laiS: number; ear: number; water: number; char: number; ash: number; res: number; weath: number; sm: number; shade: number; vig?: number; crop?: number }
/** Reflectance of a surface in band index b. Background is a linear mixture; the canopy attenuates it by Beer-Lambert extinction. */
export function reflect(s: Surf, b: number, soil: number[]): number {
  const m = MATERIALS, dry = m.soilDry.r[b] * soil[b], wet = m.soilWet.r[b] * soil[b];
  const rs = (wet + (dry - wet) * expn(CURV[b] * s.sm)) * s.shade;
  const st = (m.strawDry.r[b] + (m.strawWeathered.r[b] - m.strawDry.r[b]) * s.weath) * (1 - 0.35 * s.sm);
  const land = s.char * m.char.r[b] + s.ash * m.ash.r[b] + (1 - s.char - s.ash) * (s.res * st + (1 - s.res) * rs);
  const bg = s.water * (0.75 * m.water.r[b] + 0.25 * wet) + (1 - s.water) * land, L = s.laiG + s.laiS; if (L < 0.001) return bg;
  const t = expn(K_EXT[b] * L), g = s.laiG / L, sen = m.canopySenescent.r[b], can = g * m.canopyGreen.r[b] * canopyFactor(b, s.vig ?? 0, s.crop ?? 0) + (1 - g) * sen;
  return t * bg + (1 - t) * (can + (sen - can) * 0.22 * s.ear * g);
}
export type Idx = 'NDVI' | 'NBR' | 'NDMI' | 'NDWI' | 'BSI' | 'NDTI' | 'BRIGHT';
export const INDEX_INFO: Record<Idx, { label: string; formula: string; needs: Band[] }> = {
  NDVI: { label: 'NDVI', formula: '(NIR - Red) / (NIR + Red)', needs: ['B8', 'B4'] },
  NBR: { label: 'NBR', formula: '(NIR - SWIR2) / (NIR + SWIR2)', needs: ['B8A', 'B12'] },
  NDMI: { label: 'NDMI (moisture)', formula: '(NIR - SWIR1) / (NIR + SWIR1)', needs: ['B8A', 'B11'] },
  NDWI: { label: 'NDWI (open water)', formula: '(Green - NIR) / (Green + NIR)', needs: ['B3', 'B8'] },
  BSI: { label: 'BSI (bare soil)', formula: '((SWIR1 + Red) - (NIR + Blue)) / sum', needs: ['B11', 'B4', 'B8A', 'B2'] },
  NDTI: { label: 'NDTI (residue)', formula: '(SWIR1 - SWIR2) / (SWIR1 + SWIR2)', needs: ['B11', 'B12'] },
  BRIGHT: { label: 'Visible brightness', formula: '(Blue + Green + Red) / 3', needs: ['B2', 'B3', 'B4'] }
};
const nd = (a: number, b: number) => (a - b) / Math.max(1e-6, a + b);
export function index(k: Idx, r: (b: Band) => number): number {
  switch (k) {
    case 'NDVI': return nd(r('B8'), r('B4')); case 'NBR': return nd(r('B8A'), r('B12')); case 'NDMI': return nd(r('B8A'), r('B11'));
    case 'NDWI': return nd(r('B3'), r('B8')); case 'NDTI': return nd(r('B11'), r('B12')); case 'BRIGHT': return (r('B2') + r('B3') + r('B4')) / 3;
    case 'BSI': { const a = r('B11') + r('B4'), b = r('B8A') + r('B2'); return (a - b) / (a + b); }
  }
}
