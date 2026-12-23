import * as T from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RNG } from '../core/rng';
import type { Building } from '../landscape/layout';
import { COMMON } from './shaders';
/** Village houses, sheds, tube-well huts, water tank and straw stacks. aK: 0 plaster, 1 brick, 2 smooth (doors, tanks), 3 straw or dung, and grime strength. */
type G = T.BufferGeometry; type Col = string | T.Color;
const WALLS = ['#d9cbb0', '#e2ddd0', '#cfae94', '#b9cbc9', '#d8c39a', '#c9d3bd', '#cbb7b0', '#e6e0d2'];
const mark = (g: G, c: Col, kind: number, grime = 1): G => { const n = g.index ? g.toNonIndexed() : g, k = new T.Color(c), m = n.attributes.position.count, col = new Float32Array(m * 3), a = new Float32Array(m * 2); for (let i = 0; i < m; i++) { col.set([k.r, k.g, k.b], i * 3); a[i * 2] = kind; a[i * 2 + 1] = grime; } n.setAttribute('color', new T.BufferAttribute(col, 3)); n.setAttribute('aK', new T.BufferAttribute(a, 2)); n.deleteAttribute('uv'); return n; };
const box = (w: number, h: number, d: number, x: number, y: number, z: number) => { const g = new T.BoxGeometry(w, h, d); g.translate(x, y + h / 2, z); return g; };
function house(b: Building, r: RNG): G[] {
  const o: G[] = [], brick = b.tone * 7.3 % 1 > 0.72, col = brick ? '#9c5f44' : WALLS[r.int(0, 7)], k = brick ? 1 : 0, two = b.h > 5, H = two ? b.h / 2 : b.h, trim = brick ? '#a9a093' : r.chance(0.5) ? '#c9c2b2' : col, yard = b.yard ?? [b.w, 0, 1], f = -yard[2], slab = '#a8a092', roof = new T.Color('#9b9284').multiplyScalar(0.62 + 0.62 * b.tone);
  const floor = (w: number, d: number, x: number, z: number, y: number, h: number) => { o.push(mark(box(w, h, d, x, y, z), col, k)); o.push(mark(box(w + 0.3, 0.14, d + 0.3, x, y + h, z), slab, 0)); };
  const par = (w: number, d: number, x: number, z: number, y: number) => { const c = brick && r.chance(0.6) ? '#9c5f44' : trim, q = brick ? 1 : 0; for (const [pw, pd, px, pz] of [[w, 0.16, 0, d / 2 - 0.08], [w, 0.16, 0, -d / 2 + 0.08], [0.16, d, w / 2 - 0.08, 0], [0.16, d, -w / 2 + 0.08, 0]]) o.push(mark(box(pw, 0.75, pd, x + px, y, z + pz), c, q)); o.push(mark(box(w - 0.34, 0.03, d - 0.34, x, y + 0.02, z), roof, 0, 1.4)); };
  const open = (y: number, w: number, x0: number, z: number, side: number, door: boolean) => { const n = Math.max(2, Math.round(w / 3.2)); for (let i = 0; i < n; i++) { const x = x0 + (i + 0.5) / n * w - w / 2; if (door && i === (n >> 1)) { o.push(mark(box(1.25, 2.25, 0.1, x, y, z + side * 0.03), ['#4d6b5c', '#5a4636', '#3f5a74', '#7a3b30'][r.int(0, 3)], 2)); o.push(mark(box(1.6, 0.09, 0.75, x, y + 2.42, z + side * 0.37), slab, 0)); } else { o.push(mark(box(1.05, 1.15, 0.08, x, y + 1.0, z + side * 0.015), '#22282a', 2, 0.2)); for (const q of [-0.35, 0, 0.35]) o.push(mark(box(0.04, 1.15, 0.04, x + q, y + 1.0, z + side * 0.06), '#8b8578', 2)); o.push(mark(box(1.35, 0.08, 0.5, x, y + 2.25, z + side * 0.25), slab, 0)); } } };
  floor(b.w, b.d, 0, 0, 0, H); open(0, b.w, 0, f * b.d / 2, f, true); open(0, b.w, 0, -f * b.d / 2, -f, r.chance(0.5));
  let top = H + 0.14; if (two) { const w2 = b.w * r.range(0.5, 1), d2 = b.d * r.range(0.6, 1), x2 = (b.w - w2) / 2 * (r.chance(0.5) ? 1 : -1), z2 = f * -(b.d - d2) / 2; par(b.w, b.d, 0, 0, top); floor(w2, d2, x2, z2, top, H); open(top, w2, x2, z2 + f * d2 / 2, f, true); par(w2, d2, x2, z2, top + H + 0.14); top += H + 0.14; } else par(b.w, b.d, 0, 0, top);
  // Stair head, water tank and drying clothes on the roof.
  const mx = (r.chance(0.5) ? 1 : -1) * (b.w / 2 - 1.3); if (!two && r.chance(0.7)) { o.push(mark(box(2.1, 2.2, 2.4, mx, top, -f * (b.d / 2 - 1.5)), col, k)); o.push(mark(box(2.4, 0.12, 2.7, mx, top + 2.2, -f * (b.d / 2 - 1.5)), slab, 0)); }
  if (r.chance(0.65)) { const g = new T.CylinderGeometry(0.55, 0.6, 1.15, 14); g.translate(two ? 0 : -mx, (two ? H + 0.14 : top) + 0.65, two ? f * (b.d / 2 - 0.9) : f * (b.d / 2 - 1.4)); o.push(mark(g, r.chance(0.7) ? '#1f2022' : '#8fa9bd', 2, 0.4)); }
  // Yard wall with a gate, floor of beaten earth or brick.
  if (yard[1] > 3) { const yw = yard[0], yd = yard[1], z0 = yard[2] * (b.d / 2 + yd / 2), hh = r.range(1.5, 2.1), wc = brick ? '#9c5f44' : r.chance(0.5) ? '#9c5f44' : trim, wk = wc === '#9c5f44' ? 1 : 0; for (const s of [-1, 1]) o.push(mark(box(0.2, hh, yd, s * (yw / 2 - 0.1), 0, z0), wc, wk)); o.push(mark(box(yw, hh, 0.2, 0, 0, z0 + yard[2] * (yd / 2 - 0.1)), wc, wk)); o.push(mark(box(yw - 0.4, 0.03, yd - 0.2, 0, 0.02, z0), r.chance(0.35) ? '#94604a' : '#a28c6c', r.chance(0.35) ? 1 : 0, 1.5));
    for (let i = r.int(0, 3); i > 0; i--) { const g = new T.ConeGeometry(r.range(0.5, 0.8), r.range(0.8, 1.3), 9); g.translate(r.range(-yw / 3, yw / 3), 0.5, z0 + r.range(-yd / 4, yd / 4)); o.push(mark(g, r.chance(0.6) ? '#5d4a34' : '#b39a62', 3)); } }
  return o;
}
export function buildings(list: Building[], theta: number, P: (p: [number, number]) => [number, number]): { mesh: T.BufferGeometry; mat: T.Material } | null {
  const parts: G[] = [];
  list.forEach((b, i) => {
    const r = new RNG(900 + i * 31), o: G[] = []; const [x, z] = P([b.x, b.y]);
    if (b.kind === 'house') o.push(...house(b, r));
    else if (b.kind === 'shed') { const brick = r.chance(0.6); for (const s of [-1, 1]) o.push(mark(box(0.2, 2.1, b.d, s * (b.w / 2 - 0.1), 0, 0), '#9c5f44', brick ? 1 : 0)); o.push(mark(box(b.w, 2.1, 0.2, 0, 0, b.d / 2 - 0.1), '#9c5f44', brick ? 1 : 0)); const g = new T.BoxGeometry(b.w + 0.5, 0.07, b.d + 0.6); g.rotateX(0.10); g.translate(0, 2.32, 0); o.push(mark(g, r.chance(0.5) ? '#8a8f90' : '#8d7a55', r.chance(0.5) ? 2 : 3)); o.push(mark(box(b.w - 0.6, 0.55, 0.6, 0, 0, b.d / 2 - 0.6), '#a49a8a', 0)); }
    else if (b.kind === 'hut') { const c = b.tone > 0.5 ? '#9c5f44' : '#cfc3ab'; o.push(mark(box(b.w, 2.7, b.d, 0, 0, 0), c, b.tone > 0.5 ? 1 : 0), mark(box(b.w + 0.4, 0.13, b.d + 0.4, 0, 2.7, 0), '#a39b8c', 0, 1.4), mark(box(0.95, 1.95, 0.08, 0, 0, b.d / 2 + 0.02), '#46606e', 2)); const g = new T.CylinderGeometry(0.09, 0.09, 1.8, 10); g.rotateZ(1.57); g.translate(b.w / 2 + 0.8, 0.95, 0.6); o.push(mark(g, '#4a5a6a', 2)); for (const [w, d, dx, dz] of [[2.4, 0.18, 0, 0.8], [2.4, 0.18, 0, -0.8], [0.18, 1.78, 1.2, 0], [0.18, 1.78, -1.2, 0]]) o.push(mark(box(w, 0.75, d, b.w / 2 + 2 + dx, 0, 0.6 + dz), '#a8a296', 0)); o.push(mark(box(2.2, 0.55, 1.5, b.w / 2 + 2, 0, 0.6), '#4d5a50', 2, 0)); }
    else if (b.kind === 'tank') { for (const [a, c] of [[-2, -2], [2, -2], [2, 2], [-2, 2]]) o.push(mark(box(0.42, 13, 0.42, a, 0, c), '#bdb7aa', 0)); for (const y of [4, 8]) for (const q of [-2, 2]) { o.push(mark(box(4, 0.3, 0.3, 0, y, q), '#bdb7aa', 0)); o.push(mark(box(0.3, 0.3, 4, q, y, 0), '#bdb7aa', 0)); } const pr = [[0.1, 12.6], [3.4, 12.9], [3.8, 13.6], [3.8, 16.2], [3.5, 16.7], [0.1, 17.4]].map(q => new T.Vector2(q[0], q[1])), g = new T.LatheGeometry(pr, 28); o.push(mark(g, '#cfd0c8', 0, 1.3)); }
    else { const R = Math.min(b.w, b.d) / 2, pr = [[R * 0.92, 0], [R, b.h * 0.42], [R * 0.80, b.h * 0.66], [R * 0.3, b.h * 0.94], [0.05, b.h]].map(q => new T.Vector2(q[0], q[1])), g = new T.LatheGeometry(pr, 18); o.push(mark(g, b.tone > 0.35 ? '#a98f5c' : '#6b563c', 3)); }
    for (const g of o) { g.rotateY(-theta); g.translate(x, 0, z); parts.push(g); }
  });
  if (!parts.length) return null;
  const mat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 });
  mat.onBeforeCompile = s => {
    s.vertexShader = 'attribute vec2 aK; varying vec2 vK2; varying vec3 vP3; varying vec3 vN3;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvK2=aK; vP3=position; vN3=normal;');
    s.fragmentShader = `varying vec2 vK2; varying vec3 vP3; varying vec3 vN3;\n${COMMON}\n` + s.fragmentShader.replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
{ vec3 p=vP3; float ct=${Math.cos(theta).toFixed(5)},st=${Math.sin(theta).toFixed(5)}; vec2 h=abs(vN3.x*ct+vN3.z*st)>.7?vec2(-p.x*st+p.z*ct,p.y):vec2(p.x*ct+p.z*st,p.y); if(abs(vN3.y)>.6) h=vec2(p.x*ct+p.z*st,-p.x*st+p.z*ct); float px=length(fwidth(h)); vec3 c=diffuseColor.rgb;
 if(vK2.x>.5&&vK2.x<1.5){ float row=floor(h.y/.082); vec2 b=vec2(h.x/.235+mod(row,2.)*.5,h.y/.082); vec2 f=fract(b); float d=1.-smoothstep(.01,.045,px); float mortar=1.-smoothstep(.0,.10,min(min(f.x,1.-f.x)*2.6,min(f.y,1.-f.y))); float v=h21(floor(b)); c*=mix(1.,.72+.5*v,d); c=mix(c,vec3(.36,.32,.27),mortar*d*.75); }
 if(vK2.x>2.5){ float fi=vn(vec2(h.x*7.+vn(h*3.)*3.,h.y*55.)); c*=.62+.72*fi; }
 float g=vK2.y; float streak=vn(vec2(h.x*3.1,h.y*.35))*.6+vn(vec2(h.x*11.,h.y*.8))*.4; float wall=1.-smoothstep(.4,.7,abs(vN3.y)); float blot=fb(h*.55+3.); c*=1.-g*(wall*smoothstep(.45,.9,streak)*.34+(blot-.35)*.42); c=mix(c,vec3(.33,.25,.17),g*wall*(.55*(1.-smoothstep(.0,.9,p.y+.35*vn(h*2.))))); c*=mix(.62,1.,smoothstep(0.,.55,p.y+(1.-wall)*1.)); if(vK2.x<.5&&wall<.5) c*=.80+.4*fb(h*2.3);
 diffuseColor.rgb=c; }`);
  };
  mat.customProgramCacheKey = () => 'bld' + theta.toFixed(4);
  return { mesh: mergeGeometries(parts)!, mat };
}
