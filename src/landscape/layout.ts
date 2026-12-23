import { RNG, hash, fbm, noise2 } from '../core/rng';

/** Scene is N x N cells of 1 m. x runs east, y runs south (raster convention). */
export const N = 720;
export const LC = { FIELD: 0, BUND: 1, TRACK: 2, ROAD: 3, CANAL: 4, BANK: 5, VILLAGE: 6, ROOF: 7, GROVE: 8, HUT: 9, POND: 10 } as const;
export type Pt = [number, number];
export interface Field {
  id: number; poly: Pt[]; cells: Int32Array; area: number; cx: number; cy: number;
  /** 0: rows along layout u axis, 1: along v. */
  rowDir: 0 | 1; bbox: [number, number, number, number]; edge: Float32Array; ucoord: Float32Array; vcoord: Float32Array;
}
export interface Tree { x: number; y: number; r: number; h: number; kind: 0 | 1 | 2 }
export interface Building { x: number; y: number; w: number; d: number; h: number; tone: number; kind: 'house' | 'hut' | 'tank' | 'shed' | 'stack'; /** Yard behind a house: width, depth and the side it lies on. */ yard?: [number, number, 1 | -1] }
export interface Layout {
  seed: number; theta: number; lc: Uint8Array; fieldId: Int16Array; crown: Uint8Array;
  fields: Field[]; trees: Tree[]; buildings: Building[]; tubewells: Pt[]; poles: Pt[];
  roadLine: Pt[]; canalLine: Pt[]; toWorld(u: number, v: number): Pt; toUV(x: number, y: number): Pt;
}
type Poly = Pt[];
const area = (p: Poly) => { let a = 0; for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i][0] * q[1] - q[0] * p[i][1]; } return Math.abs(a / 2); };
/** Keep the side of a convex polygon where n.p >= c. */
function clip(p: Poly, nx: number, ny: number, c: number): Poly {
  const o: Poly = [];
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length], da = nx * a[0] + ny * a[1] - c, db = nx * b[0] + ny * b[1] - c;
    if (da >= 0) o.push(a);
    if ((da >= 0) !== (db >= 0)) { const t = da / (da - db); o.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]); }
  }
  return o;
}

