import { zlibSync } from 'fflate';
/** Minimal PNG (8-bit RGB) and GeoTIFF (float32, uncompressed, planar) writers with no DOM dependency, so exports work in a worker and in Node. */
const crcT = (() => { const t = new Uint32Array(256); for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[i] = c >>> 0; } return t; })();
const crc = (a: Uint8Array) => { let c = 0xffffffff; for (const b of a) c = crcT[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
export function png(w: number, h: number, px: Uint8Array, ch: 1 | 3 = 3): Uint8Array {
  const raw = new Uint8Array(h * (w * ch + 1)); for (let y = 0; y < h; y++) raw.set(px.subarray(y * w * ch, (y + 1) * w * ch), y * (w * ch + 1) + 1);
  const chunk = (n: string, d: Uint8Array) => { const o = new Uint8Array(12 + d.length), v = new DataView(o.buffer); v.setUint32(0, d.length); for (let i = 0; i < 4; i++) o[4 + i] = n.charCodeAt(i); o.set(d, 8); v.setUint32(8 + d.length, crc(o.subarray(4, 8 + d.length))); return o; };
  const ih = new Uint8Array(13), v = new DataView(ih.buffer); v.setUint32(0, w); v.setUint32(4, h); ih[8] = 8; ih[9] = ch === 3 ? 2 : 0;
  const parts = [Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10), chunk('IHDR', ih), chunk('IDAT', zlibSync(raw, { level: 6 })), chunk('IEND', new Uint8Array(0))], o = new Uint8Array(parts.reduce((a, p) => a + p.length, 0)); let k = 0; for (const p of parts) { o.set(p, k); k += p.length; } return o;
}
/** Nominal origin (UTM 43N, EPSG:32643). The landscape is synthetic: coordinates exist only so that GIS software can open the files. */
export const ORIGIN = { e: 677000, n: 3420000, epsg: 32643 };
export function geotiff(w: number, h: number, bands: Float32Array[], names: string[], gsd: number, desc: string): Uint8Array {
  const nb = bands.length, enc = new TextEncoder(), meta = enc.encode(`<GDALMetadata><Item name="SYNTHETIC">YES</Item>${names.map((n, i) => `<Item name="DESCRIPTION" sample="${i}" role="description">${n}</Item>`).join('')}</GDALMetadata>\0`), ds = enc.encode(desc + '\0');
  type T = [number, number, number, number[] | Uint8Array]; const bytes = w * h * 4, tags: T[] = [];
  const add = (tag: number, type: number, v: number[] | Uint8Array) => tags.push([tag, type, v.length, v]); let dataOff = 0;
  const build = () => { tags.length = 0; add(256, 4, [w]); add(257, 4, [h]); add(258, 3, Array(nb).fill(32)); add(259, 3, [1]); add(262, 3, [1]); add(270, 2, ds); add(273, 4, Array.from({ length: nb }, (_, i) => dataOff + i * bytes)); add(277, 3, [nb]); add(278, 4, [h]); add(279, 4, Array(nb).fill(bytes)); add(284, 3, [2]); if (nb > 1) add(338, 3, Array(nb - 1).fill(0)); add(339, 3, Array(nb).fill(3)); add(33550, 12, [gsd, gsd, 0]); add(33922, 12, [0, 0, 0, ORIGIN.e, ORIGIN.n, 0]); add(34735, 3, [1, 1, 0, 3, 1024, 0, 1, 1, 1025, 0, 1, 1, 3072, 0, 1, ORIGIN.epsg]); add(42112, 2, meta); };
  const size: Record<number, number> = { 2: 1, 3: 2, 4: 4, 12: 8 }; build(); let ext = 8 + 2 + tags.length * 12 + 4; for (const [, t, n] of tags) { const s = size[t] * n; if (s > 4) ext += s + (s % 2) + 8; } dataOff = (ext + 15) & ~15; build();
  const o = new Uint8Array(dataOff + bytes * nb), v = new DataView(o.buffer); v.setUint16(0, 0x4949, true); v.setUint16(2, 42, true); v.setUint32(4, 8, true); v.setUint16(8, tags.length, true); let e = 8 + 2 + tags.length * 12 + 4;
  const put = (p: number, t: number, x: number) => { if (t === 3) v.setUint16(p, x, true); else if (t === 4) v.setUint32(p, x, true); else if (t === 12) v.setFloat64(p, x, true); else v.setUint8(p, x); };
  tags.forEach(([tag, t, n, val], i) => { const p = 10 + i * 12, s = size[t] * n; v.setUint16(p, tag, true); v.setUint16(p + 2, t, true); v.setUint32(p + 4, n, true); let q = p + 8; if (s > 4) { e = (e + 7) & ~7; v.setUint32(p + 8, e, true); q = e; e += s; } for (let k = 0; k < n; k++) put(q + k * size[t], t, val[k]); });
  bands.forEach((b, i) => { for (let k = 0; k < b.length; k++) v.setFloat32(dataOff + i * bytes + k * 4, b[k], true); }); return o;
}
export const csv = (rows: (string | number)[][]) => rows.map(r => r.map(c => (typeof c === 'string' && /[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(',')).join('\n') + '\n';
