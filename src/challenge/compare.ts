import { mkEv, type Ev, type Plan } from '../sim/plan';
import { RNG, hash } from '../core/rng';
import { World, simulateField, type FieldSim } from '../sim/world';
import { OPS, type Pattern } from '../sim/config';
import { NDAYS, dayOf } from '../core/dates';

/** Operation relative to the harvest day. */
export interface Rel { op: string; at: number; cov?: number; pattern?: Pattern; crop?: number; salt?: number }
export interface Knobs { burn: number; harvest: number; pattern: Pattern; windrow: number; density: number; moisture: number }
export const KNOBS: Knobs = { burn: 0.45, harvest: 0.5, pattern: 'patch', windrow: 0.9, density: 1, moisture: 1 };
export interface Side { label: string; ops: (k: Knobs) => Rel[]; shadow?: boolean; rain?: { at: number; mm: number } }
export interface Comparison { id: string; title: string; a: Side; b: Side; before: number; after: number; evidence: string; confusion: string; help: string }
const H = (cov = 1): Rel => ({ op: 'harvestCombine', at: 0, cov }), full: Rel = H();
const burn = (at: number, cov = 0.98, pattern: Pattern = 'front'): Rel => ({ op: 'burn', at, cov, pattern });
export const COMPARISONS: Comparison[] = [
  { id: 'harvest-burn', title: 'Harvest or residue burning', before: 2, after: 7, a: { label: 'Harvested, residue left', ops: () => [full] }, b: { label: 'Harvested, then burned', ops: () => [full, burn(5)] },
    evidence: 'Burning removes bright straw and leaves char: visible, NIR and SWIR reflectance all fall and NBR drops. Straw keeps SWIR 1 well above SWIR 2.', confusion: 'Both fields show low NDVI. NDVI alone cannot tell stubble from a burn scar.', help: 'SWIR bands within a few days of the event.' },
  { id: 'harvest-partial', title: 'Complete or partial harvest', before: -4, after: 2, a: { label: 'Fully harvested', ops: () => [full] }, b: { label: 'Partly harvested', ops: k => [H(k.harvest)] },
    evidence: 'Harvested strips are brighter and straight-edged; standing ripe crop is smoother and slightly greener.', confusion: 'Ripe rice and fresh straw are both yellow and dry. At 10 m, a half-harvested field looks like a uniform field at an intermediate stage.', help: 'A finer image, or a second date after the harvest finishes.' },
  { id: 'burn-partial', title: 'Complete or partial burning', before: 2, after: 7, a: { label: 'Completely burned', ops: () => [full, burn(5)] }, b: { label: 'Partly burned', ops: k => [full, burn(5, k.burn, k.pattern)] },
    evidence: 'At 1 to 3 m the unburned islands are visible. At 10 to 20 m only the size of the NBR drop differs.', confusion: 'A weak drop can mean partial burning, light residue, or a complete burn that has already faded. CEEW reports strong overlap between the two classes.', help: 'Metre-scale imagery within two days, or the pre-burn residue load.' },
  { id: 'burn-till', title: 'Burning or conventional tillage', before: 2, after: 7, a: { label: 'Burned', ops: () => [full, burn(5)] }, b: { label: 'Disc-harrowed twice', ops: () => [full, { op: 'disc', at: 4 }, { op: 'cultivate', at: 6 }] },
    evidence: 'Char is dark in NIR and SWIR alike. Tilled soil keeps higher NIR and SWIR 2 and has parallel tool marks. Radar VH rises with tillage roughness.', confusion: 'Both darken the field, lower NDTI and end the straw signal, so dNBR is positive for both.', help: 'A Sentinel-1 pair spanning the event, or a second optical date.' },
  { id: 'burn-wet', title: 'Burning or wet dark soil', before: 2, after: 9, a: { label: 'Burned', ops: () => [full, burn(8)] }, b: { label: 'Tilled and irrigated', ops: () => [full, { op: 'bale', at: 3 }, { op: 'removeBales', at: 4 }, { op: 'rotavate', at: 5 }, { op: 'preIrrigate', at: 7 }] },
    evidence: 'Water absorbs strongly in SWIR 2, so wet soil has a high NBR, whereas char has a low NBR.', confusion: 'In true colour both are dark brown to black. An RGB-only model cannot separate them reliably.', help: 'SWIR 2, or an image two to three days later when the soil has dried.' },
  { id: 'burn-shadow', title: 'Burning or cloud shadow', before: 2, after: 7, a: { label: 'Burned', ops: () => [full, burn(5)] }, b: { label: 'Unburned, under cloud shadow', ops: () => [full], shadow: true },
    evidence: 'Shadow lowers every band by a similar ratio, so NDVI and NBR change little. Its edge ignores field boundaries and is gone on the next date.', confusion: 'Brightness falls as much as in a burn, and quality masks often miss shadow. Walker et al. report the same problem in Punjab.', help: 'The next clear image, or the position of a nearby cloud.' },
  { id: 'burn-dry', title: 'Burning or dry exposed soil', before: 2, after: 9, a: { label: 'Burned', ops: () => [full, burn(7)] }, b: { label: 'Residue removed, dry soil', ops: () => [full, { op: 'bale', at: 3 }, { op: 'removeBales', at: 4 }, { op: 'plank', at: 5 }] },
    evidence: 'Dry soil is bright; char is dark. Visible brightness separates them.', confusion: 'NBR is near or below zero for both, so a single-date NBR threshold flags bare soil as burned.', help: 'Any image with calibrated brightness; combine NBR with NIR.' },
  { id: 'mulch-stubble', title: 'Mulching or standing stubble', before: 1, after: 6, a: { label: 'Standing stubble', ops: () => [full] }, b: { label: 'Mulched', ops: () => [{ op: 'harvestSMS', at: 0 }, { op: 'mulch', at: 3 }] },
    evidence: 'Mulch is a uniform bright mat. Stubble shows header-width straw rows and darker gaps.', confusion: 'The material is the same. At 10 m the spectra are nearly identical.', help: 'Sub-metre texture; optical indices add little.' },
  { id: 'zt-ct', title: 'Zero tillage or conventional tillage', before: 2, after: 16, a: { label: 'Zero-till sown', ops: () => [full, { op: 'bale', at: 3 }, { op: 'removeBales', at: 4 }, { op: 'zeroTill', at: 14, crop: 2 }] }, b: { label: 'Tilled, then sown', ops: () => [full, { op: 'bale', at: 3 }, { op: 'removeBales', at: 4 }, { op: 'disc', at: 8 }, { op: 'rotavate', at: 11 }, { op: 'sowDrill', at: 14, crop: 2 }] },
    evidence: 'Zero-till fields keep anchored stubble, seen as higher NDTI and brighter NIR. The tilled field shows soil only.', confusion: 'After baling little residue is left, and both fields green up at the same time.', help: 'NDTI between sowing and canopy closure.' },
  { id: 'irr-rain', title: 'Irrigation or rainfall', before: 6, after: 9, a: { label: 'Field irrigated', ops: () => [full, { op: 'rotavate', at: 4 }, { op: 'preIrrigate', at: 8 }] }, b: { label: 'Rain on the whole landscape', ops: () => [full, { op: 'rotavate', at: 4 }], rain: { at: 8, mm: 42 } },
    evidence: 'The field itself looks alike in both cases. Its neighbours do not: rain wets every field, irrigation stops at the bund.', confusion: 'Within the field, both are the same physical state: wet soil.', help: 'Spatial context or a rain gauge, not more bands.' },
  { id: 'burn-later', title: 'Burned field before and after tillage', before: 2, after: 9, a: { label: 'Burned, not yet tilled', ops: () => [full, burn(5)] }, b: { label: 'Burned, then tilled', ops: () => [full, burn(5), { op: 'disc', at: 7 }, { op: 'cultivate', at: 8 }] },
    evidence: 'Residual char lowers brightness slightly for some days after tillage.', confusion: 'Tillage buries most char. From day two onwards the field closely resembles any tilled field.', help: 'An image taken in the one to three days between fire and tillage.' },
  { id: 'burn-sown', title: 'Recently burned or newly sown', before: 2, after: 9, a: { label: 'Burned', ops: () => [full, burn(6)] }, b: { label: 'Super Seeder, newly sown', ops: () => [{ op: 'harvestSMS', at: 0 }, { op: 'superSeed', at: 7, crop: 2 }] },
    evidence: 'Fresh char is darker than mixed soil in NIR, and wheat rows appear in the sown field after two to three weeks.', confusion: 'Incorporation in one pass turns stubble into dark soil within a day, much like a fire.', help: 'Radar roughness now, or NDVI three weeks later.' }
];

