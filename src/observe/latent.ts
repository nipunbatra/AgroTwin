import { hash01, fbm } from '../core/rng';
import { doy } from '../core/dates';
import { N, LC, Z, S, World, dayOffsets, rankMap, type FieldSim } from '../sim/world';
import { expn, SOILS, MATERIALS, MAT_KEYS, CURV, K_EXT, canopyFactor, reflect, type Surf } from '../spectral/materials';

/** Window of the 1 m grid, in cells. */
export interface Win { x: number; y: number; w: number; h: number }
export const FULL: Win = { x: 0, y: 0, w: N, h: N };
/** Latent surface at 1 m: material fractions and canopy, shared by the 3D view, all sensors and the ground truth. */
export interface Latent { win: Win; laiG: Float32Array; laiS: Float32Array; ear: Float32Array; water: Float32Array; char: Float32Array; ash: Float32Array; res: Float32Array; weath: Float32Array; sm: Float32Array; shade: Float32Array; mat: Uint8Array; vig: Float32Array; crop: Uint8Array; hgt: Float32Array; stubH: Float32Array; stub: Float32Array; loose: Float32Array; rough: Float32Array; furr: Float32Array; zone: Int32Array }
const FK = ['laiG', 'laiS', 'ear', 'water', 'char', 'ash', 'res', 'weath', 'sm', 'shade', 'hgt', 'stubH', 'stub', 'loose', 'rough', 'furr', 'vig'] as const;
export function allocLatent(win: Win): Latent { const n = win.w * win.h, o: any = { win, mat: new Uint8Array(n), crop: new Uint8Array(n), zone: new Int32Array(n) }; for (const k of FK) o[k] = new Float32Array(n); return o; }
const M = (k: string) => MAT_KEYS.indexOf(k) + 1;

