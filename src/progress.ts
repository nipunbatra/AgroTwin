import './style.css';
import './progress.css';
import changelog from '../CHANGELOG.md?raw';
import quality from './data/quality.json';
import { h } from './ui/dom';

type Stat = Record<string, number>;
interface Entry { version: string; image: Stat; views: Record<string, Stat>; satellite: Stat; geometry: Stat; download: number; tests: { passed: number; of: number }; speed?: Record<string, number>; inference?: { right: number; wrong: number; open: number } }
const q = quality as unknown as { versions: Entry[]; views: [string, string][]; satellites: [string, string][]; photographs: Record<string, number[]> & { n: number }; sentinel: Record<string, number[]> & { n: number } };
const V = q.versions, now = V[V.length - 1], first = V[0], all = [...q.views, ...q.satellites], page = document.getElementById('page')!, src = (v: string, k: string) => `./quality/${v}/${k}.webp`, short = (v: string) => v.replace(/\.0$/, '');
const closed = (e: Entry, k: 'image' | 'satellite') => Math.max(0, Math.min(1, (first[k].distance - e[k].distance) / (first[k].distance - 1)));

let view = 'rice', left = V[Math.max(0, V.length - 2)].version, right = now.version; const redraw: (() => void)[] = [], go = () => redraw.forEach(f => f());
// Scales: from the first version to a typical real image.
const scale = (k: 'image' | 'satellite', title: string, goal: string) => {
  const box = h('div', { class: 'sc' }), draw = () => box.replaceChildren(h('div', { class: 'tr' }), h('div', { class: 'fi', style: `width:${closed(now, k) * 100}%` }), ...V.map(v => h('button', { type: 'button', style: `left:${closed(v, k) * 100}%`, 'aria-pressed': String(v.version === right), onclick: () => { right = v.version; go(); } }, h('div', null, short(v.version)), h('span', null, v[k].distance.toFixed(2)))), h('div', { class: 'goal' }, h('div', null, goal), '1.00'));
  redraw.push(draw); return h('div', null, h('h3', null, h('span', null, title), h('b', null, `${Math.round(closed(now, k) * 100)}%`)), box);
};
// One picture, all versions.
const A = h('img', { class: 'a', alt: '' }), B = h('img', { alt: '' }), la = h('span', { class: 'l' }), lb = h('span', { class: 'l r' }), shot = h('div', { class: 'shot', style: '--at:50%' }, B, A, h('i'), la, lb, h('input', { type: 'range', min: 0, max: 100, step: 0.5, value: 50, 'aria-label': 'Divider between the two versions', oninput: (e: Event) => shot.style.setProperty('--at', (e.target as HTMLInputElement).value + '%') }));
const tabs = h('div', { class: 'vt' }), pick = (label: string, get: () => string, set: (v: string) => void) => { const s = h('div', { class: 'seg', role: 'group', 'aria-label': label }); redraw.push(() => s.replaceChildren(...V.map(v => h('button', { type: 'button', 'aria-pressed': String(v.version === get()), onclick: () => { set(v.version); go(); } }, short(v.version))))); return h('div', { class: 'row', style: 'align-items:center' }, h('span', { class: 'mut' }, label), s); };
const strip = h('div', { class: 'strip' });
redraw.push(() => {
  const t = all.find(v => v[0] === view)![1], pix = view.startsWith('sat'); A.src = src(left, view); B.src = src(right, view); A.alt = `${t}, version ${short(left)}`; B.alt = `${t}, version ${short(right)}`; for (const m of [A, B]) m.classList.toggle('pix', pix); la.textContent = short(left); lb.textContent = short(right);
  tabs.replaceChildren(...all.map(([k, n]) => h('button', { type: 'button', 'aria-pressed': String(k === view), onclick: () => { view = k; go(); } }, n)));
  strip.replaceChildren(...V.map(v => h('figure', null, h('img', { src: src(v.version, view), alt: `${t}, version ${short(v.version)}`, loading: 'lazy' }), h('figcaption', null, h('b', null, short(v.version)), v.views[view] ? `, distance ${v.views[view].distance.toFixed(2)}` : ''))));
});
// Table.
const typ = (r: Record<string, number[]>, k: string, d = 0, u = '') => [`${r[k][0].toFixed(d)} to ${r[k][2].toFixed(d)}${u}`, `typical ${r[k][1].toFixed(d)}${u}`], dist = (e: Entry) => Object.values(e.views).map(v => v.distance), mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
type Row = [string, string, (e: Entry) => string, string[]?]; const rows: (string | Row)[] = [
  'Ground and drone views, median of ten',
  ['Distance from photographs', 'Main measure. 1 is a typical photograph; lower is better.', e => e.image.distance.toFixed(2), typ(q.photographs, 'distance', 1)], ['Average of the ten views', '', e => mean(dist(e)).toFixed(2)], ['Worst view', '', e => Math.max(...dist(e)).toFixed(2)],
  ['Contrast', 'Standard deviation of brightness, 0 to 255.', e => e.image.contrast.toFixed(0), typ(q.photographs, 'contrast')], ['Plain areas', 'Share of the image with almost no texture.', e => e.image.flat.toFixed(0) + '%', typ(q.photographs, 'flat', 0, '%')], ['Balance of coarse and fine detail', 'Slope of the amplitude spectrum. Low values mean too much fine grain.', e => e.image.slope.toFixed(2), typ(q.photographs, 'slope', 1)], ['Colourfulness', '', e => e.image.colour.toFixed(0), typ(q.photographs, 'colour')],
  'Synthetic Sentinel-2 images, median of twelve dates',
  ['Distance from real farmland', 'Main measure. 1 is a typical patch of a real Sentinel-2 scene.', e => e.satellite.distance.toFixed(2), typ(q.sentinel, 'distance', 1)], ['Worst date', '', e => e.satellite.worst.toFixed(2)], ['Contrast between fields', 'Spread of red reflectance.', e => e.satellite.spread.toFixed(0) + '%', typ(q.sentinel, 'spread', 0, '%')], ['Variation inside fields', '', e => e.satellite.inner.toFixed(1) + '%', typ(q.sentinel, 'inner', 1, '%')], ['Strength of edges', '', e => e.satellite.edges.toFixed(0) + '%', typ(q.sentinel, 'edges', 0, '%')], ['Grain', 'Finest detail relative to the whole. High values mean too much noise.', e => e.satellite.grain.toFixed(2), typ(q.sentinel, 'grain', 2)],
  'Cost and correctness',
  ['Triangles in the scene', '', e => (e.geometry.triangles / 1e6).toFixed(1) + ' M'], ['Frames per second, drone view', 'Chrome on one laptop. 60 is the maximum.', e => e.speed?.drone ? e.speed.drone.toFixed(0) : 'not measured'], ['Frames per second, eye level', '', e => e.speed?.ground ? e.speed.ground.toFixed(0) : 'not measured'], ['Download', '', e => e.download.toFixed(1) + ' MB'],
  ['Event inference on held-out fields', 'Right, wrong and not identifiable, of 60, all sensors.', e => e.inference ? `${e.inference.right} / ${e.inference.wrong} / ${e.inference.open}` : 'not measured'], ['Automated tests passed', '', e => `${e.tests.passed} of ${e.tests.of}`] ];