export function makeLayout(seed: number, opts: { fieldScale?: number } = {}): Layout {
  const rng = new RNG(hash(seed, 101)), scale = opts.fieldScale ?? 1;
  const theta = rng.range(0.10, 0.22) * (rng.chance(0.5) ? 1 : -1);
  const ct = Math.cos(theta), st = Math.sin(theta), H = N / 2, ns = hash(seed, 7) & 0xffff;
  const disp = (x: number, y: number): Pt => [(fbm(x / 170, y / 170, ns, 2) - 0.5) * 20, (fbm(x / 170 + 40, y / 170, ns + 3, 2) - 0.5) * 20];
  const toUV = (x: number, y: number): Pt => { const d = disp(x, y), px = x - H - d[0], py = y - H - d[1]; return [px * ct + py * st, -px * st + py * ct]; };
  const toWorld = (u: number, v: number): Pt => {
    const bx = u * ct - v * st + H, by = u * st + v * ct + H; let x = bx, y = by;
    for (let i = 0; i < 6; i++) { const d = disp(x, y); x = bx + d[0]; y = by + d[1]; }
    return [x, y];
  };
  // Corridors in layout space.
  const L = 540, roadU = rng.range(-120, -70), canalV = rng.range(70, 120);
  const uCuts: [number, number, number][] = [[-L, 0, 0], [roadU - 255, 2, 0], [roadU, 4.2, 1], [roadU + 250, 2, 0], [roadU + 500, 2, 0]].map(a => a as [number, number, number]);
  const vCuts: [number, number, number][] = [[-L, 0, 0], [canalV - 480, 2, 0], [canalV - 235, 2, 0], [canalV, 9, 2], [canalV + 245, 2, 0], [L, 0, 0]].map(a => a as [number, number, number]);
  uCuts.push([L + 60, 0, 0]);
  const polys: Poly[] = []; let village: [number, number, number, number] | null = null;
  const split = (p: Poly, target: number) => {
    const a = area(p); if (a < target * 1.55 || a < 5200 * scale) { polys.push(p); return; }
    let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9; for (const [u, v] of p) { u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    const alongU = (u1 - u0) > (v1 - v0) * rng.range(0.75, 1.35), f = rng.range(0.34, 0.66), tilt = rng.normal(0, 0.035);
    const nx = alongU ? 1 : tilt, ny = alongU ? tilt : 1, mu = (u0 + u1) / 2, mv = (v0 + v1) / 2;
    const c = alongU ? (u0 + f * (u1 - u0)) + tilt * mv : (v0 + f * (v1 - v0)) + tilt * mu;
    const next = () => Math.exp(rng.normal(Math.log(9800 * scale), 0.5));
    split(clip(p, nx, ny, c), next()); split(clip(p, -nx, -ny, -c), next());
  };
  for (let i = 0; i + 1 < uCuts.length; i++) for (let j = 0; j + 1 < vCuts.length; j++) {
    let a = uCuts[i][0] + uCuts[i][1], b = uCuts[i + 1][0] - uCuts[i + 1][1], c = vCuts[j][0] + vCuts[j][1], d = vCuts[j + 1][0] - vCuts[j + 1][1];
    if (b - a < 8 || d - c < 8) continue;
    // Village occupies the corner of the block north-west of the road-canal crossing.
    if (!village && Math.abs(uCuts[i + 1][0] - roadU) < 1 && Math.abs(vCuts[j + 1][0] - (canalV - 235)) < 1) {
      village = [b - 150, d - 125, b, d];
      split([[a, c], [b - 150, c], [b - 150, d], [a, d]], 9000 * scale);
      if (d - 125 - c > 30) split([[b - 150, c], [b, c], [b, d - 125], [b - 150, d - 125]], 9000 * scale);
      continue;
    }
    split([[a, c], [b, c], [b, d], [a, d]], Math.exp(rng.normal(Math.log(9800 * scale), 0.5)));
  }
  // Half-plane form for exact membership and edge distance.
  const lc = new Uint8Array(N * N), fieldId = new Int16Array(N * N).fill(-1), crown = new Uint8Array(N * N);
  const hp = polys.map(p => {
    let s = 0; for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; s += p[i][0] * q[1] - q[0] * p[i][1]; }
    const sg = s > 0 ? 1 : -1; const e: number[] = []; let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
    for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length], dx = q[0] - p[i][0], dy = q[1] - p[i][1], l = Math.hypot(dx, dy); if (l < 0.01) continue; const nx = -dy / l * sg, ny = dx / l * sg; e.push(nx, ny, nx * p[i][0] + ny * p[i][1]); u0 = Math.min(u0, p[i][0]); u1 = Math.max(u1, p[i][0]); v0 = Math.min(v0, p[i][1]); v1 = Math.max(v1, p[i][1]); }
    return { e, u0, u1, v0, v1 };
  });
  const tmp: { c: number[]; ed: number[]; u: number[]; v: number[] }[] = polys.map(() => ({ c: [], ed: [], u: [], v: [] }));
  let last = 0;
  const inside = (k: number, u: number, v: number) => { const h = hp[k]; if (u < h.u0 || u > h.u1 || v < h.v0 || v > h.v1) return -1; let m = 1e9; for (let i = 0; i < h.e.length; i += 3) { const d = h.e[i] * u + h.e[i + 1] * v - h.e[i + 2]; if (d < 0) return -1; if (d < m) m = d; } return m; };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x, [u, v] = toUV(x + 0.5, y + 0.5);
    let m = inside(last, u, v);
    if (m < 0) for (let k = 0; k < polys.length; k++) { m = inside(k, u, v); if (m >= 0) { last = k; break; } }
    if (m >= 0) { if (m < 0.75) lc[i] = LC.BUND; else { fieldId[i] = last; const t = tmp[last]; t.c.push(i); t.ed.push(m); t.u.push(u); t.v.push(v); } continue; }
    const dc = Math.abs(v - canalV), dr = Math.abs(u - roadU);
    if (dr < 3) lc[i] = LC.ROAD; else if (dc < 4) lc[i] = LC.CANAL; else if (dr < 4.4) lc[i] = LC.TRACK; else if (dc < 9.2) lc[i] = dc < 5.6 ? LC.BANK : LC.TRACK;
    else if (village && u > village[0] && u < village[2] && v > village[1] && v < village[3]) lc[i] = LC.VILLAGE;
    else lc[i] = LC.TRACK;
  }
  // Fields (drop slivers at the scene edge into track/bund class).
  const fields: Field[] = []; const remap = new Int16Array(polys.length).fill(-1);
  polys.forEach((p, k) => {
    const t = tmp[k]; if (t.c.length < 900) { for (const c of t.c) { lc[c] = LC.BUND; fieldId[c] = -1; } return; }
    const id = fields.length; remap[k] = id;
    let sx = 0, sy = 0, x0 = N, x1 = 0, y0 = N, y1 = 0; for (const c of t.c) { const x = c % N, y = (c / N) | 0; sx += x; sy += y; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    const h = hp[k]; const world: Pt[] = [];
    for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length], n = Math.max(1, Math.round(Math.hypot(q[0] - p[i][0], q[1] - p[i][1]) / 12)); for (let s = 0; s < n; s++) world.push(toWorld(p[i][0] + (q[0] - p[i][0]) * s / n, p[i][1] + (q[1] - p[i][1]) * s / n)); }
    fields.push({ id, poly: world, cells: Int32Array.from(t.c), area: t.c.length, cx: sx / t.c.length, cy: sy / t.c.length, rowDir: (h.u1 - h.u0) >= (h.v1 - h.v0) ? 0 : 1, bbox: [x0, y0, x1 + 1, y1 + 1], edge: Float32Array.from(t.ed), ucoord: Float32Array.from(t.u), vcoord: Float32Array.from(t.v) });
  });
  for (let i = 0; i < N * N; i++) if (fieldId[i] >= 0) fieldId[i] = remap[fieldId[i]];

  const trees: Tree[] = [], buildings: Building[] = [], tubewells: Pt[] = [], poles: Pt[] = [];
  const inS = (p: Pt, m = 3) => p[0] > m && p[1] > m && p[0] < N - m && p[1] < N - m;
  const lcAt = (p: Pt) => lc[(p[1] | 0) * N + (p[0] | 0)];
  if (village) {
    // Pairs of lots back to back between lanes. Houses face the lane; the yard behind holds a shed, fodder and trees.
    const [a, c, b, d] = village, pond = [a + 26, d - 20, 17, 11];
    let v = c + 5; for (let side: 1 | -1 = 1, k = 0; v + 17 < d - 4; k++, side = side === 1 ? -1 : 1) {
      for (let u = a + 5, i = 0; u < b - 14; i++) {
        const w = rng.range(8.5, 14.5), depth = 17; if (i && i % 5 === 0) { u += 3.6; } if (u + w > b - 4) break; const cu = u + w / 2, cv = v + depth / 2; u += w + (rng.chance(0.25) ? rng.range(0.6, 2) : 0.15);
        if (Math.hypot((cu - pond[0]) / (pond[2] + 9), (cv - pond[1]) / (pond[3] + 9)) < 1) continue;
        if (rng.chance(0.09)) { const p = toWorld(cu, cv); if (inS(p, 12)) trees.push({ x: p[0], y: p[1], r: rng.range(3.4, 5.2), h: rng.range(8, 12), kind: 1 }); continue; }
        const hd = rng.range(7, 10.5), p = toWorld(cu, side === 1 ? v + hd / 2 : v + depth - hd / 2); if (!inS(p, 12)) continue;
        buildings.push({ x: p[0], y: p[1], w: w - 0.1, d: hd, h: rng.chance(0.34) ? 6.6 : 3.5, tone: rng.next(), kind: 'house', yard: [w - 0.1, depth - hd - 0.1, side] });
        if (rng.chance(0.55)) { const sw = rng.range(3.2, 5.5), q = toWorld(cu + (rng.chance(0.5) ? 1 : -1) * (w / 2 - sw / 2 - 0.4), side === 1 ? v + depth - 1.9 : v + 1.9); if (inS(q, 12)) buildings.push({ x: q[0], y: q[1], w: sw, d: 3, h: 2.5, tone: rng.next(), kind: 'shed' }); }
        if (rng.chance(0.42)) { const q = toWorld(cu + rng.range(-w / 3, w / 3), side === 1 ? v + hd + 3 : v + depth - hd - 3); if (inS(q)) trees.push({ x: q[0], y: q[1], r: rng.range(1.8, 3.6), h: rng.range(5, 9.5), kind: 1 }); }
      }
      v += side === 1 ? 17 : 17 + 4.2;
    }
    const tp = toWorld(b - 12, c + 58); if (inS(tp, 12)) buildings.push({ x: tp[0], y: tp[1], w: 5, d: 5, h: 17, tone: 0.5, kind: 'tank' });
    for (let k = 0; k < 9; k++) { const p = toWorld(a + rng.range(2, 60), d - rng.range(2, 9)); if (inS(p, 8) && lcAt(p) === LC.VILLAGE && Math.hypot(p[0] - toWorld(pond[0], pond[1])[0], p[1] - toWorld(pond[0], pond[1])[1]) > pond[2] + 3) buildings.push({ x: p[0], y: p[1], w: rng.range(3.4, 5), d: rng.range(3.4, 5), h: rng.range(2.6, 4), tone: rng.next(), kind: 'stack' }); }
    for (let k = 0; k < 16; k++) { const t = k / 16 * 6.283, p = toWorld(pond[0] + Math.cos(t) * (pond[2] + 4), pond[1] + Math.sin(t) * (pond[3] + 4)); if (rng.chance(0.55) && inS(p) && lcAt(p) === LC.VILLAGE) trees.push({ x: p[0], y: p[1], r: rng.range(2.4, 4.4), h: rng.range(6, 11), kind: 1 }); }
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { if (lc[y * N + x] !== LC.VILLAGE) continue; const [u, w] = toUV(x + 0.5, y + 0.5), e = Math.hypot((u - pond[0]) / pond[2], (w - pond[1]) / pond[3]) + (fbm(x / 9, y / 9, ns + 4, 2) - 0.5) * 0.35; if (e < 1) lc[y * N + x] = LC.POND; }
  }
  for (const f of fields) if (rng.chance(0.26) && f.area > 4000) {
    // Tube-well hut on the field corner nearest a track.
    const q = f.poly[rng.int(0, f.poly.length - 1)], p: Pt = [q[0] + (f.cx - q[0]) * 0.045, q[1] + (f.cy - q[1]) * 0.045];
    if (!inS(p, 8)) continue; tubewells.push(p); buildings.push({ x: p[0], y: p[1], w: 3.4, d: 3.4, h: 2.9, tone: rng.next(), kind: 'hut' });
    if (rng.chance(0.75)) trees.push({ x: p[0] + 4, y: p[1] + 2.4, r: rng.range(2.6, 4), h: rng.range(6, 9), kind: 1 });
  }
  const line = (f: (s: number) => Pt) => { const o: Pt[] = []; for (let s = -L; s <= L; s += 12) o.push(f(s)); return o; };
  const roadLine = line(s => toWorld(roadU, s)), canalLine = line(s => toWorld(s, canalV));
  for (let s = -L; s < L; s += 6.5) { for (const o of [-10.6, 10.6]) if (rng.chance(0.55)) { const p = toWorld(s + rng.range(-1, 1), canalV + o * 0.97); if (inS(p) && Math.abs(toUV(p[0], p[1])[0] - roadU) > 9) trees.push({ x: p[0], y: p[1], r: rng.range(1.5, 2.5), h: rng.range(11, 17), kind: 0 }); } }
  for (let s = -L; s < L; s += 17) if (rng.chance(0.45)) { const p = toWorld(roadU + (rng.chance(0.5) ? 5.4 : -5.4), s); if (inS(p) && lcAt(p) !== LC.CANAL) trees.push({ x: p[0], y: p[1], r: rng.range(2, 3.8), h: rng.range(6, 11), kind: 1 }); }
  for (const f of fields) for (let i = 0; i < f.poly.length; i++) if (rng.chance(0.035)) { const p = f.poly[i]; if (inS(p)) trees.push({ x: p[0], y: p[1], r: rng.range(1.8, 3.4), h: rng.range(5, 9), kind: 1 }); }
  for (let s = -L; s < L; s += 45) { const p = toWorld(roadU + 6.2, s); if (inS(p)) poles.push(p); }
  // Burn structures and crowns into the raster so that satellites see them too.
  for (const b of buildings) { const c = Math.cos(theta), s = Math.sin(theta); for (let y = Math.floor(b.y - 10); y < b.y + 10; y++) for (let x = Math.floor(b.x - 10); x < b.x + 10; x++) { if (x < 0 || y < 0 || x >= N || y >= N) continue; const dx = x + 0.5 - b.x, dy = y + 0.5 - b.y, u = dx * c + dy * s, v = -dx * s + dy * c; if (Math.abs(u) < b.w / 2 && Math.abs(v) < b.d / 2) lc[y * N + x] = b.kind === 'hut' || b.kind === 'stack' ? LC.HUT : LC.ROOF; } }
  for (const t of trees) for (let y = Math.floor(t.y - t.r); y <= t.y + t.r; y++) for (let x = Math.floor(t.x - t.r); x <= t.x + t.r; x++) { if (x < 0 || y < 0 || x >= N || y >= N) continue; const d = Math.hypot(x + 0.5 - t.x, y + 0.5 - t.y); if (d < t.r * (0.8 + 0.4 * noise2(x * 0.9, y * 0.9, 5))) crown[y * N + x] = 1; }
  return { seed, theta, lc, fieldId, crown, fields, trees, buildings, tubewells, poles, roadLine, canalLine, toWorld, toUV };
}