/** Point surface from a zone state vector plus persistent cell-level heterogeneity (v vigour, m moisture, f fine noise, wr windrow membership). */
export function surfOf(z: Float32Array, o: number, v: number, m: number, f: number, wr: number, s: Surf): void {
  const vg = 1 + 0.24 * v, wd = z[o + Z.WIND], loose = z[o + Z.LOOSE] * (wr ? 1 + 1.7 * wd : 1 - 0.68 * wd) * (1 + 0.25 * f), pd = z[o + Z.PD];
  s.laiG = z[o + Z.LAIG] * vg; s.laiS = z[o + Z.LAIS] * vg; s.ear = z[o + Z.EAR];
  s.water = pd > 0.5 ? 1 - expn(pd * (1 + 0.45 * m) / 9) : 0;
  const ch = z[o + Z.CHAR]; s.char = ch > 0.004 ? Math.max(0, Math.min(0.95, ch * (1 + 0.42 * f + 0.22 * v))) : 0; s.ash = Math.max(0, Math.min(1 - s.char, z[o + Z.ASH] * (1 + 0.9 * f)));
  s.res = 1 - expn(Math.max(0, 0.5 * loose) + 0.20 * z[o + Z.STUB]); s.weath = z[o + Z.WEATH];
  s.sm = Math.max(0, Math.min(1, z[o + Z.SM] * (1 + 0.28 * m) + 0.02 * m)); s.shade = 1 - 0.045 * z[o + Z.ROUGH] * (1 + 0.8 * f) + 0.02;
  const nb = z[o + Z.BALES]; if (nb > 0 && f > 1 - nb * 3.2 / 5000) { s.res = 1; s.char = 0; s.weath = 0.1; }
}
const TREE = M('treeCanopy');
const statics = new WeakMap<object, { wr: Uint8Array; shadow: Uint8Array; mat: Uint8Array; weed: Float32Array }>();
/** Time-invariant raster layers: windrow lines, land-cover materials, tree and building shadows near 10:45 local time. */
export function staticLayers(w: World) {
  const L = w.layout; let s = statics.get(L); if (s) return s;
  const wr = new Uint8Array(N * N), shadow = new Uint8Array(N * N), mat = new Uint8Array(N * N);
  for (const f of L.fields) { const ac = f.rowDir ? f.ucoord : f.vcoord; let c0 = 1e9; for (let i = 0; i < ac.length; i++) c0 = Math.min(c0, ac[i]); for (let i = 0; i < ac.length; i++) { const k = (ac[i] - c0) / 4.3; wr[f.cells[i]] = Math.abs(k - Math.floor(k) - 0.5) < 0.19 ? 1 : 0; } }
  const ms: Record<number, number> = { [LC.TRACK]: M('dirt'), [LC.ROAD]: M('asphalt'), [LC.CANAL]: M('water'), [LC.POND]: M('water'), [LC.VILLAGE]: M('dirt'), [LC.ROOF]: M('concrete'), [LC.HUT]: M('brick') };
  for (let i = 0; i < N * N; i++) { mat[i] = ms[L.lc[i]] ?? 0; if (L.crown[i]) mat[i] = M('treeCanopy'); }
  for (const b of L.buildings) if ((b.kind === 'house' || b.kind === 'shed') && b.tone * 7.3 % 1 > 0.72) { for (let y = Math.max(0, (b.y - 8) | 0); y < Math.min(N, b.y + 8); y++) for (let x = Math.max(0, (b.x - 8) | 0); x < Math.min(N, b.x + 8); x++) if (L.lc[y * N + x] === LC.ROOF) mat[y * N + x] = M('brick'); }
  for (const b of L.buildings) if (b.kind === 'stack') for (let y = Math.max(0, (b.y - 4) | 0); y < Math.min(N, b.y + 4); y++) for (let x = Math.max(0, (b.x - 4) | 0); x < Math.min(N, b.x + 4); x++) if (L.lc[y * N + x] === LC.HUT) mat[y * N + x] = M('strawWeathered');
  // Weeds and volunteer plants: patches inside fields and a fringe along bunds.
  const weed = new Float32Array(N * N), ws = L.seed * 31 + 5 & 0xffff; for (const f of L.fields) { const lv = 0.35 + 1.3 * hash01(f.id, 3, ws); for (let i = 0; i < f.cells.length; i++) { const c = f.cells[i], p = (fbm(c % N / 15, ((c / N) | 0) / 15, ws, 3) - 0.46) * 3; weed[c] = Math.min(1, Math.max(0, p) * lv + 0.8 * Math.max(0, 1 - f.edge[i] / 2.6)); } }
  const cast = (x: number, y: number, r: number, h: number) => { for (let k = 0; k < h * 0.95; k += 0.8) { const cx = x - 0.8 * k, cy = y - 0.62 * k; for (let yy = Math.floor(cy - r * 0.8); yy <= cy + r * 0.8; yy++) for (let xx = Math.floor(cx - r * 0.8); xx <= cx + r * 0.8; xx++) if (xx >= 0 && yy >= 0 && xx < N && yy < N && Math.hypot(xx + 0.5 - cx, yy + 0.5 - cy) < r * 0.75) shadow[yy * N + xx] = 1; } };
  for (const t of L.trees) cast(t.x, t.y, t.r, t.h); for (const b of L.buildings) cast(b.x, b.y, Math.min(b.w, b.d) / 2, b.h);
  for (let i = 0; i < N * N; i++) if (L.crown[i] || L.lc[i] === LC.ROOF) shadow[i] = 0;
  statics.set(L, s = { wr, shadow, mat, weed }); return s;
}
/** Seasonal greenness of bund and canal-bank grass. */
export function grassLai(w: World, day: number): number { const q = doy(day); const g = (c: number, s: number) => Math.exp(-(((q - c + 548) % 365.25 - 182.5) ** 2) / (2 * s * s)); return 0.25 + 1.5 * g(245, 45) + 0.7 * g(55, 35); }

