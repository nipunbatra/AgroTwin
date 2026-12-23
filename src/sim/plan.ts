import { RNG, hash } from '../core/rng';
import { dayOf, END } from '../core/dates';
import { CROPS, OPS, PRACTICES, SYSTEMS, type Pattern, type Scenario, type Step, type SysCrop } from './config';
import type { Region, Weather } from './weather';

/** One agricultural operation a_t. It acts on cells whose rank under `pattern` lies in [lo, hi). */
export interface Ev { day: number; op: string; lo: number; hi: number; pattern: Pattern; salt: number; h0: number; dur: number; crop?: number; cropDur?: number; cultivar?: string; auto?: boolean; note?: string }
export interface SeasonInfo { year: number; practice: string; harvest: number; sow: number; burnDay: number | null; burnFrac: number; cultivar: string }
export interface Plan { system: string; rainfed: boolean; events: Ev[]; seasons: SeasonInfo[] }

export function mkEv(day: number, op: string, r: RNG, x: Partial<Ev> = {}): Ev {
  const o = OPS[op]; if (!o) throw new Error('Unknown operation ' + op);
  const burn = op === 'burn';
  // Burns cluster in the afternoon and evening, mostly after the early-afternoon satellite overpass.
  const h0 = burn ? Math.max(11, Math.min(20.5, r.normal(15.8, 2.2))) : o.group === 'water' ? r.range(6, 9) : r.range(9, 11.5);
  return { day, op, lo: 0, hi: 1, pattern: burn ? 'front' : o.group === 'water' ? 'front' : 'strip', salt: r.int(1, 1e6), h0, dur: burn ? r.range(0.5, 2.4) : o.hours, ...x };
}
/** Shift a day forward until the surface is workable (no meaningful rain in the last two days). */
function dry(w: Weather, d: number, lim = 6): number { let k = 0; while (k < 14 && ((w.rain[d] ?? 0) > lim || (w.rain[d - 1] ?? 0) > lim * 2)) { d++; k++; } return d; }
const pick = (r: RNG, a: number[]) => Math.round(r.range(a[0], a[1]));

export function residueSteps(steps: Step[], start: number, r: RNG, w: Weather, minSow: number, out: Ev[]): { sow: number; burn: number | null; frac: number; ev: Ev | null } {
  let d = start, burn: number | null = null, frac = 0, sow = 0, sowEv: Ev | null = null;
  for (const s of steps) {
    d += pick(r, s.gap); const o = OPS[s.op];
    if (o.sow && d < minSow) d = minSow + r.int(0, 4);
    if (o.group !== 'water') d = dry(w, d, s.op === 'burn' ? 1.5 : 6);
    const cov = s.cov ? r.range(s.cov[0], s.cov[1]) : 1;
    const e = mkEv(d, s.op, r, { hi: cov, ...(s.pattern ? { pattern: s.pattern } : {}) });
    if (s.op === 'burn') { burn = d; frac = cov; }
    if (o.sow) { sow = d; sowEv = e; }
    out.push(e);
  }
  return { sow, burn, frac, ev: sowEv };
}

