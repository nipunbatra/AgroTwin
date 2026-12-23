import type { App } from './app';
import { h, seg } from './dom';
import { COMP_BANDS, drawImage, drawMidIR, drawPm, drawTruth, strokeFields, tempScale, tempCss, pmCss, TRUTH, rampCss, RAMPS, type Comp, type Over } from '../render/imagery';
import { SENSORS, cloudParams, type Image, type SensorId } from '../observe/sensors';
import { firePasses, midInfrared } from '../observe/fire';
import { smokeAt, sunlight } from '../observe/heat';
import { variantWorld, type VariantSpec } from '../challenge/compare';
import { fmtShort } from '../core/dates';
import { N, type World } from '../sim/world';

export interface Tile { id: string; title: string; res: string; sensor?: SensorId; comp?: Comp; see: string }
/** Every modality, in order of wavelength. */
export const TILES: Tile[] = [
  { id: 'vhr', title: 'Visible', res: '1 m', sensor: 'vhr', comp: 'rgb', see: 'Flame line, black ground and white smoke' },
  { id: 'planet', title: 'Visible', res: '3 m', sensor: 'planet', comp: 'rgb', see: 'Scar shape and plume' },
  { id: 's2', title: 'Visible, Sentinel-2', res: '10 m', sensor: 's2', comp: 'rgb', see: 'Dark field and thin plume' },
  { id: 'cir', title: 'Near infrared', res: '3 m', sensor: 'planet', comp: 'cir', see: 'Living plants red, char black; smoke is thinner here' },
  { id: 'swir', title: 'Shortwave infrared', res: '20 m', sensor: 's2', comp: 'swir', see: 'Sees through smoke; flames glow red' },
  { id: 'nbr', title: 'Burn index NBR', res: '20 m', sensor: 's2', comp: 'NBR', see: 'Flames and fresh char are lowest' },
  { id: 'sar', title: 'Radar', res: '10 m', sensor: 's1', comp: 'sar', see: 'Sees straw, roughness and water; blind to char, heat and smoke' },
  { id: 'air', title: 'Thermal, airborne', res: '2 m', sensor: 'air', comp: 'temp', see: 'Flame line and cooling ground behind it' },
  { id: 'tir', title: 'Thermal, satellite', res: '60 m', sensor: 'tir', comp: 'temp', see: 'One or two warm pixels' },
  { id: 'viirs', title: 'Mid infrared, VIIRS', res: '375 m', sensor: 'viirs', comp: 'bt4', see: 'Whole-pixel warming; the basis of active-fire products' },
  { id: 'pm', title: 'Smoke near the ground', res: 'model', see: 'PM2.5 above background; no satellite measures this directly' },
  { id: 'truth', title: 'True state', res: '2 m', see: 'What is there, hidden from every sensor' } ];
export const imageTiles = TILES.filter(t => t.sensor && SENSORS[t.sensor].kind !== 'fire');

/** Draw one modality into a square canvas at time t. */
export function drawTile(cv: HTMLCanvasElement, k: Tile, w: World, t: number, im: Image | null, v: Over, field: number, a: App, truth = true): void {
  cv.width = cv.height = v.px; const x = cv.getContext('2d')!, put = (c: HTMLCanvasElement) => { const s = c.width / N; x.imageSmoothingEnabled = false; x.drawImage(c, v.x0 * s, v.y0 * s, v.span * s, v.span * s, 0, 0, v.px, v.px); };
  if (k.id === 'pm') drawPm(x, smokeAt(w, t), v); else if (k.id === 'viirs') { const d = Math.floor(t), p = firePasses(w, 'viirs', d, { ...a.obs, cloudMul: 0 }, (t - d) * 24)[0]; drawMidIR(x, midInfrared(w, p, v.x0, v.span, v.y0), v); }
  else { const c = document.createElement('canvas'); if (k.id === 'truth') { if (!truth) { x.fillStyle = '#888'; x.fillRect(0, 0, v.px, v.px); return; } drawTruth(c, w, t); } else { if (!im) return; drawImage(c, im, k.comp!); } put(c); }
  strokeFields(x, w.layout, v, field, k.id === 'pm' || k.id === 'viirs' ? 'rgba(90,90,90,.45)' : null, k.id === 'pm' ? '#111' : '#fff');
}
export const cropOf = (a: App, field: number, near: boolean, px: number): Over => { if (!near) return { span: N, x0: 0, y0: 0, px }; const [x0, y0, x1, y1] = a.w.layout.fields[field].bbox, s = Math.min(N, Math.max(170, Math.max(x1 - x0, y1 - y0) + 60)), c = (p: number) => Math.max(0, Math.min(N - s, p)); return { span: s, x0: c((x0 + x1) / 2 - s / 2), y0: c((y0 + y1) / 2 - s / 2), px }; };