/** Evaluate the latent surface over a window at time t (fractional day). */
export function evalLatent(w: World, t: number, win: Win = FULL, into?: Latent): Latent {
  const L = w.layout, st = staticLayers(w), out = into ?? allocLatent(win); out.win = win; const { hetV, hetM, hetF, hetS } = w;
  const s: Surf = { laiG: 0, laiS: 0, ear: 0, water: 0, char: 0, ash: 0, res: 0, weath: 0, sm: 0, shade: 1 }, gl = grassLai(w, t), rainy = w.weather.rain[Math.floor(t)] ?? 0;
  let lastF = -2, lastC: any = null; const ctx = new Map<number, { s: FieldSim; o: ReturnType<typeof dayOffsets>; q: Float32Array | null }>();
  for (let y = 0; y < win.h; y++) for (let x = 0; x < win.w; x++) {
    const gx = x + win.x, gy = y + win.y, k = y * win.w + x; if (gx < 0 || gy < 0 || gx >= N || gy >= N) { out.mat[k] = M('dirt'); continue; }
    const i = gy * N + gx, fid = L.fieldId[i]; out.mat[k] = st.mat[i]; out.zone[k] = -1;
    if (fid >= 0) {
      let c = fid === lastF ? lastC : ctx.get(fid); lastF = fid; if (c) lastC = c; if (!c) { const sim = w.sims[fid], o = dayOffsets(sim, t); c = { s: sim, o, q: o.a !== o.b && o.op ? rankMap(sim.field, L, o.op.pattern, o.op.salt) : null }; ctx.set(fid, c); lastC = c; }
      const ci = w.cellIdx[i], zj = c.s.cellZone[ci], z = c.s.traj[zj], o = c.q ? (c.q[ci] < c.o.thr ? c.o.b : c.o.a) : c.o.a;
      surfOf(z, o, hetV[i], hetM[i], hetF[i], st.wr[i], s); const wd = z[o + Z.WIND], cr = z[o + Z.CROP]; if (st.weed[i] > 0.02 && s.water < 0.5) { const we = st.weed[i] * gl * (z[o + Z.FURR] > 1 ? 0.12 : 0.75) * (1 - Math.min(1, z[o + Z.CHAR] * 1.6)) * (cr ? 0.5 : 1); s.laiG += we; s.laiS += we * 0.35; }
      out.zone[k] = fid * 256 + zj; out.vig[k] = hetV[i]; out.crop[k] = cr; out.hgt[k] = cr ? z[o + Z.HGT] * (1 + 0.1 * hetV[i]) : 0; out.stubH[k] = z[o + Z.STUBH] * (z[o + Z.STUB] > 0.15 ? 1 : 0); out.stub[k] = z[o + Z.STUB];
      out.loose[k] = z[o + Z.LOOSE] * (st.wr[i] ? 1 + 1.7 * wd : 1 - 0.68 * wd); out.rough[k] = z[o + Z.ROUGH]; out.furr[k] = z[o + Z.FURR];
    } else {
      const lc = L.lc[i]; s.laiG = lc === LC.BUND || lc === LC.BANK ? gl * (0.7 + 0.5 * hetF[i]) : 0; if (s.laiG < 0) s.laiG = 0; s.laiS = lc === LC.BUND ? 0.25 : 0; s.ear = 0; s.water = 0; s.char = 0; s.ash = 0; s.res = lc === LC.BUND ? 0.2 : 0; s.weath = 0.8; s.sm = rainy > 4 ? 0.6 : 0.2; s.shade = 1 + 0.12 * hetF[i];
      out.vig[k] = hetF[i] * 0.4; out.crop[k] = 0; out.hgt[k] = 0; out.stubH[k] = 0; out.stub[k] = 0; out.loose[k] = 0; out.rough[k] = 1; out.furr[k] = 0;
    }
    s.shade *= hetS[i]; // geometry shadow is applied at the sensor, not to the surface
    out.laiG[k] = s.laiG; out.laiS[k] = s.laiS; out.ear[k] = s.ear; out.water[k] = s.water; out.char[k] = s.char; out.ash[k] = s.ash; out.res[k] = s.res; out.weath[k] = s.weath; out.sm[k] = s.sm; out.shade[k] = s.shade;
  }
  return out;
}

