import * as T from 'three';
import soil from '../assets/soil_t.webp'; import straw from '../assets/straw_t.webp'; import green from '../assets/green_t.webp'; import ricecan from '../assets/ricecan_t.webp'; import wheatcan from '../assets/wheatcan_t.webp'; import broadcan from '../assets/broadcan_t.webp';
import cGreen from '../assets/green_c.webp'; import cRice from '../assets/rice_c.webp'; import cWheat from '../assets/wheat_c.webp'; import cBroad from '../assets/broad_c.webp'; import cTall from '../assets/tall_c.webp'; import cStub from '../assets/stub_c.webp'; import flamesUrl from '../assets/flames.webp'; import smokeUrl from '../assets/smoke.webp'; import leafb from '../assets/leafb_c.webp'; import leafn from '../assets/leafn_c.webp';
/** Path-traced detail (scripts/assets/bake.py). Sheets hold brightness and shape only; colour always comes from the simulated reflectance. */
export const TILE = { soil: 0, straw: 1, green: 2, rice: 3, wheat: 4, broad: 5 } as const;
export const CARD = { green: 0, rice: 1, wheat: 2, broad: 3, tall: 4, stub: 5, leafb: 6, leafn: 7 } as const;
const load = (u: string) => new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('A texture could not be loaded.')); i.src = u; });
/** Sheets are 2 x 2 grey panels: R, G over B, A. */
async function sheets(urls: string[], n: number, tex: T.DataArrayTexture) {
  const o = tex.image.data as Uint8Array, c = document.createElement('canvas'); c.width = c.height = 2 * n; const x = c.getContext('2d', { willReadFrequently: true })!;
  const ims = urls.map(load); for (let l = 0; l < urls.length; l++) { const im = await ims[l]; x.drawImage(im, 0, 0, 2 * n, 2 * n); const d = x.getImageData(0, 0, 2 * n, 2 * n).data; for (let y = 0; y < n; y++) for (let k = 0; k < n; k++) { const q = (l * n * n + (n - 1 - y) * n + k) * 4, a = (y * 2 * n + k) * 4, b = a + 2 * n * n * 4; o[q] = d[a]; o[q + 1] = d[a + n * 4]; o[q + 2] = d[b]; o[q + 3] = d[b + n * 4]; } }
  tex.needsUpdate = true;
}
const arr = (n: number, l: number, wrapT: T.Wrapping, v: number[]) => { const d = new Uint8Array(n * n * l * 4); for (let i = 0; i < d.length; i += 4) d.set(v, i); const t = new T.DataArrayTexture(d, n, n, l); t.format = T.RGBAFormat; t.wrapS = T.RepeatWrapping; t.wrapT = wrapT; t.magFilter = T.LinearFilter; t.minFilter = T.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; return t; };
const pic = (u: string, t: T.Texture) => load(u).then(i => { t.image = i; t.needsUpdate = true; });
export function detail(small: boolean): { tiles: T.DataArrayTexture; cards: T.DataArrayTexture; flames: T.Texture; smoke: T.Texture; /** Resolves when plants and trees can be drawn. */ plants: Promise<void>; ready: Promise<void> } {
  const flames = new T.Texture(), smoke = new T.Texture(); for (const t of [flames, smoke]) { t.generateMipmaps = true; t.minFilter = T.LinearMipmapLinearFilter; }
  const n = small ? 512 : 1024, tiles = arr(n, 6, T.RepeatWrapping, [128, 128, 128, 128]), cards = arr(512, 8, T.ClampToEdgeWrapping, [128, 0, 128, 0]);
  const plants = sheets([cGreen, cRice, cWheat, cBroad, cTall, cStub, leafb, leafn], 512, cards), rest = plants.then(() => Promise.all([pic(flamesUrl, flames), pic(smokeUrl, smoke), sheets([soil, straw, green, ricecan, wheatcan, broadcan], n, tiles)]));
  return { tiles, cards, flames, smoke, plants, ready: rest.then(() => undefined) };
}
