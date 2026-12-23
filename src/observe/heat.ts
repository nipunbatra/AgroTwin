import { hash01, noise2, fbm } from '../core/rng';
import { N, S, Z, World, rankMap, type FieldSim } from '../sim/world';
import type { Ev } from '../sim/plan';
import { weatherAt } from '../sim/weather';
import { MAT_KEYS, expn, type Band } from '../spectral/materials';
import { staticLayers, type Latent, type Win } from './latent';

/**
 * One description of a burning field, read by the 3D view and by every sensor: where it flames, where it smoulders,
 * how much heat it radiates, how much smoke it releases, and how warm the ground is. It describes fires that the
 * simulated calendar contains; it is not a spread model and predicts nothing about a real fire.
 */
export const FIRE = {
  /** Hours of flaming at a point, and e-folding hours of smouldering. */ flameH: 0.035, smoulderH: 0.5,
  /** kg of dry matter burned per MJ radiated (Wooster et al., 2005). */ kgPerMJ: 0.368,
  /** Flame temperature used for emission, K. */ T: 950,
  /** PM2.5 in g per kg of rice straw burned in the field (Kim Oanh et al., 2011: 8.3 +- 2.7). */ pm: 8.3,
  /** Mass extinction of humid fresh smoke at 550 nm, m2 per g. */ ext: 7
};
export interface Fire { sim: FieldSim; e: Ev; /** Progress 0..1, and hours since the last flame. */ p: number; after: number; /** Dry matter burned by the end, kg. */ fuel: number; /** Dry matter burned per second now, kg. */ rate: number; /** Fire radiative power now, MW. */ frp: number; /** Emissive share of a flaming square metre. */ eps: number }
const residue = (z: Float32Array, o: number) => z[o + Z.LOOSE] + z[o + Z.STUB];
/** Residue burned by event e, in kg: the difference between the states before and after that day. */
export function fuelOf(s: FieldSim, e: Ev): number { const k = e.day - s.from; if (k < 1 || (k + 1) * S > s.traj[0].length) return 0; let m = 0; s.zones.forEach((z, j) => { const t = s.traj[j]; if (t[k * S + Z.BURNAGE] < 1.5) m += z.count * Math.max(0, residue(t, (k - 1) * S) - residue(t, k * S)) * 0.1; }); return m; }
/** Fires of the current day that have started. */
export function firesAt(w: World, t: number): Fire[] {
  const d = Math.floor(t), h = (t - d) * 24, out: Fire[] = [];
  for (const sim of w.sims) for (const e of sim.events) {
    if (e.day > d) break; if (e.day !== d || e.op !== 'burn' || h <= e.h0) continue;
    const p = Math.min(1, (h - e.h0) / e.dur), after = Math.max(0, h - e.h0 - e.dur), fuel = fuelOf(sim, e), rate = fuel / (e.dur * 3600) * (after > 0 ? 0.1 * Math.exp(-after / FIRE.smoulderH) : 1), frp = rate / FIRE.kgPerMJ, cells = Math.max(1, FIRE.flameH / e.dur * (e.hi - e.lo) * sim.field.cells.length);
    out.push({ sim, e, p, after, fuel, rate, frp, eps: Math.min(0.4, fuel / (e.dur * 3600) / FIRE.kgPerMJ * 1000 / cells / (5.67e-11 * FIRE.T ** 4)) });
  }
  return out;
}
/** Hours since the flame passed cell i of the field; negative before it arrives, NaN where it never does. */
export const ageOf = (f: Fire, q: number, t: number) => (q >= f.e.lo && q < f.e.hi ? (t - Math.floor(t)) * 24 - f.e.h0 - f.e.dur * (q - f.e.lo) / (f.e.hi - f.e.lo) : NaN);
export interface Heat { /** Flaming, 0..1. */ fl: Float32Array; /** Flaming times emissive share. */ em: Float32Array; /** Smouldering, 0..1. */ sm: Float32Array; /** Warming of the ground left by the fire, K. */ dT: Float32Array }
export function heatRaster(w: World, t: number, win: Win, fires = firesAt(w, t)): Heat | null {
  if (!fires.length) return null; const n = win.w * win.h, o: Heat = { fl: new Float32Array(n), em: new Float32Array(n), sm: new Float32Array(n), dT: new Float32Array(n) };
  for (const f of fires) { const c = f.sim.field.cells, q = rankMap(f.sim.field, w.layout, f.e.pattern, f.e.salt); for (let i = 0; i < c.length; i++) { const a = ageOf(f, q[i], t); if (!(a >= 0)) continue; const x = c[i] % N - win.x, y = ((c[i] / N) | 0) - win.y; if (x < 0 || y < 0 || x >= win.w || y >= win.h) continue; const k = y * win.w + x, r = hash01(c[i] % N, (c[i] / N) | 0, 51); o.fl[k] = a < FIRE.flameH ? 1 : Math.exp(-(a - FIRE.flameH) / 0.012); if (o.fl[k] < 0.01) o.fl[k] = 0; o.em[k] = o.fl[k] * f.eps * (0.55 + 0.9 * r); o.sm[k] = Math.exp(-a / (FIRE.smoulderH * (0.35 + 1.3 * r * r))); o.dT[k] = 150 * Math.exp(-a / 0.14) + 26 * Math.exp(-a / 1.3); } }
  return o;
}
const C2 = 14388, planck = (um: number, T: number) => 1 / (Math.exp(C2 / (um * T)) - 1);
/** Radiance at one wavelength in units of its Planck constant factor, and its inverse, brightness temperature in K. */
export const radiance = planck, brightness = (um: number, L: number) => C2 / (um * Math.log(1 + 1 / L));
/** Apparent reflectance added by a full square metre of flame at FIRE.T: emitted radiance over reflected sunlight. The visible values stand for luminous soot. */
const GLOW: Partial<Record<Band, number>> = (() => { const f = (um: number, sun: number) => Math.PI * 1.191e8 / um ** 5 * planck(um, FIRE.T) / (sun * 0.7); return { B2: 0.05, B3: 0.35, B4: 1.1, B5: 1.1, B6: 1.1, B7: 1.1, B8: 1.1, B8A: 1.1, B11: f(1.614, 245), B12: f(2.202, 85) }; })();
export const SWIR_SATURATION = 1.5;