/** Surface reflectance of one band over the latent window (vectorised form of `reflect`). */
export function bandRaster(w: World, lt: Latent, b: number, geometryShadow = true): Float32Array {
  const n = lt.mat.length, o = new Float32Array(n), m = MATERIALS, sf = SOILS[w.soil].f[b], dry = m.soilDry.r[b] * sf, wet = m.soilWet.r[b] * sf, cu = CURV[b], ke = K_EXT[b];
  const sd = m.strawDry.r[b], sw = m.strawWeathered.r[b], rc = m.char.r[b], ra = m.ash.r[b], rw = 0.75 * m.water.r[b] + 0.25 * wet, cg = m.canopyGreen.r[b], cs = m.canopySenescent.r[b], stat = MAT_KEYS.map(k => m[k].r[b]);
  const sh = staticLayers(w).shadow, win = lt.win, se = [1.15, 1.12, 1.05, 0.95, 0.85, 0.8, 0.75, 0.75, 0.6, 0.6][b], dim = [0.42, 0.38, 0.34, 0.32, 0.3, 0.3, 0.28, 0.28, 0.2, 0.18][b];
  for (let k = 0; k < n; k++) {
    let r: number; const mt = lt.mat[k];
    if (mt) r = stat[mt - 1] * (mt === TREE ? 0.80 + 0.20 * lt.shade[k] : lt.shade[k]);
    else {
      const sm = lt.sm[k], rs = (wet + (dry - wet) * expn(cu * sm)) * (1 + (lt.shade[k] - 1) * se), st = (sd + (sw - sd) * lt.weath[k]) * (1 - 0.35 * sm), c = lt.char[k], a = lt.ash[k], f = lt.res[k];
      let bg = c * rc + a * ra + (1 - c - a) * (f * st + (1 - f) * rs); const q = lt.water[k]; if (q > 0) bg = q * rw + (1 - q) * bg;
      const g0 = lt.laiG[k], T = g0 + lt.laiS[k]; if (T > 0.001) { const tr = expn(ke * T), g = g0 / T, can = g * cg * canopyFactor(b, lt.vig[k], lt.crop[k]) + (1 - g) * cs; r = tr * bg + (1 - tr) * (can + (cs - can) * 0.22 * lt.ear[k] * g); } else r = bg;
    }
    if (geometryShadow) { const x = (k % win.w) + win.x, y = ((k / win.w) | 0) + win.y; if (x >= 0 && y >= 0 && x < N && y < N && sh[y * N + x]) r *= dim; }
    o[k] = r;
  }
  return o;
}
/** Zone-mean surface with no cell noise, for analytic field averages. */
export function zoneSurf(z: Float32Array, o: number): Surf { const a: Surf = { laiG: 0, laiS: 0, ear: 0, water: 0, char: 0, ash: 0, res: 0, weath: 0, sm: 0, shade: 1 }; surfOf(z, o, 0, 0, 0, 0, a); a.res = 1 - expn(0.44 * z[o + Z.LOOSE] + 0.2 * z[o + Z.STUB]); return a; }
/** Field-mean reflectance as the area-weighted average over zones: the linear mixing that any coarse pixel performs. */
export function fieldReflect(sim: FieldSim, t: number, bands: number[], soil: string): Float32Array {
  const o = dayOffsets(sim, t).a, r = new Float32Array(bands.length), sf = SOILS[soil].f; sim.zones.forEach((zz, j) => { const s = zoneSurf(sim.traj[j], o); for (let k = 0; k < bands.length; k++) r[k] += zz.frac * reflect(s, bands[k], sf); }); return r;
}
export { hash01 };
