/// <reference lib="webworker" />
import { World, type Cfg, dayOffsets, burnedFraction } from '../sim/world';
import { buildTextures } from '../render/texdata';
import { observe, acquisitions, SENSORS, sample, cloudParams, type SensorId, type Image } from '../observe/sensors';
import { evalLatent, type Latent } from '../observe/latent';
import { variantWorld, type VariantSpec } from '../challenge/compare';
import { makeBank, planObs, obsOf, fireObs, inferEvents, trueShares, windowOf, fieldWin, type Bank, type Obs } from '../infer/bayes';
import { makePair, evaluate, scoreMap, type Pair } from '../detect/methods';
import { sweep } from '../detect/sweep';
import { exportDataset } from '../export/dataset';
import type { Req } from './protocol';

const worlds = new Map<string, World>(), banks = new Map<string, Bank>(), fine = new Map<string, Bank>(), obsCache = new Map<string, Obs | null>(), pairs = new Map<string, Pair>(), scores = new Map<string, ReturnType<typeof scoreMap>>();
const trim = (m: Map<string, unknown>, n: number) => { while (m.size > n) m.delete(m.keys().next().value!); };
function world(cfg: Cfg, v?: VariantSpec): World { const k = JSON.stringify(cfg); let w = worlds.get(k); if (!w) { trim(worlds, 1); worlds.set(k, w = new World(cfg)); } return v ? variantWorld(w, v) : w; }
const ship = (o: any): Transferable[] => { const t: Transferable[] = []; const go = (x: any) => { if (ArrayBuffer.isView(x)) { if (!t.includes(x.buffer as ArrayBuffer)) t.push(x.buffer as ArrayBuffer); } else if (x && typeof x === 'object') for (const k in x) go(x[k]); }; go(o); return t; };
const H: { [K in keyof Req]: (q: Req[K][0], progress: (p: number, note?: string) => void) => Promise<Req[K][1]> | Req[K][1] } = {
  tex: q => buildTextures(world(q.cfg, q.variant), q.t, q.shadeField),
  img: q => { const w = world(q.cfg, q.variant), f = q.shadowField !== undefined ? w.layout.fields[q.shadowField].bbox : null; return observe(w, q.sensor, q.day, q.obs, q.bands, q.win, { clear: q.clear, ...(f ? { shadowAll: { x: f[0] - 12, y: f[1] - 9, w: f[2] - f[0] + 26, h: f[3] - f[1] + 15 } } : {}) }); },
  wall: q => { const w = world(q.cfg, q.variant); let lt: Latent | null = null; return q.list.map(l => observe(w, l.sensor, l.day, q.obs, l.bands, undefined, { clear: l.clear, ...(q.hour !== undefined ? { hour: q.hour, lt: lt ??= evalLatent(w, l.day + q.hour / 24) } : {}) })); },
  async post(q, progress) {
    const year = windowOf(q.t); if (year === null) return null; const w = world(q.cfg, q.variant), s = w.sims[q.field], bk = JSON.stringify([q.cfg, year, q.variant?.rain]); let b = banks.get(bk); if (!b) { trim(banks, 1); banks.set(bk, b = makeBank(w, year)); }
    const list = q.list ?? planObs(q.obs, b.from, Math.min(b.to, Math.floor(q.t))), base = JSON.stringify([q.cfg, q.variant, q.field, q.obs.cloudMul, q.obs.noise, q.obs.geoloc, q.obs.dropout]), out: Obs[] = [];
    for (let i = 0; i < list.length; i++) { const l = list[i] as { sensor: SensorId; day: number; shadow?: boolean; clear?: boolean }, k = base + l.sensor + l.day + (l.shadow ? 's' : '') + (l.clear ? 'c' : ''); let o = obsCache.get(k); if (o === undefined) { const f = s.field.bbox; o = l.sensor === 'viirs' ? fireObs(w, s, l.day, { ...q.obs, interval: { ...q.obs.interval, viirs: 1 } }) : obsOf(w, s, l.sensor, l.day, q.obs, l.shadow ? { clear: true, shadowAll: { x: f[0] - 12, y: f[1] - 9, w: f[2] - f[0] + 26, h: f[3] - f[1] + 15 } } : l.clear ? { clear: true } : undefined); obsCache.set(k, o); if (i % 6 === 0) progress(i / list.length); } if (o) out.push(o); }
    trim(obsCache, 4000); return { post: inferEvents(w, year, b, out, q.t, fine, bk + q.field + JSON.stringify(q.list ?? '')), obs: out, truth: trueShares(s, q.t), year };
  },
  series(q) {
    const w = world(q.cfg, q.variant), g = q.sensor === 's2' ? 20 : 10, x = Math.floor(q.x / g) * g, y = Math.floor(q.y / g) * g, win = { x: Math.max(0, x - 20), y: Math.max(0, y - 20), w: 60, h: 60 }; win.w = Math.min(60, 720 - win.x); win.h = Math.min(60, 720 - win.y);
    return acquisitions(q.sensor, { ...q.obs, interval: { ...q.obs.interval, [q.sensor]: q.obs.interval[q.sensor] || SENSORS[q.sensor].interval } }, q.a, q.b).filter(d => q.sensor === 's1' || !cloudParams(w, 's2', d, q.obs).missing).map(d => { const im = observe(w, q.sensor, d, q.obs, undefined, win), r: Record<string, number> = {}; for (const b in im.bands) r[b] = sample(im, b, q.x, q.y); const s = SENSORS[q.sensor].gsd, k = Math.min(im.h - 1, Math.floor((q.y - win.y) / s)) * im.w + Math.min(im.w - 1, Math.floor((q.x - win.x) / s)); return { day: d, sensor: q.sensor, r, clear: im.cloud[k] < 0.2 && im.shadow[k] < 0.3 }; });
  },
  detect(q) {
    const w = world(q.cfg), k = JSON.stringify([q.cfg, q.sensor, q.a, q.b, q.obs, q.method === 'series']); let p = pairs.get(k); if (!p) { trim(pairs, 1); pairs.set(k, p = makePair(w, q.sensor, q.a, q.b, q.obs, q.method === 'series')); }
    const g = SENSORS[q.sensor].gsd, sk = k + q.method; let s = scores.get(sk); if (!s) { trim(scores, 6); scores.set(sk, s = scoreMap(q.method, p, g)); } const e = evaluate(w, q.method, p, q.th, q.a, q.b, g, s); e.score = e.score.slice(); return e;
  },
  sweep: (q, progress) => sweep(world(q.cfg), q, progress),
  export: (q, progress) => exportDataset(q, progress)
};
self.onmessage = async (ev: MessageEvent) => { const { id, type, q } = ev.data as { id: number; type: keyof Req; q: any }; try { const r = await (H[type] as any)(q, (p: number, note?: string) => self.postMessage({ id, p, note })); self.postMessage({ id, r }, type === 'post' || type === 'series' ? [] : ship(r)); } catch (e) { self.postMessage({ id, e: String((e as Error)?.stack ?? e) }); } };
void dayOffsets; void burnedFraction; void fieldWin; export type { Image };
