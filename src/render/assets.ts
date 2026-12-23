import * as T from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RNG } from '../core/rng';
/** Procedural assets. Vertex colours carry the paint so that each machine is a single draw call. */
type G = T.BufferGeometry;
export function paint(g: G, c: number | string, jitter = 0): G { const n = g.index ? g.toNonIndexed() : g, k = new T.Color(c), a = new Float32Array(n.attributes.position.count * 3); for (let i = 0; i < a.length; i += 3) { const j = 1 + (jitter ? (((i * 7919) % 97) / 97 - 0.5) * jitter : 0); a[i] = k.r * j; a[i + 1] = k.g * j; a[i + 2] = k.b * j; } n.setAttribute('color', new T.BufferAttribute(a, 3)); if (n.attributes.uv) n.deleteAttribute('uv'); return n; }
const box = (w: number, h: number, d: number, x: number, y: number, z: number, c: string, rx = 0, rz = 0): G => { const g = new T.BoxGeometry(w, h, d); if (rx) g.rotateX(rx); if (rz) g.rotateZ(rz); g.translate(x, y, z); return paint(g, c); };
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
export const paintMat = () => new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.12 });
export function machine(kind: string): T.Mesh { const g = mergeGeometries(kind === 'combine' ? combineParts() : [...tractorParts(kind.length % 2 ? '#b3261c' : '#1f5fa8'), ...implement(kind)])!; g.computeBoundingSphere(); const m = new T.Mesh(g, paintMat()); m.castShadow = true; m.receiveShadow = true; return m; }
/** Field workers bent forward, for transplanting and manual harvest. */
export function crew(n: number, seed: number): T.Mesh { const r = new RNG(seed), parts: G[] = []; for (let i = 0; i < n; i++) { const x = (i - n / 2) * 1.5 + r.range(-0.3, 0.3), z = r.range(-0.7, 0.7), sh = ['#b0493a', '#e6e2d6', '#3f6f8f', '#c48a2c', '#6a4b7a'][r.int(0, 4)], lg = ['#e8e4da', '#5a5148', '#45505c'][r.int(0, 2)], skin = '#7a5236', limb = (p: number[], q: number[], w: number, c: string) => { const A = new T.Vector3(...p as [number, number, number]), B = new T.Vector3(...q as [number, number, number]), g = new T.CylinderGeometry(w * 0.82, w, A.distanceTo(B), 9); g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), B.clone().sub(A).normalize())); const m = A.clone().add(B).multiplyScalar(0.5); g.translate(m.x, m.y, m.z); return paint(g, c); }, ball = (x: number, y: number, z: number, q: number, c: string, sy = 1) => { const g = new T.SphereGeometry(q, 14, 10); g.scale(1, sy, 1); g.translate(x, y, z); return paint(g, c); },
      a = [limb([-0.1, 0, 0], [-0.09, 0.84, -0.06], 0.075, lg), limb([0.1, 0, 0.12], [0.09, 0.84, -0.06], 0.075, lg), limb([0, 0.82, -0.08], [0, 1.16, 0.34], 0.17, sh), ball(0, 1.15, 0.33, 0.165, sh), ball(0, 0.84, -0.08, 0.16, lg), limb([0, 1.2, 0.4], [0, 1.24, 0.5], 0.055, skin), ball(0, 1.27, 0.57, 0.108, skin), ball(0, 1.345, 0.555, 0.135, sh === '#e6e2d6' ? '#c48a2c' : '#e6e2d6', 0.7), limb([0.17, 1.13, 0.34], [0.2, 0.78, 0.5], 0.05, sh), limb([0.2, 0.78, 0.5], [0.08, 0.42, 0.66], 0.04, skin), limb([-0.17, 1.13, 0.34], [-0.2, 0.8, 0.48], 0.05, sh), limb([-0.2, 0.8, 0.48], [-0.06, 0.48, 0.66], 0.04, skin)]; const turn = r.range(-0.4, 0.4); for (const g of a) { g.rotateY(turn); g.translate(x, 0, z); parts.push(g); } } const m = new T.Mesh(mergeGeometries(parts)!, paintMat()); m.castShadow = true; return m; }

