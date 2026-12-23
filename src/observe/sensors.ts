import cfg from '../config/sensors.json';
import obs from '../config/observation.json';
import { RNG, hash, fbm } from '../core/rng';
import { START, END } from '../core/dates';
import { N, World } from '../sim/world';
import { BANDS, BI, type Band } from '../spectral/materials';
import { evalLatent, bandRaster, FULL, type Latent, type Win } from './latent';
import { sigma0 } from './sar';
import { firesAt, heatRaster, smokeAt, sunlight, fireOnReflectance, skinRaster, radiance, brightness, FIRE, SWIR_SATURATION } from './heat';

export interface SensorCfg { label: string; short: string; kind: 'optical' | 'sar' | 'thermal' | 'fire'; gsd: number; bands: Record<string, number>; psfFactor: number; noiseAdd: number; noiseMul: number; geoloc: number; interval: number; offset: number; hour: number; status: string; enl?: number; ref: string[] }
export const SENSORS = Object.fromEntries(Object.entries(cfg).filter(([k]) => k[0] !== '_')) as unknown as Record<SensorId, SensorCfg>;
export type SensorId = 'vhr' | 'planet' | 's2' | 's1' | 'tir' | 'air' | 'viirs' | 'modis';
export interface ObsScenario { label: string; text: string; cloud: number; interval: Record<SensorId, number> }
export const OBS_SCENARIOS = Object.fromEntries(Object.entries(obs).filter(([k]) => k[0] !== '_')) as unknown as Record<string, ObsScenario>;
export interface ObsOpts { cloudMul: number; noise: number; geoloc: number; interval: Record<SensorId, number>; dropout: number }
export const defaultObs = (k = 'all'): ObsOpts => ({ cloudMul: OBS_SCENARIOS[k].cloud, noise: 1, geoloc: 1, interval: { ...OBS_SCENARIOS[k].interval }, dropout: 0.03 });

export function acquisitions(id: SensorId, o: ObsOpts, a = START, b = END): number[] { const iv = o.interval[id]; if (!iv) return []; const off = SENSORS[id].offset, r: number[] = []; for (let d = a; d <= b; d++) if ((d - off) % iv === 0) r.push(d); return r; }

/** Scene-level cloud state: opacity threshold and displacement of shadows, deterministic per world, sensor and date. */
export function cloudParams(w: World, id: SensorId, day: number, o: ObsOpts) {
  const s = hash(w.cfg.seed, 77, day, SENSORS[id].hour > 12 ? 1 : 0), r = new RNG(s), c = Math.min(1, w.weather.cloud[day] * o.cloudMul), cc = Math.max(0, Math.min(1, c + r.normal(0, 0.16)));
  const missing = r.chance(o.dropout) || cc > 0.9; return { seed: s & 0xffff, cover: cc < 0.12 ? 0 : cc, thr: 0.76 - 0.55 * cc, sx: r.range(60, 190), sy: r.range(50, 160), missing, rng: r };
}
const cloudAt = (x: number, y: number, p: { seed: number; thr: number; cover: number }) => { if (!p.cover) return 0; const v = (fbm(x / 210, y / 210, p.seed, 4) - p.thr) / 0.1; return v <= 0 ? 0 : v >= 1 ? 1 : v * v * (3 - 2 * v); };

