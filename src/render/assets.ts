import * as T from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { COMMON } from './shaders';
import { RNG } from '../core/rng';
import { Worker } from './people';
/** Procedural assets. Vertex colours carry the paint so that each machine is a single draw call. */
type G = T.BufferGeometry;
export function paint(g: G, c: number | string, jitter = 0): G { const n = g.index ? g.toNonIndexed() : g, k = new T.Color(c), a = new Float32Array(n.attributes.position.count * 3); for (let i = 0; i < a.length; i += 3) { const j = 1 + (jitter ? (((i * 7919) % 97) / 97 - 0.5) * jitter : 0); a[i] = k.r * j; a[i + 1] = k.g * j; a[i + 2] = k.b * j; } n.setAttribute('color', new T.BufferAttribute(a, 3)); if (n.attributes.uv) n.deleteAttribute('uv'); return n; }
const box = (w: number, h: number, d: number, x: number, y: number, z: number, c: string, rx = 0, rz = 0): G => { const m = Math.min(w, h, d), g = m > 0.055 && w * h * d > 0.004 ? new RoundedBoxGeometry(w, h, d, m > 0.3 ? 3 : 1, Math.min(m * 0.32, 0.11)) : new T.BoxGeometry(w, h, d); if (rx) g.rotateX(rx); if (rz) g.rotateZ(rz); g.translate(x, y, z); return paint(g, c); };
const cyl = (r: number, l: number, x: number, y: number, z: number, c: string, axis: 'x' | 'y' | 'z' = 'y', r2 = r, seg = 18): G => { const g = new T.CylinderGeometry(r2, r, l, seg); if (axis === 'x') g.rotateZ(Math.PI / 2); if (axis === 'z') g.rotateX(Math.PI / 2); g.translate(x, y, z); return paint(g, c); };
const wheel = (r: number, w: number, x: number, z: number, hub: string): G[] => { const o = [cyl(r, w, x, r, z, '#17171a', 'x', r, 26), cyl(r * 0.56, w * 1.06, x, r, z, hub, 'x', r * 0.56, 16), cyl(r * 0.16, w * 1.2, x, r, z, '#3a3a3a', 'x')]; const n = Math.round(r * 24); for (let i = 0; i < n; i++) { const a = i / n * 6.2832, g = new T.BoxGeometry(w * 1.02, 0.055, r * 0.11); g.rotateX(-a); g.translate(x, r + Math.cos(a) * r * 1.01, z + Math.sin(a) * r * 1.01); o.push(paint(g, '#101012')); } return o; };
/** Forward is +z. */
function tractorParts(c = '#b3261c'): G[] {
  const o: G[] = [...wheel(0.78, 0.42, 0.78, -0.55, '#d9d4c4'), ...wheel(0.78, 0.42, -0.78, -0.55, '#d9d4c4'), ...wheel(0.42, 0.24, 0.66, 1.45, '#d9d4c4'), ...wheel(0.42, 0.24, -0.66, 1.45, '#d9d4c4')];
  o.push(box(0.62, 0.55, 1.55, 0, 1.12, 1.05, c), box(0.66, 0.08, 1.6, 0, 1.42, 1.05, c), box(0.5, 0.42, 0.06, 0, 1.1, 1.85, '#1b1b1b'), box(0.42, 0.4, 1.5, 0, 0.78, 0.9, '#2c2c2e'), box(0.55, 0.5, 1.0, 0, 0.85, -0.35, '#2c2c2e'));
  for (const s of [-1, 1]) { o.push(box(0.36, 0.07, 1.05, s * 0.78, 1.63, -0.55, c), box(0.36, 0.42, 0.07, s * 0.78, 1.42, -1.05, c), box(0.36, 0.34, 0.07, s * 0.78, 1.48, 0.0, c, -0.5), box(0.05, 1.25, 0.05, s * 0.5, 2.12, -0.95, '#222'), box(0.05, 1.25, 0.05, s * 0.5, 2.12, 0.15, '#222'), box(0.12, 0.1, 0.05, s * 0.2, 1.28, 1.88, '#f5f0d8')); }
  o.push(box(1.25, 0.07, 1.45, 0, 2.76, -0.4, '#d8c9a0'), box(0.5, 0.12, 0.45, 0, 1.38, -0.55, '#1c1c1c'), box(0.5, 0.45, 0.08, 0, 1.62, -0.8, '#1c1c1c'), cyl(0.035, 0.75, 0.22, 1.8, 1.35, '#111'), cyl(0.19, 0.03, 0, 1.68, 0.02, '#111', 'z'), box(1.3, 0.14, 0.12, 0, 0.5, 1.45, '#333'));
  // operator
  o.push(box(0.34, 0.5, 0.24, 0, 1.72, -0.55, '#dfe3e6'), cyl(0.11, 0.24, 0, 2.1, -0.53, '#6d4a34'), cyl(0.15, 0.16, 0, 2.24, -0.55, '#c98a1b', 'y', 0.12), box(0.1, 0.1, 0.42, 0.18, 1.74, -0.35, '#dfe3e6'), box(0.1, 0.1, 0.42, -0.18, 1.74, -0.35, '#dfe3e6'));
  return o;
}
const hitch = (z = -1.4): G[] => [box(0.08, 0.08, 0.8, 0.3, 0.72, z, '#333', 0.15), box(0.08, 0.08, 0.8, -0.3, 0.72, z, '#333', 0.15), box(0.06, 0.06, 0.9, 0, 1.05, z, '#333', -0.1)];
const frame = (w: number, z: number, y: number, c: string): G[] => [box(w, 0.09, 0.09, 0, y, z, c), box(w, 0.09, 0.09, 0, y, z - 0.75, c), box(0.09, 0.09, 0.8, w / 2, y, z - 0.37, c), box(0.09, 0.09, 0.8, -w / 2, y, z - 0.37, c), box(0.08, 0.75, 0.08, 0, y + 0.35, z, c)];
function implement(k: string): G[] {
  const o: G[] = hitch(), z = -1.85, blue = '#1f4e8c', yel = '#d9a514', org = '#c5501b', grn = '#2f6b34';
  const seedbox = (w: number, c: string) => [box(w, 0.5, 0.5, 0, 1.25, z - 0.4, c), box(w, 0.06, 0.62, 0, 1.53, z - 0.4, c), ...Array.from({ length: 9 }, (_, i) => cyl(0.022, 0.75, -w / 2 + 0.12 + i * (w - 0.24) / 8, 0.7, z - 0.55, '#444'))];
  switch (k) {
    case 'plough': o.push(...frame(1.7, z, 0.85, org)); for (let i = 0; i < 3; i++) o.push(box(0.08, 0.7, 0.1, -0.55 + i * 0.55, 0.5, z - 0.1 - i * 0.35, '#333'), box(0.42, 0.42, 0.06, -0.42 + i * 0.55, 0.2, z - 0.2 - i * 0.35, '#8a8d90', 0.35, 0.3)); break;
    case 'disc': o.push(...frame(2.2, z, 0.8, blue)); for (const r of [0, 1]) for (let i = 0; i < 9; i++) { const g = new T.CylinderGeometry(0.29, 0.29, 0.03, 16); g.rotateZ(Math.PI / 2); g.rotateY((r ? 1 : -1) * 0.32); g.translate(-1.05 + i * 0.26, 0.28, z - r * 0.75); o.push(paint(g, '#8a8d90')); } break;
    case 'cultivator': o.push(...frame(2.2, z, 0.78, blue)); for (let i = 0; i < 9; i++) o.push(box(0.05, 0.62, 0.05, -1.05 + i * 0.26, 0.48, z - (i % 2) * 0.75, '#333', 0.2), box(0.1, 0.16, 0.05, -1.05 + i * 0.26, 0.14, z + 0.06 - (i % 2) * 0.75, '#999')); break;
    case 'rotavator': case 'puddler': case 'mulcher': o.push(...frame(2.0, z, 0.95, k === 'mulcher' ? grn : org), box(2.1, 0.38, 0.75, 0, 0.62, z - 0.35, k === 'mulcher' ? grn : org), box(2.1, 0.5, 0.06, 0, 0.36, z - 0.78, '#2a2a2a', 0.25), cyl(0.2, 2.0, 0, 0.24, z - 0.35, '#555', 'x')); break;
    case 'plank': o.push(box(2.6, 0.16, 0.34, 0, 0.12, z - 0.5, '#6b4f33'), box(0.03, 0.03, 1, 0.6, 0.35, z, '#333', 0.4), box(0.03, 0.03, 1, -0.6, 0.35, z, '#333', 0.4)); break;
    case 'leveller': o.push(box(2.2, 0.6, 0.12, 0, 0.42, z - 0.8, yel, -0.15), box(0.1, 0.4, 1, 1.05, 0.4, z - 0.4, yel), box(0.1, 0.4, 1, -1.05, 0.4, z - 0.4, yel), box(0.12, 0.12, 1.5, 0, 0.7, z - 0.2, '#333'), cyl(0.04, 2.4, 0, 1.9, z - 0.8, '#ddd'), cyl(0.12, 0.2, 0, 3.15, z - 0.8, '#c22'), ...wheel(0.32, 0.16, 0.5, z - 1.3, '#aaa'), ...wheel(0.32, 0.16, -0.5, z - 1.3, '#aaa')); break;
    case 'drill': o.push(...frame(2.1, z, 0.75, grn), ...seedbox(2.0, '#c22f24')); for (let i = 0; i < 9; i++) o.push(box(0.04, 0.5, 0.05, -0.95 + i * 0.235, 0.32, z - 0.7, '#555')); o.push(...wheel(0.3, 0.1, 1.2, z - 0.2, '#ccc')); break;
    case 'happyseeder': case 'superseeder': o.push(...frame(2.2, z, 0.95, k[0] === 'h' ? '#c22f24' : blue), box(2.25, 0.45, 0.8, 0, 0.55, z - 0.25, k[0] === 'h' ? '#c22f24' : blue), ...seedbox(2.1, yel).map(g => { g.translate(0, 0.12, -0.35); return g; }), box(2.2, 0.5, 0.05, 0, 0.35, z - 0.72, '#222', 0.2)); for (let i = 0; i < 9; i++) o.push(box(0.05, 0.6, 0.06, -1 + i * 0.25, 0.32, z - 1.15, '#666')); o.push(cyl(0.22, 2.1, 0, 0.22, z - 1.5, '#444', 'x')); break;
    case 'baler': o.push(box(1.5, 1.0, 1.9, 0, 0.95, z - 1.2, '#b8322a'), box(1.7, 0.3, 0.7, 0, 0.35, z - 0.2, '#e0b21b'), cyl(0.28, 1.6, 0, 0.34, z - 0.05, '#555', 'x'), box(0.6, 0.45, 0.9, 0, 0.7, z - 2.5, '#777'), ...wheel(0.42, 0.24, 0.9, z - 1.5, '#ddd'), ...wheel(0.42, 0.24, -0.9, z - 1.5, '#ddd')); break;
    case 'trolley': o.push(box(1.9, 0.1, 3.4, 0, 0.95, z - 2, '#3b6ea5'), box(0.06, 0.65, 3.4, 0.95, 1.3, z - 2, '#3b6ea5'), box(0.06, 0.65, 3.4, -0.95, 1.3, z - 2, '#3b6ea5'), box(1.9, 0.65, 0.06, 0, 1.3, z - 0.3, '#c9a227'), ...wheel(0.45, 0.24, 0.8, z - 2.3, '#ddd'), ...wheel(0.45, 0.24, -0.8, z - 2.3, '#ddd')); for (let i = 0; i < 9; i++) o.push(box(0.85, 0.42, 0.5, (i % 2 ? 0.45 : -0.45), 1.25 + ((i / 6) | 0) * 0.43, z - 0.8 - ((i % 6) >> 1) * 0.95, '#c9ab66')); break;
  }
  return o;
}
function combineParts(): G[] {
  const c = '#c9971a', g2 = '#2c5e33', o: G[] = [...wheel(0.82, 0.5, 1.05, 0.7, '#d8d2bf'), ...wheel(0.82, 0.5, -1.05, 0.7, '#d8d2bf'), ...wheel(0.48, 0.3, 0.9, -2.4, '#d8d2bf'), ...wheel(0.48, 0.3, -0.9, -2.4, '#d8d2bf')];
  o.push(box(1.7, 1.55, 4.3, 0, 1.95, -1.1, c), box(1.75, 0.22, 4.35, 0, 1.35, -1.1, g2), box(1.5, 0.75, 1.5, 0, 3.05, -1.0, g2), box(1.6, 1.1, 0.8, 0, 1.75, -3.55, c, 0.25), box(1.3, 0.1, 1.2, 0, 1.75, 1.35, '#333'), box(0.5, 0.5, 0.5, 0.0, 2.0, 1.2, '#1c1c1c'), cyl(0.12, 3.4, 1.25, 3.0, -0.6, c, 'z'), box(1.0, 0.5, 2.0, 0, 1.05, 1.9, c, 0.45));
  for (const s of [-1, 1]) for (const z of [0.85, 1.9]) o.push(box(0.05, 1.5, 0.05, s * 0.65, 2.5, z, '#222')); o.push(box(1.5, 0.07, 1.35, 0, 3.28, 1.4, '#ddd6c0'));
  o.push(box(4.2, 0.6, 0.12, 0, 0.65, 2.75, c), box(4.2, 0.08, 1.0, 0, 0.32, 3.2, '#444'), box(0.08, 0.6, 1.2, 2.1, 0.6, 3.2, c), box(0.08, 0.6, 1.2, -2.1, 0.6, 3.2, c), cyl(0.2, 4.1, 0, 0.55, 3.05, '#777', 'x'));
  for (let i = 0; i < 6; i++) { const a = i / 6 * 6.2832; o.push(box(4.1, 0.05, 0.05, 0, 1.15 + Math.sin(a) * 0.52, 3.6 + Math.cos(a) * 0.52, '#c22f24')); } for (const x of [-2, 0, 2]) o.push(cyl(0.5, 0.04, x, 1.15, 3.6, '#a33', 'x', 0.5, 6));
  o.push(box(0.34, 0.5, 0.24, 0, 2.35, 1.2, '#cfd8dc'), cyl(0.11, 0.24, 0, 2.72, 1.22, '#6d4a34'), cyl(0.15, 0.16, 0, 2.86, 1.2, '#b3261c')); return o;
}
/** Painted steel with dust that thickens towards the ground and settles on upper faces. */
export const paintMat = () => { const m = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.05 }); m.onBeforeCompile = s => { s.vertexShader = 'varying vec3 vQ; varying vec3 vM;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvQ=position; vM=normal;'); s.fragmentShader = 'varying vec3 vQ; varying vec3 vM; float gD;\n' + COMMON + s.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n{ vec3 a=abs(vM); vec2 h=a.x>a.z?vQ.zy:vQ.xy; if(a.y>.7) h=vQ.xz; float n=fb(h*2.3)*.6+vn(h*9.)*.4; gD=clamp((1.-smoothstep(.2,2.1,vQ.y))*.62+smoothstep(.5,1.,vM.y)*.42,0.,1.)*smoothstep(.18,.75,n+.14); diffuseColor.rgb=mix(diffuseColor.rgb*(.80+.3*n),vec3(.34,.265,.175),gD); diffuseColor.rgb*=mix(.55,1.,smoothstep(.0,.9,vQ.y+.25*max(vM.y,0.))); }').replace('#include <roughnessmap_fragment>', 'float roughnessFactor=mix(roughness,1.,gD);'); }; m.customProgramCacheKey = () => 'paint'; return m; };
export function machine(kind: string): T.Mesh { const g = mergeGeometries(kind === 'combine' ? combineParts() : [...tractorParts(kind.length % 2 ? '#b3261c' : '#1f5fa8'), ...implement(kind)])!; g.computeBoundingSphere(); const m = new T.Mesh(g, paintMat()); m.castShadow = true; m.receiveShadow = true; return m; }
/** Field workers bent forward, for transplanting and manual harvest. */
export function crew(n: number, seed: number): T.Group {
  const r = new RNG(seed), g = new T.Group(), top = ['#a8574a', '#d8d2c2', '#5d7f95', '#b98a45', '#7a6286', '#6d8a6a'], low = ['#cfc8b8', '#6b6156', '#59636b', '#8a5a66'], wrap = ['#c9b27a', '#b8433a', '#e4dfd2', '#4f7f86'];
  for (let i = 0; i < n; i++) { const w = new Worker(r.int(0, 2) as 0 | 1 | 2, { top: top[r.int(0, 5)], lower: low[r.int(0, 3)], wrap: wrap[r.int(0, 3)] }, 'none', r.int(0, 3)); w.bend(r.range(0, 6.3), r.range(-0.15, 0.2)); w.group.position.set((i - (n - 1) / 2) * 1.35 + r.range(-0.35, 0.35), 0, r.range(-0.8, 0.8)); w.group.rotation.y = r.range(-0.5, 0.5); g.add(w.group); } return g;
}