/** The field used by the laboratory: a mid-sized rice-wheat field near the scene centre with a mid-season harvest. */
export function labField(w: World): number { let best = -1, bs = 1e9; for (const s of w.sims) { const q = s.plan.seasons[0]; if (s.plan.system !== 'rice-wheat' || !q || s.field.area < 6000) continue; const h = Math.abs(q.harvest - dayOf(2024, 10, 20)), d = Math.hypot(s.field.cx - 360, s.field.cy - 360) / 60 + h * 0.35 + Math.abs(s.field.area - 11000) / 6000; if (d < bs) { bs = d; best = s.field.id; } } return best; }
/** Replace everything after the kharif harvest of `year` with a given sequence. The history before harvest is shared exactly. */
export function counterfactual(w: World, id: number, year: number, ops: Rel[], k: Knobs = KNOBS): { sim: FieldSim; harvest: number } {
  const base = w.sims[id], q = base.plan.seasons.find(s => s.year === year)!, h = q.harvest, first = Math.min(...base.plan.events.filter(e => OPS[e.op].harvest && e.day > h - 6 && e.day <= h).map(e => e.day)), r = new RNG(hash(w.cfg.seed, id, year, 5)), evs: Ev[] = base.plan.events.filter(e => e.day < first);
  for (const o of ops) { const e = mkEv(h + o.at, o.op, r, { hi: o.cov ?? 1, ...(o.pattern ? { pattern: o.pattern } : {}), salt: o.salt ?? 1234 + o.op.length }); if (o.op === 'burn') { e.h0 = 14.2; e.dur = 1.4; } if (o.crop) { e.crop = o.crop; e.cropDur = 150; } evs.push(e); }
  const plan: Plan = { ...base.plan, events: evs }, sim = simulateField(base.field, plan, w.layout, w.weather, Math.min(NDAYS, h + 120)); void k; return { sim, harvest: h };
}
/** Change to the recorded calendar of one field: remove its fire on a day, or add one. Everything else stays. */
export interface Edit { drop?: number; add?: { day: number; h0: number; dur: number; hi: number; salt: number } }
export interface VariantSpec { field: number; year: number; ops: Rel[]; edit?: Edit; rain?: { day: number; mm: number }; knobs?: Knobs }
const cache = new Map<string, World>();
/** World identical to `w` except for one field's operations and, optionally, one extra rain day. */
export function variantWorld(w: World, v: VariantSpec): World {
  const key = JSON.stringify([w.cfg, v]), hit = cache.get(key); if (hit) return hit; let b = w;
  if (v.edit) { const { drop, add } = v.edit; if (drop === undefined && !add) return w; const s = w.sims[v.field], evs = s.plan.events.filter(e => !(e.op === 'burn' && e.day === drop)); if (add) { const e = mkEv(add.day, 'burn', new RNG(add.salt), { hi: add.hi, pattern: 'front', salt: add.salt }); e.h0 = add.h0; e.dur = add.dur; evs.push(e); evs.sort((p, q) => p.day - q.day); } const o = w.withField(v.field, simulateField(s.field, { ...s.plan, events: evs }, w.layout, w.weather)); if (cache.size > 14) cache.delete(cache.keys().next().value!); cache.set(key, o); return o; }
  if (v.rain) { b = Object.create(World.prototype); Object.assign(b, w); b.weather = { ...w.weather, rain: w.weather.rain.slice() }; b.weather.rain[v.rain.day] += v.rain.mm; const cut = v.rain.day + 14; b.sims = w.sims.map(s => simulateField(s.field, s.plan, w.layout, b.weather, Math.min(NDAYS, cut + 60))); }
  const k = v.knobs ?? KNOBS, c = counterfactual(b, v.field, v.year, v.ops, k), o = b.withField(v.field, c.sim);
  if (k.density !== 1 || k.moisture !== 1 || k.windrow !== 0.9) { // spatial heterogeneity controls act on the persistent noise fields of this field only
    o.hetV = b.hetV.slice(); o.hetM = b.hetM.slice(); for (const i of c.sim.field.cells) { o.hetV[i] = b.hetV[i] + (k.density - 1) * 3.2; o.hetM[i] = b.hetM[i] * k.moisture; }
    if (k.windrow !== 0.9) for (const t of c.sim.traj) for (let i = 19; i < t.length; i += 30) t[i] = Math.min(1, t[i] * k.windrow / 0.9);
  }
  if (cache.size > 14) cache.delete(cache.keys().next().value!); cache.set(key, o); return o;
}