/** Smoke seen from above and at the ground, on a coarse grid that covers the scene. */
export interface Smoke { g: number; n: number; /** Optical depth at 550 nm. */ tau: Float32Array; /** PM2.5 near the ground, micrograms per cubic metre above background. */ pm: Float32Array; max: number }
const G = 6, NG = N / G; const cache = new WeakMap<World, { t: number; s: Smoke | null }>();
/** Position of the flame front at an earlier moment, as a sampler of cells. */
const orders = new WeakMap<Float32Array, Uint32Array>();
export function orderOf(q: Float32Array): Uint32Array { let o = orders.get(q); if (!o) { o = new Uint32Array(q.length); for (let i = 0; i < q.length; i++) o[Math.min(q.length - 1, Math.round(q[i] * q.length))] = i; orders.set(q, o); } return o; }
/**
 * Puffs released along the front, carried by the wind and widened with distance. The direction wanders slowly, so the
 * plume bends; slow noise carried with the wind gives it folds. Spread and rise are textbook-like forms, not fitted.
 */
export function smokeAt(w: World, t: number): Smoke | null {
  const hit = cache.get(w); if (hit && hit.t === t) return hit.s; const fires = firesAt(w, t).filter(f => f.after < 2.5); let out: Smoke | null = null;
  if (fires.length) {
    const x = weatherAt(w.weather, t), u = Math.max(0.9, x.wind), tau = new Float32Array(NG * NG), pm = new Float32Array(NG * NG), sec = (t - Math.floor(t)) * 86400, A = 1100 / u, da = Math.max(3, A / 150);
    for (const f of fires) {
      const c = f.sim.field.cells, o = orderOf(rankMap(f.sim.field, w.layout, f.e.pattern, f.e.salt)), n = c.length, salt = f.e.salt & 0xffff;
      for (let a = da / 2; a < A; a += da) {
        const h = (sec - a) / 3600 - f.e.h0; if (h <= 0) break; const p = Math.min(1, h / f.e.dur), aft = Math.max(0, h - f.e.dur), q = f.fuel / (f.e.dur * 3600) * (aft > 0 ? 0.3 * Math.exp(-aft / FIRE.smoulderH) : 1) * FIRE.pm * da; if (q < 0.02) continue;
        const dir = x.windDir + (noise2((sec - a) / 170, 3.3, salt) - 0.5) * 0.75, thr = f.e.lo + p * (f.e.hi - f.e.lo), wd = aft > 0 ? thr - f.e.lo : 0.03, m = a < 40 ? 48 : a < 120 ? 20 : 8, L = u * a, sy = 4 + 0.13 * Math.pow(L, 0.95), sz = 3 + 0.09 * Math.pow(L, 0.93), H = Math.min(42, 2 + 0.22 * L), kt = q / m * FIRE.ext / (6.283 * sy * sy), kp = q / m * 2e6 / (15.75 * sy * sy * sz) * Math.exp(-0.5 * (H / sz) ** 2);
        for (let k = 0; k < m; k++) {
          const ci = c[o[Math.max(0, Math.min(n - 1, Math.floor((thr - wd * ((k + hash01(k, Math.round((sec - a) / da), salt)) / m)) * n)))]], px = ci % N + Math.cos(dir) * L, py = ((ci / N) | 0) + Math.sin(dir) * L, R = 2.6 * sy, x0 = Math.max(0, Math.floor((px - R) / G)), x1 = Math.min(NG - 1, Math.floor((px + R) / G)), y0 = Math.max(0, Math.floor((py - R) / G)), y1 = Math.min(NG - 1, Math.floor((py + R) / G));
          for (let y = y0; y <= y1; y++) for (let xx = x0; xx <= x1; xx++) { const dx = (xx + 0.5) * G - px, dy = (y + 0.5) * G - py, e = expn((dx * dx + dy * dy) / (2 * sy * sy)); tau[y * NG + xx] += kt * e; pm[y * NG + xx] += kp * e; }
        }
      }
    }
    const ox = Math.cos(x.windDir) * u * sec, oy = Math.sin(x.windDir) * u * sec; let mx = 0; for (let i = 0; i < tau.length; i++) { const X = (i % NG) * G - ox, Y = ((i / NG) | 0) * G - oy; tau[i] *= 0.25 + 1.5 * fbm(X / 46, Y / 46, 77, 3); mx = Math.max(mx, tau[i]); }
    out = { g: G, n: NG, tau, pm, max: mx };
  }
  cache.set(w, { t, s: out }); return out;
}
/** Bilinear reading of a smoke grid at scene coordinates. */
export function readSmoke(d: Float32Array, x: number, y: number): number { const u = Math.max(0, Math.min(NG - 1.001, x / G - 0.5)), v = Math.max(0, Math.min(NG - 1.001, y / G - 0.5)), i = u | 0, j = v | 0, a = u - i, b = v - j, k = j * NG + i; return (d[k] * (1 - a) + d[k + 1] * a) * (1 - b) + (d[k + NG] * (1 - a) + d[k + NG + 1] * a) * b; }
/** Optical depth relative to 550 nm, and reflectance of a thick layer. Fine smoke is nearly transparent in the shortwave infrared. */
const REL: Record<Band, number> = { B2: 1.22, B3: 0.97, B4: 0.71, B5: 0.64, B6: 0.59, B7: 0.53, B8: 0.47, B8A: 0.44, B11: 0.145, B12: 0.083 };
const RINF: Record<Band, number> = { B2: 0.37, B3: 0.37, B4: 0.36, B5: 0.36, B6: 0.36, B7: 0.36, B8: 0.36, B8A: 0.36, B11: 0.3, B12: 0.28 };
/** Add flame emission, the shadow of the plume and the plume itself to a 1 m reflectance raster, in that order. */
export function fireOnReflectance(r: Float32Array, b: Band, win: Win, heat: Heat | null, smoke: Smoke | null, boost = 1): void {
  if (heat) { const g = GLOW[b]! * boost; for (let i = 0; i < r.length; i++) if (heat.em[i] > 0) r[i] += g * heat.em[i]; }
  if (!smoke || smoke.max < 0.004) return; const k = REL[b], inf = RINF[b];
  for (let y = 0; y < win.h; y++) for (let x = 0; x < win.w; x++) { const X = x + win.x, Y = y + win.y, tu = readSmoke(smoke.tau, X, Y) * k, ts = readSmoke(smoke.tau, X + 24, Y + 19) * k; if (tu + ts < 0.002) continue; const i = y * win.w + x; r[i] = r[i] * (1 - 0.45 * (1 - expn(0.6 * ts))) * expn(0.6 * tu) + inf * (1 - expn(0.55 * tu)); }
}