export function planField(seed: number, id: number, system: string, region: Region, sc: Scenario, w: Weather, forced?: string): Plan {
  const r = new RNG(hash(seed, 303, id)), events: Ev[] = [], seasons: SeasonInfo[] = [];
  const rainfed = r.chance(region.rainfed);
  const sow = (day: number, crop: string, est: string, forceCv?: string): { cv: string; dur: number } => {
    const c = CROPS[crop], names = Object.keys(c.cultivars), cv = forceCv ?? names[r.int(0, names.length - 1)], dur = c.cultivars[cv] + r.int(-3, 3);
    events.push(mkEv(day, est, r, { crop: c.id, cropDur: dur, cultivar: cv })); return { cv, dur };
  };
  const harvest = (day: number, op: string) => {
    day = dry(w, day);
    if (r.chance(0.24)) { const f = r.range(0.35, 0.72), salt = r.int(1, 1e6); events.push(mkEv(day, op, r, { hi: f, salt })); const d2 = dry(w, day + r.int(1, 4)); events.push(mkEv(d2, op, r, { lo: f, hi: 1, salt })); return d2; }
    events.push(mkEv(day, op, r)); return day;
  };
  const generic = (c: SysCrop, y: number): number => {
    const a = dayOf(y, c.sow![0][0], c.sow![0][1]), b = dayOf(y, c.sow![1][0], c.sow![1][1]);
    let s = dry(w, r.int(a, b)); for (const [op, off] of c.prep ?? []) if (!(rainfed && OPS[op].group === 'water')) events.push(mkEv(s - off, op, r));
    const { dur } = sow(s, c.crop, c.est!); let h = harvest(s + dur + r.int(1, 6), c.harvest!);
    for (const [op, g] of c.post ?? []) { h = dry(w, h + pick(r, g)); if (r.chance(0.9)) events.push(mkEv(h, op, r)); } return h;
  };
  const sys = SYSTEMS[system];
  if (system === 'fallow') { for (const y of [2024, 2025]) { events.push(mkEv(dayOf(y, 5, 20) + r.int(0, 20), 'plough', r)); } return { system, rainfed, events, seasons }; }
  if (system !== 'rice-wheat') {
    for (const c of sys.crops) for (const y of [2023, 2024, 2025]) { const last = c.sow![0][0] >= 10; if (!last && y === 2023) { if (c.crop !== 'sugarcane') continue; } const d = dayOf(y, c.sow![0][0], 1); if (d < 12) continue; if (d < END) generic(c, y); }
    events.sort((a, b) => a.day - b.day); return { system, rainfed, events, seasons };
  }
  // Rice-wheat. The first wheat crop belongs to the hidden spin-up.
  let wheatSow = dayOf(2023, 11, 4) + r.int(0, 18); events.push(mkEv(wheatSow - 1, 'cultivate', r), mkEv(wheatSow, 'plank', r));
  let wd = sow(wheatSow, 'wheat', 'sowDrill').dur;
  for (const y of [2024, 2025]) {
    let h = harvest(wheatSow + wd + r.int(1, 7), 'harvestCombine');
    if (r.chance(0.86)) { h = dry(w, h + r.int(2, 6)); events.push(mkEv(h, 'strawReaper', r)); }
    if (r.chance(((sc.residueMix.burnComplete ?? 0) + (sc.residueMix.burnPartial ?? 0)) > 0 ? 0.14 : 0)) { h = dry(w, h + r.int(3, 9), 1.5); events.push(mkEv(h, 'burn', r, { hi: r.range(0.3, 0.95), pattern: 'patch' })); }
    const open = region.transplantOpen[String(y)] ?? [6, 15], o = dayOf(y, open[0], open[1]);
    const moong = r.chance(0.1) && h < dayOf(y, 4, 27);
    const u = r.next(); let cv = u < 0.42 ? 'PR 121' : u < 0.74 ? 'PR 126' : u < 0.83 ? 'Pusa 44' : 'Pusa Basmati 1121'; if (moong) cv = 'PR 126';
    let t = cv === 'PR 121' ? o + r.int(2, 18) : cv === 'Pusa 44' ? o + r.int(0, 8) : cv === 'PR 126' ? o + r.int(14, 32) : o + r.int(20, 36);
    if (moong) { const s = Math.max(h + 2, dayOf(y, 4, 19)); events.push(mkEv(s - 1, 'preIrrigate', r)); sow(s, 'moong', 'zeroTill'); const mh = s + 62 + r.int(0, 3); events.push(mkEv(mh, 'harvestManual', r)); t = Math.max(t, mh + 9); }
    const dsr = !moong && cv === 'PR 126' && r.chance(0.3);
    const first = moong ? t - 8 : Math.max(h + 6, dayOf(y, 5, 5) + r.int(0, 24)); events.push(mkEv(Math.min(first, t - 9), 'disc', r));
    if (!moong && r.chance(0.16)) events.push(mkEv(Math.min(first + r.int(3, 8), t - 8), 'laserLevel', r));
    let dur: number;
    if (dsr) { t = dayOf(y, 5, 28) + r.int(0, 14); events.push(mkEv(t - 6, 'preIrrigate', r), mkEv(t - 1, 'cultivate', r)); const s = sow(t, 'rice', 'dsr', cv); dur = s.dur + 24; events[events.length - 1].cropDur = dur; }
    else { events.push(mkEv(t - 6, 'cultivate', r), mkEv(t - 3, 'preIrrigate', r), mkEv(t - 2, 'puddle', r), mkEv(t - 1, 'plank', r)); dur = sow(t, 'rice', 'transplant', cv).dur; }
    let pr = forced ?? r.weighted(sc.residueMix); if (!forced && cv === 'Pusa Basmati 1121' && r.chance(0.45)) pr = 'manual';
    const p = PRACTICES[pr], lag = Math.max(1, Math.round(r.normal(7, 4)));
    const hd = harvest(t + dur + lag, p.harvest), steps = p.alt && r.chance(p.altP ?? 0) ? p.alt : p.steps;
    const res = residueSteps(steps, hd, r, w, dayOf(y, 10, 25), events), c = CROPS.wheat, names = Object.keys(c.cultivars);
    wd = Object.values(c.cultivars)[r.int(0, names.length - 1)] - Math.max(0, Math.round((res.sow - dayOf(y, 11, 15)) * 0.45)) + r.int(-2, 2);
    Object.assign(res.ev!, { crop: c.id, cropDur: wd, cultivar: names[0] }); wheatSow = res.sow;
    seasons.push({ year: y, practice: pr, harvest: hd, sow: res.sow, burnDay: res.burn, burnFrac: res.frac, cultivar: cv });
  }
  const h = harvest(wheatSow + wd + r.int(1, 7), 'harvestCombine'); events.push(mkEv(dry(w, h + r.int(2, 6)), 'strawReaper', r));
  events.sort((a, b) => a.day - b.day || order(a.op) - order(b.op)); return { system, rainfed, events, seasons };
}
export const order = (op: string) => { const o = OPS[op]; return o.group === 'fire' ? 0 : o.group === 'harvest' ? 1 : o.group === 'residue' ? 2 : o.group === 'tillage' ? 3 : o.group === 'water' ? 4 : 5; };