/** All modalities side by side, either at this very moment or as each satellite last saw the scene. */
export class Wall {
  el: HTMLElement; now: boolean; near = false; variant: VariantSpec | undefined; private big = ''; private seq = 0; private busy = false; private again = false; private tm = 0; private grid = h('div', { class: 'wall' }); private cap = h('p', { class: 'cap' }); private hdr = h('div', { class: 'row', style: 'margin-bottom:8px;justify-content:space-between' }); private cells = new Map<string, { cv: HTMLCanvasElement; el: HTMLElement; sub: HTMLElement; na: HTMLElement }>(); private last: { ims: Map<string, Image | null>; t: Map<string, number> } | null = null;
  constructor(private a: App, now: boolean, private mounted: () => boolean) {
    this.now = now; for (const k of TILES) { const cv = h('canvas', { width: 10, height: 10 }), sub = h('span', { class: 'mut' }, k.res), na = h('div', { class: 'na', hidden: true }), el = h('figure', { title: k.see }, h('button', { type: 'button', class: 'im', 'aria-label': `${k.title}, ${k.res}: enlarge`, onclick: () => { this.big = this.big === k.id ? '' : k.id; this.cells.forEach((c, id) => c.el.classList.toggle('big', id === this.big)); this.paint(); } }, cv, na), h('figcaption', null, h('b', null, k.title), ' ', sub, h('div', { class: 'see' }, k.see))); this.cells.set(k.id, { cv, el, sub, na }); this.grid.append(el); }
    this.el = h('section', { class: 'span' }, h('div', { class: 'hd' }, h('h2', null, 'Every sensor'), h('span', null, 'select an image to enlarge it')), this.hdr, this.grid, this.cap); this.head();
  }
  private head() { this.hdr.replaceChildren(seg('wnow', [['1', 'At this moment'], ['0', 'As last recorded']], this.now ? '1' : '0', v => { this.now = v === '1'; this.head(); this.update(); }, 'Time of the images'), seg('wnear', [['0', 'Whole scene'], ['1', 'Selected field']], this.near ? '1' : '0', v => { this.near = v === '1'; this.head(); this.paint(); }, 'Area')); }
  /** One request at a time: while it runs, later changes only ask for one more, so the images keep moving during playback. */
  update() { if (this.busy) { this.again = true; return; } clearTimeout(this.tm); this.tm = window.setTimeout(() => { this.busy = true; void this.run(++this.seq).finally(() => { this.busy = false; if (this.again) { this.again = false; if (this.mounted()) this.update(); } }); }, this.last ? 30 : 0); }
  stop() { clearTimeout(this.tm); this.seq++; this.again = false; }
  private async run(id: number) {
    const a = this.a, t = a.t, d = Math.floor(t), day = new Map<string, number | null>(); for (const k of imageTiles) day.set(k.id, this.now ? d : a.lastAcq(k.sensor!));
    const jobs = new Map<string, { sensor: SensorId; day: number; bands: Set<string>; ids: string[] }>(); for (const k of imageTiles) { const q = day.get(k.id); if (q === null || q === undefined) continue; const key = k.sensor! + q, j = jobs.get(key) ?? { sensor: k.sensor!, day: q, bands: new Set<string>(), ids: [] as string[] }; COMP_BANDS(k.comp!).forEach(b => j.bands.add(b)); j.ids.push(k.id); jobs.set(key, j); }
    const J = [...jobs.values()], r = await a.ea.ask('wall', { cfg: a.cfg, variant: this.variant, obs: a.obs, hour: this.now ? (t - d) * 24 : undefined, list: J.map(j => ({ sensor: j.sensor, day: j.day, bands: [...j.bands], clear: this.now })) }, 'wall').catch(e => { console.error(e); return undefined; }); if (!r || id !== this.seq || !this.mounted()) return;
    const ims = new Map<string, Image | null>(), ts = new Map<string, number>(); for (const k of TILES) { ims.set(k.id, null); ts.set(k.id, t); } J.forEach((j, i) => j.ids.forEach(q => { ims.set(q, r[i]); ts.set(q, this.now ? t : j.day + SENSORS[j.sensor].hour / 24); })); this.last = { ims, t: ts }; this.paint();
  }
  private paint() {
    if (!this.last) return; const a = this.a, w = this.variant ? variantWorld(a.w, this.variant) : a.w;
    for (const k of TILES) {
      const c = this.cells.get(k.id)!, im = this.last.ims.get(k.id)!, t = this.last.t.get(k.id)!, big = k.id === this.big; let na = ''; const v = cropOf(a, a.field, this.near, big ? 900 : 440);
      if (k.sensor && SENSORS[k.sensor].kind !== 'fire' && !im) na = k.sensor === 'air' ? 'Flown on demand; no archive' : 'No image'; else if (!this.now && im && k.sensor !== 's1' && (im.missing || cloudParams(a.w, k.sensor!, im.day, a.obs).missing)) na = 'Cloud or failed pass'; else if (k.id === 'truth' && !a.truth) na = 'Hidden'; else if (this.now && k.id === 'nbr' && sunlight((a.t % 1) * 24) < 0.2) na = 'No sunlight'; c.na.hidden = !na; c.na.textContent = na;
      if (!na) drawTile(c.cv, k, w, t, im, v, a.field, a, a.truth); const late = Math.floor(a.t) - Math.floor(t); c.sub.textContent = this.now || !im ? k.res : `${k.res}, ${fmtShort(im.day)}${late ? `, ${late} d old` : ''}`;
    }
    const big = TILES.find(k => k.id === this.big), im = big && this.last.ims.get(big.id); this.cap.replaceChildren(h('span', { class: 'syn' }, 'Synthetic'), this.now ? ' Every sensor placed above the scene at the time shown, without cloud. Real satellites pass at fixed hours, so most fires are never seen like this.' : ' The most recent image of each sensor. The mid-infrared, smoke and true-state panels show the present moment.');
    if (big) { const row = (l: string, css: string, r: string) => h('div', { class: 'ramp' }, h('span', null, l), h('i', { style: 'background:' + css }), h('span', null, r)); if (big.comp === 'temp' && im) { const q = tempScale(im); this.cap.append(row(q.lo.toFixed(0) + ' °C', tempCss(), q.hi.toFixed(0) + ' °C'), row('Hotter', tempCss(true), 'above 300 °C')); } else if (big.id === 'pm') this.cap.append(row('0', pmCss, '500 µg/m³ and more')); else if (big.id === 'truth') this.cap.append(h('div', { class: 'key' }, TRUTH.map(([l, c]) => h('span', null, h('i', { style: 'background:' + c }), l)))); else if (big.comp && RAMPS[big.comp]) { const q = RAMPS[big.comp]!; this.cap.append(row(String(q.lo), rampCss(big.comp), String(q.hi))); } }
  }
}