const V3 = (x: number, y: number, z: number) => new T.Vector3(x, y, z);
/** Leaf-cluster cards gathered into boughs. Normals follow the bough, and inner clusters are darker. Unit height 1, unit radius 1. kind 0: slender (eucalyptus, poplar), 1: spreading. */
export function crownGeometry(kind: number, variant: number, far: boolean): { crown: G; wood: G } {
  const r = new RNG(31 + kind * 17 + variant * 5), pos: number[] = [], nor: number[] = [], uv: number[] = [], sh: number[] = [], ix: number[] = [], wood: G[] = []; let n = 0; const boughs: { c: T.Vector3; r: number; v: number }[] = [];
  if (kind === 0) { const m = 13; for (let i = 0; i < m; i++) { const v = 0.30 + 0.66 * i / (m - 1), w = Math.sin(Math.pow((v - 0.2) / 0.8, 0.75) * 2.9) * 0.62, a = i * 2.4 + r.range(-0.4, 0.4); boughs.push({ c: V3(Math.cos(a) * w * r.range(0.35, 0.8), v, Math.sin(a) * w * r.range(0.35, 0.8)), r: (0.30 + 0.32 * w) * r.range(0.85, 1.2), v: 0.075 + 0.03 * w }); } }
  else { const m = 11; for (let i = 0; i < m; i++) { const a = i * 2.4 + r.range(-0.4, 0.4), q = i < 2 ? 0.12 : r.range(0.38, 0.68), v = i < 2 ? 0.80 + i * 0.05 : 0.52 + 0.30 * (1 - q) + r.range(-0.07, 0.10); boughs.push({ c: V3(Math.cos(a) * q, v, Math.sin(a) * q), r: r.range(0.34, 0.50), v: r.range(0.11, 0.16) }); } }
  const total = far ? (kind ? 64 : 58) : kind ? 520 : 420, size = far ? (kind ? 0.42 : 0.62) : kind ? 0.205 : 0.36, asp = kind ? 0.44 : 0.115;
  for (let i = 0; i < total; i++) {
    const b = boughs[i % boughs.length], u = r.range(-0.75, 1), a = r.next() * 6.2832, q = Math.sqrt(1 - Math.min(1, u * u)), k = Math.pow(r.next(), 0.42), dx = Math.cos(a) * q, dz = Math.sin(a) * q, x = b.c.x + dx * b.r * k, y = b.c.y + u * b.v * k, z = b.c.z + dz * b.r * k;
    const nm = V3(dx * 0.75 + x * 0.6, u * 0.8 + (y - 0.55) * 1.1 + 0.25, dz * 0.75 + z * 0.6).normalize(), e = new T.Euler(r.range(-0.9, 0.9), r.next() * 6.2832, r.range(-0.5, 0.5)), U = V3(1, 0, 0).applyEuler(e), W = V3(0, 1, 0).applyEuler(e), s = size * r.range(0.8, 1.25), shade = (0.40 + 0.60 * k) * (0.62 + 0.38 * Math.min(1, Math.max(0, (u + 0.75) / 1.4))) * r.range(0.85, 1.12);
    const flip = r.chance(0.5) ? 1 : -1; for (const [cu, cv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { pos.push(x + (U.x * cu + W.x * cv) * s, y + (U.y * cu + W.y * cv) * s * asp, z + (U.z * cu + W.z * cv) * s); nor.push(nm.x + (U.x * cu + W.x * cv) * 0.25, nm.y + (U.y * cu + W.y * cv) * 0.25, nm.z + (U.z * cu + W.z * cv) * 0.25); uv.push((cu * flip + 1) / 2, (cv + 1) / 2); sh.push(shade); } ix.push(n, n + 1, n + 2, n, n + 2, n + 3); n += 4;
  }
  const crown = new T.BufferGeometry(); crown.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); crown.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); crown.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); crown.setAttribute('aShade', new T.Float32BufferAttribute(sh, 1)); crown.setIndex(ix);
  const limb = (p: T.Vector3[], r0: number, r1: number, seg: number) => { const c = new T.CatmullRomCurve3(p), g = new T.TubeGeometry(c, seg, 1, far ? 4 : 7), a = g.attributes.position as T.BufferAttribute, R = (far ? 4 : 7) + 1; for (let i = 0; i < a.count; i++) { const t = Math.floor(i / R) / seg, o = c.getPoint(t), rr = r0 + (r1 - r0) * t; a.setXYZ(i, o.x + (a.getX(i) - o.x) * rr, o.y + (a.getY(i) - o.y) * rr * 0.35, o.z + (a.getZ(i) - o.z) * rr); } g.computeVertexNormals(); g.deleteAttribute('uv'); wood.push(g); };
  const fork = kind ? 0.30 : 0.9, bend = r.range(-0.06, 0.06); limb([V3(0, 0, 0), V3(bend * 0.5, fork * 0.5, bend), V3(bend, fork, -bend)], kind ? 0.075 : 0.085, kind ? 0.055 : 0.015, far ? 2 : 6);
  if (!far) for (const b of boughs) { const y0 = kind ? fork * r.range(0.82, 1) : Math.max(0.12, b.c.y - 0.13), o = V3(bend * y0 / fork, y0, -bend * y0 / fork); limb([o, V3((o.x + b.c.x) / 2, (o.y + b.c.y) / 2 + (kind ? 0.02 : 0), (o.z + b.c.z) / 2), b.c], kind ? 0.034 : 0.014, 0.008, 5); }
  return { crown, wood: mergeGeometries(wood)! };
}
