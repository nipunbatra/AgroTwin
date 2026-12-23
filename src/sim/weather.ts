import { RNG, hash } from '../core/rng';
import { NDAYS, toDate, dayOf, doy } from '../core/dates';
export interface Region { label: string; detail: string; lat: number; lon: number; soil: string; rainfed: number; tmax: number[]; tmin: number[]; rain: number[]; onset: number[]; onsetSd: number; withdrawal: number[]; withdrawalSd: number; transplantOpen: Record<string, number[]>; windows: { crop: string; kind: string; from: number[]; to: number[]; note?: string }[]; mix: Record<string, number>; ref: string[] }
export interface Weather { rain: Float32Array; tmax: Float32Array; tmin: Float32Array; et0: Float32Array; cloud: Float32Array; haze: Float32Array; wind: Float32Array; windDir: Float32Array; onset: Record<number, number>; withdrawal: Record<number, number> }

/** Daily synthetic weather. Rain occurrence is a two-state Markov chain; amounts are gamma, rescaled only in expectation to the monthly normals. */
export function makeWeather(region: Region, seed: number, opt: { rainScale?: number; onsetShift?: number } = {}): Weather {
  const r = new RNG(hash(seed, 202)), n = NDAYS + 2, rs = opt.rainScale ?? 1;
  const w: Weather = { rain: new Float32Array(n), tmax: new Float32Array(n), tmin: new Float32Array(n), et0: new Float32Array(n), cloud: new Float32Array(n), haze: new Float32Array(n), wind: new Float32Array(n), windDir: new Float32Array(n), onset: {}, withdrawal: {} };
  for (const y of [2023, 2024, 2025, 2026]) {
    w.onset[y] = dayOf(y, region.onset[0], region.onset[1]) + Math.round(r.normal(0, region.onsetSd * 0.6)) + (opt.onsetShift ?? 0);
    w.withdrawal[y] = dayOf(y, region.withdrawal[0], region.withdrawal[1]) + Math.round(r.normal(0, region.withdrawalSd * 0.6));
  }
  let wet = 0, aT = 0, ac = 0;
  const lerpM = (a: number[], d: Date) => { const m = d.getUTCMonth(), f = (d.getUTCDate() - 15) / 30, k = f < 0 ? (m + 11) % 12 : (m + 1) % 12; return a[m] + (a[k] - a[m]) * Math.abs(f); };
  for (let i = 0; i < n; i++) {
    const d = toDate(i), m = d.getUTCMonth(), y = d.getUTCFullYear(), inMon = i >= w.onset[y] && i <= w.withdrawal[y];
    const summer = m >= 5 && m <= 8;
    // Wet-day probability consistent with the monthly normal at a typical depth per wet day.
    const depth = summer ? 15 : 7;
    let p = Math.min(0.6, region.rain[m] / 30.4 / depth);
    let boost = 1; if (summer) { if (inMon) boost = m === 5 ? 1.8 : 1.15; else boost = m === 5 ? 0.6 : 0.15; }
    p = Math.min(0.75, p * boost); const pw = Math.min(0.85, p + 0.28 * (1 - p)), pd = p * (1 - pw) / Math.max(0.05, 1 - p);
    wet = r.chance(wet ? pw : pd) ? 1 : 0;
    const amt = wet ? depth * r.gamma(0.75) / 0.75 : 0;
    w.rain[i] = amt * rs;
    aT = 0.75 * aT + r.normal(0, 1.3); ac = 0.55 * ac + r.normal(0, 0.18);
    w.tmax[i] = lerpM(region.tmax, d) + aT - (wet ? 3 : 0); w.tmin[i] = lerpM(region.tmin, d) + aT * 0.6;
    const base = [0.38, 0.32, 0.28, 0.2, 0.18, 0.34, 0.66, 0.66, 0.42, 0.1, 0.14, 0.32][m] * (summer ? 0.6 + 0.4 * rs : 1);
    w.cloud[i] = Math.max(0, Math.min(1, base + ac + (wet ? 0.35 : -0.08)));
    // Post-monsoon stagnation haze peaks in early November; winter fog in late December and January.
    const q = doy(i), g = (c: number, s: number) => Math.exp(-(((q - c + 548) % 365.25 - 182.5) ** 2) / (2 * s * s));
    w.haze[i] = Math.max(0.02, Math.min(0.75, 0.06 + 0.34 * g(310, 14) + 0.3 * g(5, 18) + 0.1 * g(150, 25) + r.normal(0, 0.05) - (wet ? 0.1 : 0)));
    const sr = 0.6 + 0.4 * Math.sin((q - 80) / 365.25 * 6.283), t = (w.tmax[i] + w.tmin[i]) / 2;
    w.et0[i] = Math.max(0.8, 0.0135 * (t + 17.8) * (8 + 14 * sr) * 0.42 * (1 - 0.35 * w.cloud[i]));
    w.wind[i] = Math.max(0.4, r.normal(m >= 3 && m <= 6 ? 3 : 1.7, 0.7)); w.windDir[i] = r.normal(inMon ? 2.3 : -0.7, 0.4);
  }
  return w;
}
export function weatherAt(w: Weather, day: number) { const i = Math.max(0, Math.min(w.rain.length - 1, Math.floor(day))); return { rain: w.rain[i], tmax: w.tmax[i], tmin: w.tmin[i], cloud: w.cloud[i], haze: w.haze[i], wind: w.wind[i], windDir: w.windDir[i], et0: w.et0[i] }; }