export interface Image { sensor: SensorId; day: number; win: Win; w: number; h: number; bands: Record<string, { gsd: number; w: number; h: number; d: Float32Array }>; cloud: Float32Array; shadow: Float32Array; mask: Uint8Array; missing: boolean; clear: number }
/** Separable Gaussian point-spread aggregation of a 1 m raster to a pixel grid. Mixed pixels arise here. */
export function aggregate(src: Float32Array, sw: number, sh: number, gsd: number, fwhm: number, dx = 0, dy = 0): { w: number; h: number; d: Float32Array } {
  const w = Math.ceil(sw / gsd), h = Math.ceil(sh / gsd), sig = Math.max(0.35, fwhm / 2.355), R = Math.ceil(sig * 2.6);
  const wt = (n: number, off: number, len: number) => { const a: { s: number; k: Float32Array }[] = []; for (let i = 0; i < n; i++) { const c = (i + 0.5) * gsd + off, lo = Math.max(0, Math.min(len - 1, Math.floor(c - R))), hi = Math.max(lo + 1, Math.min(len, Math.ceil(c + R))), k = new Float32Array(hi - lo); let s = 0; for (let j = lo; j < hi; j++) { const u = (j + 0.5 - c) / sig; s += k[j - lo] = Math.exp(-0.5 * u * u) + 1e-9; } for (let j = 0; j < k.length; j++) k[j] /= s; a.push({ s: lo, k }); } return a; };
  const X = wt(w, dx, sw), Y = wt(h, dy, sh), t = new Float32Array(w * sh), d = new Float32Array(w * h);
  for (let y = 0; y < sh; y++) for (let x = 0; x < w; x++) { const { s, k } = X[x]; let v = 0; const o = y * sw + s; for (let j = 0; j < k.length; j++) v += src[o + j] * k[j]; t[y * w + x] = v; }
  for (let y = 0; y < h; y++) { const { s, k } = Y[y]; for (let j = 0; j < k.length; j++) { const kk = k[j], o = (s + j) * w; for (let x = 0; x < w; x++) d[y * w + x] += t[o + x] * kk; } }
  return { w, h, d };
}
const PATH: Record<Band, [number, number]> = { B2: [0.62, 0.20], B3: [0.52, 0.165], B4: [0.44, 0.13], B5: [0.4, 0.115], B6: [0.36, 0.10], B7: [0.33, 0.09], B8: [0.30, 0.08], B8A: [0.29, 0.075], B11: [0.12, 0.022], B12: [0.07, 0.012] };
const CLOUD_R: Record<Band, number> = { B2: 0.62, B3: 0.61, B4: 0.6, B5: 0.6, B6: 0.6, B7: 0.6, B8: 0.59, B8A: 0.59, B11: 0.42, B12: 0.32 };
const SHADOW_T: Record<Band, number> = { B2: 0.55, B3: 0.47, B4: 0.42, B5: 0.4, B6: 0.38, B7: 0.36, B8: 0.35, B8A: 0.34, B11: 0.26, B12: 0.23 };
/** Aerosol effect on a surface reflectance: attenuation plus path radiance, strongest in the blue. */
export const hazeApply = (r: number, b: Band, h: number) => r * (1 - PATH[b][0] * h * 0.6) + PATH[b][1] * h;
/** Partial atmospheric correction with an imperfect aerosol estimate, as in surface-reflectance products. */
const hazeInvert = (r: number, b: Band, h: number) => (r - PATH[b][1] * h) / (1 - PATH[b][0] * h * 0.6);