/** Sunlight for an image at hour h, relative to daytime: products correct for sun height until the sun is low, then the scene goes dark. */
export const sunlight = (h: number) => { const s = h > 6.2 && h < 18.2 ? Math.pow(Math.sin(Math.PI * (h - 6.2) / 12), 0.9) : 0; return Math.max(0.015, Math.min(1, s / 0.3)); };
/** Air temperature and relative solar heating at a time of day. */
export function airAt(w: World, t: number) { const x = weatherAt(w.weather, t), h = (t - Math.floor(t)) * 24, season = 0.86 + 0.14 * Math.sin((t % 365.25 - 80 + 365) / 365.25 * 6.283), s = h > 6.2 && h < 18.2 ? Math.pow(Math.sin(Math.PI * (h - 6.2) / 12), 0.9) : 0; return { T: x.tmin + (x.tmax - x.tmin) * (0.5 + 0.5 * Math.cos((h - 14.5) / 24 * 6.283)), mean: (x.tmin + x.tmax) / 2, sun: s * season * (1 - 0.7 * x.cloud) * (1 - 0.35 * x.haze) }; }
const HOT: Record<string, [number, number]> = { asphalt: [17, 1], dirt: [15, 4], concrete: [13, 3], brick: [12, 3], treeCanopy: [0.5, 2], strawWeathered: [14, 6], water: [0, 0] };
/** Skin temperature in degrees Celsius of a mixture: heating by day falls with moisture and canopy, cooling by night rises with dryness. */
export function skin(a: ReturnType<typeof airAt>, q: { laiG: number; laiS: number; water: number; char: number; ash: number; res: number; sm: number }): number {
  const dry = 1 - 0.78 * q.sm, soil = 17 * dry, day = q.char * 22 + q.ash * 12 + (1 - q.char - q.ash) * (q.res * 15 * (1 - 0.4 * q.sm) + (1 - q.res) * soil), night = (1 - a.sun) ** 2 * (q.res * 6 + (1 - q.res) * (2 + 2.5 * dry)), T = q.laiG + q.laiS, g = 1 - expn(0.62 * T), f = T > 1e-3 ? q.laiS / T : 0;
  const land = a.T + a.sun * ((1 - g) * day + g * (-1 + 7 * f)) - (1 - g) * night - g * (1 - a.sun) ** 2 * 3; return q.water * (1 - g) * (a.mean + 1 + 2.5 * a.sun) + (1 - q.water * (1 - g)) * land;
}
export function skinRaster(w: World, lt: Latent, t: number, heat: Heat | null): Float32Array {
  const a = airAt(w, t), n = lt.mat.length, o = new Float32Array(n), st = MAT_KEYS.map(k => HOT[k] ?? [12, 3]), wi = MAT_KEYS.indexOf('water') + 1, sh = staticLayers(w).shadow, win = lt.win, q = { laiG: 0, laiS: 0, water: 0, char: 0, ash: 0, res: 0, sm: 0 };
  for (let i = 0; i < n; i++) { const m = lt.mat[i]; let v: number; if (m) v = m === wi ? a.mean + 1 + 2.5 * a.sun : a.T + a.sun * st[m - 1][0] - (1 - a.sun) ** 2 * st[m - 1][1]; else { q.laiG = lt.laiG[i]; q.laiS = lt.laiS[i]; q.water = lt.water[i]; q.char = lt.char[i]; q.ash = lt.ash[i]; q.res = lt.res[i]; q.sm = lt.sm[i]; v = skin(a, q); } v += (1 - lt.shade[i]) * 7 * a.sun; const X = i % win.w + win.x, Y = ((i / win.w) | 0) + win.y; if (X >= 0 && Y >= 0 && X < N && Y < N && sh[Y * N + X]) v -= 6 * a.sun; if (heat) v += heat.dT[i]; o[i] = v; }
  return o;
}