const late = [...V].reverse(), table = h('table', null, h('thead', null, h('tr', null, h('th', null, 'Measure'), late.map(v => h('th', null, short(v.version))), h('th', null, 'Real images'))), h('tbody', null, rows.map(r => typeof r === 'string' ? h('tr', null, h('th', { colspan: V.length + 2 }, r)) : h('tr', null, h('td', null, r[0], r[1] ? h('small', null, r[1]) : ''), late.map(v => h('td', { class: v === now ? 'now' : '' }, r[2](v))), h('td', null, r[3] ? [r[3][0], h('small', null, r[3][1])] : '')))));
// Distance by view.
const tone = (i: number) => i === V.length - 1 ? 'var(--fire)' : `color-mix(in srgb,var(--ink) ${Math.round(30 + 40 * (V.length > 2 ? i / (V.length - 2) : 1))}%,var(--bg))`, holder = h('div');
const chart = () => {
  const W = Math.min(1168, page.clientWidth - 32), L = W < 600 ? 150 : 230, R = 14, rh = 34, H = q.views.length * rh, top = Math.ceil(Math.max(...V.flatMap(dist)) * 2) / 2, X = (v: number) => L + v / top * (W - L - R), s = (t: string, a: Record<string, string | number>, c = '', tip = '') => { const o = document.createElementNS('http://www.w3.org/2000/svg', t); for (const k in a) o.setAttribute(k, String(a[k])); if (c) o.textContent = c; if (tip) { const e = document.createElementNS('http://www.w3.org/2000/svg', 'title'); e.textContent = tip; o.append(e); } return o; };
  const g = s('svg', { viewBox: `0 0 ${W} ${H + 46}`, class: 'dots', role: 'img', 'aria-label': 'Distance from photographs for each view and version' }), P = q.photographs.distance; g.append(s('rect', { x: X(P[0]), y: 0, width: X(P[2]) - X(P[0]), height: H, fill: 'var(--pane)' })); for (let v = 0; v <= top; v += 0.5) g.append(s('line', { x1: X(v), x2: X(v), y1: 0, y2: H, stroke: 'var(--rule)' }), s('text', { x: X(v), y: H + 18, 'text-anchor': 'middle', 'font-size': 13, fill: 'var(--mut)' }, v.toFixed(1))); g.append(s('text', { x: X(top), y: H + 40, 'text-anchor': 'end', 'font-size': 13, fill: 'var(--mut)' }, 'Distance from photographs, lower is better'));
  q.views.forEach(([k, t], i) => { const y = (i + 0.5) * rh; g.append(s('text', { x: 0, y: y + 5, 'font-size': W < 600 ? 12 : 15, fill: 'var(--ink)' }, W < 600 ? t.split(',')[0].slice(0, 22) : t)); V.forEach((v, j) => g.append(s('circle', { cx: X(v.views[k].distance), cy: y, r: j === V.length - 1 ? 7 : 5, fill: tone(j), stroke: 'var(--bg)', 'stroke-width': 2 }, '', `${t}, version ${short(v.version)}: ${v.views[k].distance.toFixed(2)}`))); }); return g;
};
// Changelog.
const rich = (t: string): (Node | string)[] => t.split(/(`[^`]+`)/).map(p => p[0] === '`' ? h('code', null, p.slice(1, -1)) : p);
const log = changelog.split(/^## /m).slice(1).map(b => { const [head, ...rest] = b.split('\n'), m = head.match(/^(\S+) \((.+)\)/)!, out: HTMLElement[] = []; let ul: HTMLElement | null = null; for (const l of rest) { if (l.startsWith('### ')) { out.push(h('h3', null, l.slice(4))); ul = null; } else if (l.startsWith('- ')) { if (!ul) out.push(ul = h('ul')); ul.append(h('li', null, rich(l.slice(2)))); } else if (l.trim()) { out.push(h('p', null, rich(l))); ul = null; } } return h('section', { class: 'rel', id: 'v' + m[1] }, h('div', null, h('h3', null, short(m[1])), h('time', { datetime: m[2] }, m[2])), h('div', null, out)); });

page.append(
  h('h2', null, `Version ${short(now.version)} closes ${Math.round(closed(now, 'image') * 100)}% of the gap to photographs`),
  h('p', null, `Each version is measured on the same views. The scales run from version ${short(first.version)} to a typical real image. Select a version to see it below.`),
  h('div', { class: 'scales' }, scale('image', `Ground and drone views, compared with ${q.photographs.n} photographs`, 'Typical photograph'), scale('satellite', 'Synthetic Sentinel-2, compared with a real scene', 'Typical real patch')),
  h('h2', null, 'The same view in every version'), tabs, shot, h('div', { class: 'vb' }, pick('Left', () => left, v => { left = v; }), pick('Right', () => right, v => { right = v; })), strip,
  h('h2', null, 'Measurements'), h('div', { class: 'wide' }, table),
  h('h2', null, 'Which views need the most work'), h('p', null, 'Each dot is one version of one view. The shaded band holds nine in ten photographs.'), h('div', { class: 'key' }, V.map((v, i) => h('span', null, h('i', { style: `background:${tone(i)}` }), short(v.version))), h('span', null, h('i', { class: 'bd' }), 'Photographs')), holder,
  h('h2', null, 'What the numbers can and cannot say'),
  h('p', null, 'Forty-six statistics of each render, such as local contrast, colour and texture at several scales, are compared with those of the 500 images of the Berkeley Segmentation Dataset. The distance finds grain, blur and flat colour. It cannot tell whether a field is farmed correctly, and the photographs show ordinary outdoor scenes, not Punjab.'),
  h('p', null, `The satellite distance uses thirty-one statistics of 10 m reflectance: contrast between and inside fields, sharpness of edges, spatial correlation and how the bands vary together. The reference is one real Sentinel-2 scene of farmland on the Austrian-German border on two dates, cut into ${q.sentinel.n} overlapping patches. Its fields, crops and seasons differ from Punjab, so 1.00 is a direction, not a target to hit exactly. Real tiles of Punjab should replace it.`),
  h('p', null, 'The method follows ', h('a', { href: 'https://nipunbatra.github.io/OpenKiln/progress.html' }, 'OpenKiln'), '. The code is in ', h('a', { href: 'https://github.com/nipunbatra/AgroTwin/tree/main/scripts/quality' }, 'scripts/quality'), '. A version cannot pass the tests until it has a changelog entry and has been measured.'),
  h('h2', null, 'Changelog'), ...log);
redraw.push(() => {}); go(); const draw = () => holder.replaceChildren(chart()); draw(); addEventListener('resize', draw);
