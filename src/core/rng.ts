/** Deterministic random numbers and lattice noise. Nothing in the simulator may use Math.random. */
export class RNG {
  private a: number;
  constructor(seed: number) { this.a = (seed >>> 0) || 1; }
  next(): number {
    this.a = (this.a + 0x6d2b79f5) | 0;
    let t = Math.imul(this.a ^ (this.a >>> 15), 1 | this.a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a: number, b: number) { return a + (b - a) * this.next(); }
  int(a: number, b: number) { return Math.floor(this.range(a, b + 1)); }
  chance(p: number) { return this.next() < p; }
  normal(mu = 0, sd = 1) {
    const u = Math.max(1e-9, this.next()), v = this.next();
    return mu + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(6.283185307 * v);
  }
  /** Gamma(k, 1), Marsaglia-Tsang. */
  gamma(k: number): number {
    if (k < 1) return this.gamma(k + 1) * Math.pow(Math.max(1e-9, this.next()), 1 / k);
    const d = k - 1 / 3, c = 1 / Math.sqrt(9 * d);
    for (;;) {
      const x = this.normal(), v = Math.pow(1 + c * x, 3);
      if (v > 0 && Math.log(Math.max(1e-12, this.next())) < 0.5 * x * x + d - d * v + d * Math.log(v)) return d * v;
    }
  }
  weighted<K extends string>(w: Partial<Record<K, number>>): K {
    const e = Object.entries(w) as [K, number][];
    let s = 0; for (const [, v] of e) s += v;
    let r = this.next() * s;
    for (const [k, v] of e) { r -= v; if (r <= 0) return k; }
    return e[e.length - 1][0];
  }
}
export function hash(...n: number[]): number {
  let h = 2166136261;
  for (const v of n) { h ^= v | 0; h = Math.imul(h, 16777619); h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); h ^= h >>> 15; }
  return h >>> 0;
}
export const hash01 = (...n: number[]) => hash(...n) / 4294967296;

function lat(ix: number, iy: number, s: number): number {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(s, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/** Value noise in [0,1]. */
export function noise2(x: number, y: number, s: number): number {
  const ix = Math.floor(x), iy = Math.floor(y); let fx = x - ix, fy = y - iy;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  const a = lat(ix, iy, s), b = lat(ix + 1, iy, s), c = lat(ix, iy + 1, s), d = lat(ix + 1, iy + 1, s);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
export function fbm(x: number, y: number, s: number, oct = 3): number {
  let v = 0, a = 0.5, n = 0;
  for (let i = 0; i < oct; i++) { v += a * noise2(x, y, s + i * 17); n += a; a *= 0.5; x = x * 2.03 + 11.3; y = y * 2.03 + 7.7; }
  return v / n;
}