const GAUSS = (() => { const r = new RNG(4242), a = new Float32Array(65536); for (let i = 0; i < a.length; i++) a[i] = r.normal(); return a; })();
/** Observation model x_t = h_s(z_t) + e_t for one acquisition. */
export function observe(w: World, id: SensorId, day: number, o: ObsOpts, only?: string[], win: Win = FULL, extra?: { shadowAll?: Win; clear?: boolean; /** Hour of day for a hypothetical image at another moment. */ hour?: number; /** Latent surface already evaluated for that moment. */ lt?: Latent }): Image {
  const s = SENSORS[id], p = cloudParams(w, id, day, o), t = day + (extra?.hour ?? s.hour) / 24, r = new RNG(hash(w.cfg.seed, 88, day, id.charCodeAt(0), id.charCodeAt(1))), lt = extra?.lt ?? evalLatent(w, t, win), fires = firesAt(w, t), heat = heatRaster(w, t, win, fires), smoke = fires.length && s.kind === 'optical' ? smokeAt(w, t) : null;
  if (extra?.clear) { p.cover = 0; p.missing = false; }
  const names = (only ?? Object.keys(s.bands)).filter(b => s.bands[b]), g = s.gsd, cw = Math.ceil(win.w / g), ch = Math.ceil(win.h / g);
  const cloud = new Float32Array(cw * ch), shadow = new Float32Array(cw * ch), mask = new Uint8Array(cw * ch); let clear = 0;
  const f0 = p.cover === 0 && !extra?.shadowAll;
  const st = g < 3 ? 8 : 1, sw = Math.ceil(cw / st) + 1, coarse = st > 1 && !f0 ? [0, 1].map(j => { const a = new Float32Array(sw * (Math.ceil(ch / st) + 1)); for (let i = 0; i < a.length; i++) { const X = win.x + (i % sw) * st * g, Y = win.y + ((i / sw) | 0) * st * g; a[i] = j ? cloudAt(X + p.sx, Y + p.sy, p) : cloudAt(X, Y, p); } return a; }) : null;
  const cl = (j: number, x: number, y: number, X: number, Y: number) => { if (!coarse) return j ? cloudAt(X + p.sx, Y + p.sy, p) : cloudAt(X, Y, p); const a = coarse[j], u = x / st, v = y / st, i = (v | 0) * sw + (u | 0), fu = u - (u | 0), fv = v - (v | 0); return (a[i] * (1 - fu) + a[i + 1] * fu) * (1 - fv) + (a[i + sw] * (1 - fu) + a[i + sw + 1] * fu) * fv; };
  const passive = s.kind === 'optical' || s.kind === 'thermal'; if (passive && f0) clear = cw * ch;
  else if (passive) for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
    const X = win.x + (x + 0.5) * g, Y = win.y + (y + 0.5) * g, k = y * cw + x, c = cl(0, x, y, X, Y); cloud[k] = c; let q = cl(1, x, y, X, Y) * 0.9;
    const a = extra?.shadowAll; if (a && X >= a.x && X < a.x + a.w && Y >= a.y && Y < a.y + a.h) q = 0.95; shadow[k] = q;
    // The delivered quality mask catches bright cloud well and shadow poorly (cf. Walker et al.).
    mask[k] = c > 0.35 ? 1 : q > 0.8 && !a && fbm(X / 60, Y / 60, p.seed + 9, 2) > 0.52 ? 2 : 0; if (!mask[k]) clear++;
  } else clear = cw * ch;
  const lit = extra?.hour === undefined ? 1 : sunlight(extra.hour), gx = r.normal(0, s.geoloc * o.geoloc), gy = r.normal(0, s.geoloc * o.geoloc), h = w.weather.haze[day], hEst = Math.max(0, h * r.range(0.65, 1.05)), bands: Image['bands'] = {};
  if (s.kind === 'sar') {
    for (const b of names) { const a = aggregate(sigma0(lt, b as 'VV' | 'VH', w.layout), win.w, win.h, g, g * s.psfFactor, gx, gy), L = s.enl!; for (let i = 0; i < a.d.length; i++) a.d[i] = 10 * Math.log10(Math.max(1e-5, a.d[i] * (o.noise > 0 ? 1 + (r.gamma(L) / L - 1) * Math.min(1, o.noise) : 1))); bands[b] = { gsd: g, ...a }; }
  } else if (s.kind === 'thermal') {
    // Mixing happens in radiance, so a flame that fills one part in a hundred of a pixel still warms it by many degrees.
    const T = skinRaster(w, lt, t, heat), L = new Float32Array(T.length), hot = radiance(10.8, FIRE.T); for (let i = 0; i < L.length; i++) L[i] = radiance(10.8, T[i] + 273.15); if (heat) for (let i = 0; i < L.length; i++) if (heat.em[i] > 0) L[i] += heat.em[i] * hot;
    const a = aggregate(L, win.w, win.h, g, g * s.psfFactor, gx, gy); for (let i = 0; i < a.d.length; i++) { const c = cloud[i] ?? 0; a.d[i] = Math.min(376, (brightness(10.8, a.d[i]) - 273.15 - 5 * (shadow[i] ?? 0)) * (1 - c) + 2 * c + r.normal(0, s.noiseAdd * o.noise)); } bands.T = { gsd: g, ...a };
  } else for (const b of names as Band[]) {
    const gb = s.bands[b], src = bandRaster(w, lt, BI[b]), a = (fireOnReflectance(src, b, win, heat, smoke, 1 / lit), aggregate(src, win.w, win.h, gb, gb * s.psfFactor, gx + r.normal(0, 0.1 * gb) * Math.min(1, o.geoloc), gy + r.normal(0, 0.1 * gb) * Math.min(1, o.geoloc))), gain = 1 + r.normal(0, s.noiseMul * 0.6 * o.noise), ra = gb / g; let gi = r.int(0, 65535); const nm = s.noiseMul * 0.5 * o.noise, na = s.noiseAdd * o.noise;
    for (let y = 0; y < a.h; y++) for (let x = 0; x < a.w; x++) {
      const i = y * a.w + x; let c = 0, q = 0, n = 0; if (!f0) for (let yy = 0; yy < ra; yy++) for (let xx = 0; xx < ra; xx++) { const X = x * ra + xx, Y = y * ra + yy; if (X < cw && Y < ch) { c += cloud[Y * cw + X]; q += shadow[Y * cw + X]; n++; } } if (n) { c /= n; q /= n; }
      let v = a.d[i] * (1 - q * (1 - SHADOW_T[b])); v = hazeApply(v, b, h); v = v * (1 - c) + CLOUD_R[b] * c; v = v * gain * (1 + nm * GAUSS[gi++ & 65535]) + na * GAUSS[(gi * 7 + 31) & 65535]; a.d[i] = Math.min(SWIR_SATURATION, Math.max(0.001, lit * hazeInvert(v, b, hEst)));
    }
    bands[b] = { gsd: gb, ...a };
  }
  return { sensor: id, day, win, w: cw, h: ch, bands, cloud, shadow, mask, missing: passive && p.missing, clear: clear / (cw * ch) };
}
/** Cheap availability check for a field centre, without rendering an image. */
export function isClearAt(w: World, id: SensorId, day: number, o: ObsOpts, x: number, y: number): { clear: boolean; missing: boolean; shadow: boolean } { if (SENSORS[id].kind !== 'optical' && SENSORS[id].kind !== 'thermal') return { clear: true, missing: false, shadow: false }; const p = cloudParams(w, id, day, o); return { missing: p.missing, clear: !p.missing && cloudAt(x, y, p) < 0.35, shadow: cloudAt(x + p.sx, y + p.sy, p) > 0.5 }; }
/** Sample a band at world coordinates by nearest native pixel: coarser bands are never interpolated into new detail. */
export function sample(im: Image, b: string, x: number, y: number): number { const q = im.bands[b]; if (!q) return NaN; const X = Math.max(0, Math.min(q.w - 1, Math.floor((x - im.win.x) / q.gsd))), Y = Math.max(0, Math.min(q.h - 1, Math.floor((y - im.win.y) / q.gsd))); return q.d[Y * q.w + X]; }
export { N, BANDS };
export type { Latent, Win };