export function leafTexture(kind: number): T.DataTexture {
  const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d')!, r = new RNG(77 + kind); x.clearRect(0, 0, 256, 256);
  for (let i = 0; i < (kind === 0 ? 330 : 420); i++) { const a = r.next() * 6.283, d = Math.sqrt(r.next()) * 108, px = 128 + Math.cos(a) * d, py = 128 + Math.sin(a) * d, l = kind === 0 ? r.range(20, 38) : r.range(11, 20), w = kind === 0 ? r.range(3, 5) : r.range(6, 11), v = 0.55 + 0.6 * r.next(); x.save(); x.translate(px, py); x.rotate(kind === 0 ? r.range(0.9, 2.2) : r.next() * 6.283); x.fillStyle = `rgb(${(118 * v) | 0},${(146 * v) | 0},${(62 * v) | 0})`; x.beginPath(); x.ellipse(0, 0, l / 2, w / 2, 0, 0, 6.283); x.fill(); x.restore(); }
  // Bleed leaf colour into transparent texels so that mipmaps do not darken, and keep coverage by hardening alpha.
  const d = x.getImageData(0, 0, 256, 256), o = new Uint8Array(256 * 256 * 4); for (let i = 0; i < o.length; i += 4) { const a = d.data[i + 3], j = (255 - (i >> 10)) * 1024 + (i % 1024); o[j] = a > 40 ? d.data[i] : 84; o[j + 1] = a > 40 ? d.data[i + 1] : 106; o[j + 2] = a > 40 ? d.data[i + 2] : 44; o[j + 3] = a; }
  const t = new T.DataTexture(o, 256, 256, T.RGBAFormat); t.colorSpace = T.SRGBColorSpace; t.magFilter = T.LinearFilter; t.minFilter = T.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t;
}
/** Crown of leaf cards on an ellipsoid shell; normals point outward for soft shading. Unit height 1, unit radius 1. */
export function crownGeometry(kind: number, cards: number): G {
  const r = new RNG(31 + kind), pos: number[] = [], nor: number[] = [], uv: number[] = [], ix: number[] = []; let n = 0;
  for (let i = 0; i < cards; i++) {
    const v = kind === 0 ? r.range(0.28, 0.98) : r.range(0.34, 0.97), rad = kind === 0 ? Math.sin(Math.pow((v - 0.24) / 0.76, 0.8) * 3.1) * 0.8 : Math.sqrt(Math.max(0.02, 1 - Math.pow((v - 0.62) / 0.40, 2))), a = r.next() * 6.283, q = rad * Math.sqrt(r.range(0.25, 1)), x = Math.cos(a) * q, z = Math.sin(a) * q, s = (kind === 0 ? r.range(0.42, 0.7) : r.range(0.42, 0.72));
    const N = new T.Vector3(x, (v - 0.55) * 1.6, z).normalize(), e = new T.Euler(r.next() * 3.1, r.next() * 6.3, r.next() * 3.1), u = new T.Vector3(1, 0, 0).applyEuler(e), w = new T.Vector3(0, 1, 0).applyEuler(e);
    for (const [cu, cv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { pos.push(x + (u.x * cu + w.x * cv) * s * 0.6, v + (u.y * cu + w.y * cv) * s * (kind === 0 ? 0.10 : 0.26), z + (u.z * cu + w.z * cv) * s * 0.6); nor.push(N.x, N.y, N.z); uv.push((cu + 1) / 2, (cv + 1) / 2); } ix.push(n, n + 1, n + 2, n, n + 2, n + 3); n += 4;
  }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setIndex(ix); return g;
}
export function wallTexture(kind: 'plaster' | 'brick'): T.CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d')!, r = new RNG(kind === 'brick' ? 5 : 9); x.fillStyle = kind === 'brick' ? '#8f5a40' : '#d9cfbb'; x.fillRect(0, 0, 256, 256);
  if (kind === 'brick') for (let y = 0; y < 256; y += 8) for (let k = -1; k < 17; k++) { const v = r.range(0.75, 1.15); x.fillStyle = `rgb(${(158 * v) | 0},${(92 * v) | 0},${(64 * v) | 0})`; x.fillRect(k * 16 + ((y / 8) % 2) * 8 + 1, y + 1, 14, 6); }
  for (let i = 0; i < 500; i++) { x.fillStyle = `rgba(60,45,30,${r.next() * 0.06})`; x.fillRect(r.next() * 256, r.next() * 256, r.next() * 30, r.next() * 50); }
  const win = (a: number, b: number, w: number, h: number, col: string) => { x.fillStyle = '#5b4a3a'; x.fillRect(a - 3, b - 3, w + 6, h + 6); x.fillStyle = col; x.fillRect(a, b, w, h); }; win(34, 86, 44, 62, '#2f3b40'); win(176, 86, 44, 62, '#2f3b40'); win(106, 116, 46, 140, '#33594e');
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; return t;
}
