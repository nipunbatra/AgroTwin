"""Path-traced plant, straw and soil textures for the 3D view, made with Blender (Cycles).

    python bake.py out_dir [name ...] [--px 1024] [--spp 96]

Needs Python with `pip install bpy OpenEXR numpy scipy opencv-python-headless`.
Every plant and straw is modelled as geometry, lit by a uniform sky and a soft sun,
and rendered with an orthographic camera. The renders hold brightness, not colour:
the application multiplies them by the reflectance of its own state variables.

Tiles (top view, repeat seamlessly) -> name_t.png
  R brightness, G and B surface normal (x, y), A rank or height
Cards (side view) -> name_c.png
  R brightness, G share of ear or dry tissue, B height-dependent shading, A opacity
"""
import argparse
import math
import pathlib
import tempfile

import bpy
import cv2
import numpy as np
import OpenEXR
from scipy.ndimage import gaussian_filter

ap = argparse.ArgumentParser(); ap.add_argument('out'); ap.add_argument('names', nargs='*'); ap.add_argument('--px', type=int, default=1024); ap.add_argument('--spp', type=int, default=96)
A = ap.parse_args(); OUT = pathlib.Path(A.out); OUT.mkdir(parents=True, exist_ok=True)


# ---------- geometry ----------
class Geo:
    """Triangle and quad soup with one RGB attribute per vertex: brightness, rank, kind."""
    def __init__(self): self.v, self.f, self.c, self.n = [], [], [], 0
    def add(self, v, f, c): self.v.append(v.reshape(-1, 3)); self.f.append(f.reshape(-1, 4) + self.n); self.c.append(c.reshape(-1, 3)); self.n += self.v[-1].shape[0]
    def get(self): return np.concatenate(self.v), np.concatenate(self.f), np.concatenate(self.c)


def ribbons(g, curve, side, width, tone, rank, kind, fold=0.0):
    """curve n x k x 3, side n x k x 3 (unit), width n x k. Three vertices across, so leaves have a midrib."""
    n, k, _ = curve.shape; up = np.cross(np.gradient(curve, axis=1), side); up /= np.linalg.norm(up, axis=2, keepdims=True) + 1e-9
    w = width[..., None] / 2; v = np.stack([curve - side * w + up * w * fold, curve, curve + side * w + up * w * fold], 2)
    i = np.arange(n * k * 3).reshape(n, k, 3); q = lambda a, b: np.stack([i[:, :-1, a], i[:, :-1, b], i[:, 1:, b], i[:, 1:, a]], -1)
    f = np.concatenate([q(0, 1).reshape(-1, 4), q(1, 2).reshape(-1, 4)]); b = lambda x: np.broadcast_to(np.asarray(x, float).reshape(n, -1, 1) if np.ndim(x) else float(x), (n, k, 3))
    g.add(v, f, np.stack([b(tone), b(rank), b(kind)], -1))


def tubes(g, curve, radius, tone, rank, kind, sides=5):
    n, k, _ = curve.shape; t = np.gradient(curve, axis=1); t /= np.linalg.norm(t, axis=2, keepdims=True) + 1e-9
    a = np.cross(t, np.array([0.31, 0.17, 0.93])); a /= np.linalg.norm(a, axis=2, keepdims=True) + 1e-9; b = np.cross(t, a); an = np.arange(sides) / sides * 2 * np.pi
    r = np.broadcast_to(radius, (n, k))[..., None, None]; v = curve[:, :, None] + r * (a[:, :, None] * np.cos(an)[:, None] + b[:, :, None] * np.sin(an)[:, None])
    i = np.arange(n * k * sides).reshape(n, k, sides); j = np.roll(i, -1, 2); f = np.stack([i[:, :-1], j[:, :-1], j[:, 1:], i[:, 1:]], -1)
    e = lambda x: np.broadcast_to(np.asarray(x, float).reshape(n, -1, 1) if np.ndim(x) else float(x), (n, k, sides)); g.add(v, f, np.stack([e(tone), e(rank), e(kind)], -1))


def grains(g, p, axis, length, radius, tone, kind, rank=0.0):
    """Small spindle at every p, pointing along axis."""
    s = np.array([-0.5, -0.22, 0.12, 0.5]); r = np.array([0.15, 1.0, 0.92, 0.08]); c = p[:, None] + axis[:, None] * (s[:, None] * np.asarray(length).reshape(-1, 1, 1)); tubes(g, c, r[None] * np.asarray(radius).reshape(-1, 1), tone, rank, kind, 5)


def unit(a): return a / (np.linalg.norm(a, axis=-1, keepdims=True) + 1e-9)
def heading(a): return np.stack([np.cos(a), np.sin(a), np.zeros_like(a)], -1)


def leaves(rng, base, length, width, rise, droop, k=9, az=None, twist=0.35):
    """Arching grass leaves. rise: initial angle from vertical; droop: extra bending towards the tip."""
    n = len(base); az = rng.uniform(0, 2 * np.pi, n) if az is None else az; t = np.linspace(0, 1, k); th = np.asarray(rise)[:, None] + np.asarray(droop)[:, None] * t ** 1.6
    dl = np.asarray(length)[:, None] / (k - 1); h = np.cumsum(np.sin(th) * dl, 1); z = np.cumsum(np.cos(th) * dl, 1); h -= h[:, :1]; z -= z[:, :1]; d = heading(az)
    c = base[:, None] + d[:, None] * h[..., None]; c[..., 2] += z; c[..., :2] += (np.cumsum(rng.normal(0, 0.012, (n, k, 2)), 1) * np.asarray(length)[:, None, None])
    s = np.stack([-d[:, 1], d[:, 0], np.zeros(n)], -1)[:, None] * np.ones((1, k, 1)); tw = rng.normal(0, twist, n)[:, None] * t; s = unit(s + np.array([0, 0, 1.0]) * np.sin(tw)[..., None])
    w = np.asarray(width)[:, None] * np.minimum(1, 0.45 + 4 * t) * np.sqrt(np.maximum(0, 1 - t ** 2.2)); return c, s, w + 1e-4


# ---------- plants. Heights are relative to a full-grown canopy of height 1 (cards) or in metres (tiles). ----------
def grass(g, rng, xy, h, stage):
    """One tiller per xy. stage: 'green', 'rice' (ripe, hanging panicles) or 'wheat' (ripe, erect ears)."""
    n = len(xy); h = h * rng.normal(1, 0.07, n); base = np.column_stack([xy, np.zeros(n)]); lean = heading(rng.uniform(0, 6.283, n)) * rng.gamma(2, 0.035, n)[:, None]; t = np.linspace(0, 1, 6)
    top = 0.62 if stage == 'green' else 0.80; stem = base[:, None] + lean[:, None] * (h[:, None] * t ** 2)[..., None]; stem[..., 2] += h[:, None] * top * t
    tone = rng.normal(1, 0.10, n); dry = 0.0 if stage == 'green' else 0.6; tubes(g, stem, 0.0042 * h[:, None] * (1 - 0.35 * t), tone * 0.9, 0.0, dry, 4)
    per = 5 if stage == 'green' else 3
    for j in range(per):
        q = (0.12 + 0.72 * j / per + rng.uniform(0, 0.12, n)); i = np.minimum(4, (q * 5).astype(int)); fr = (q * 5 - i)[:, None]; b = stem[np.arange(n), i] * (1 - fr) + stem[np.arange(n), i + 1] * fr
        L = h * rng.uniform(0.42, 0.62, n) * (0.8 + 0.3 * j / per); old = np.clip(rng.uniform(-0.6, 0.9, n) - 0.35 * j, 0, 1) if stage == 'green' else np.clip(rng.normal(0.75, 0.3, n), 0, 1)
        droop = rng.uniform(0.5, 1.7, n) if stage != 'wheat' else rng.uniform(1.4, 2.9, n); c, s, w = leaves(rng, b, L, (0.0165 if stage == 'green' else 0.0135) * h * rng.uniform(0.8, 1.2, n), rng.uniform(0.12, 0.5, n), droop); ribbons(g, c, s, w, tone * rng.normal(1, 0.12, n), 0.0, old, 0.25)
    tip = stem[:, -1]; az = rng.uniform(0, 6.283, n)
    if stage == 'rice':
        k = 14; t = np.linspace(0, 1, k); th = 0.25 + 2.3 * t ** 1.1 * rng.uniform(0.75, 1.1, n)[:, None]; L = 0.24 * h; d = heading(az); hh = np.cumsum(np.sin(th), 1) / k * L[:, None]; zz = np.cumsum(np.cos(th), 1) / k * L[:, None]; ax = tip[:, None] + d[:, None] * hh[..., None]; ax[..., 2] += zz; tubes(g, ax, 0.0016 * h[:, None] * np.ones(k), tone, 0.0, 0.9, 3)
        m = 5; p = np.repeat(ax[:, 1:].reshape(-1, 3), m, 0); r = np.repeat(np.repeat((0.5 + np.sin(t[1:] * 3.0))[None], n, 0).reshape(-1), m) * 0.018; p = p + rng.normal(0, 1, p.shape) * r[:, None]; p[:, 2] -= np.abs(r) * 0.8; a = unit(np.repeat(np.gradient(ax, axis=1)[:, 1:].reshape(-1, 3), m, 0) * 40 + rng.normal(0, 0.45, p.shape) + [0, 0, -0.5]); grains(g, p, a, 0.0125, 0.0036, np.repeat(np.repeat(tone, k - 1), m) * rng.normal(1.05, 0.13, len(p)), 1.0)
    if stage == 'wheat':
        k = 11; bend = rng.uniform(0, 0.9, n); d = heading(az); t = np.linspace(0, 1, k); L = 0.115 * h; ax = tip[:, None] + d[:, None] * (L[:, None] * np.sin(bend)[:, None] * t ** 1.3)[..., None]; ax[..., 2] += L[:, None] * np.cos(bend)[:, None] * t; tg = unit(np.gradient(ax, axis=1)); sd = np.stack([-d[:, 1], d[:, 0], np.zeros(n)], -1)
        for s in (-1, 1):
            for f in (-1, 1): p = ax + (sd[:, None] * s * 0.0065 + np.cross(tg, sd[:, None]) * f * 0.004); a = unit(tg + sd[:, None] * s * 0.35); grains(g, p.reshape(-1, 3), a.reshape(-1, 3), 0.0165, 0.0040, np.repeat(tone, k) * rng.normal(1.05, 0.10, n * k), 1.0)
        b = ax.reshape(-1, 3); a = unit(tg.reshape(-1, 3) + rng.normal(0, 0.22, b.shape)); c = b[:, None] + a[:, None] * (np.linspace(0, 1, 3)[:, None] * 0.075); tubes(g, c, np.array([[0.0007, 0.0005, 0.0002]]), 1.15, 0.0, 1.0, 3)


def broad(g, rng, xy, h, leaf=0.085, per=26):
    """Bushy crop: potato, mustard, cotton, vegetables. Oval leaves in a dome."""
    n = len(xy); m = n * per; c = np.repeat(np.column_stack([xy, np.zeros(n)]), per, 0); u = rng.uniform(0, 6.283, m); q = np.sqrt(rng.uniform(0, 1, m)); hh = np.repeat(h * rng.normal(1, 0.1, n), per); p = c + heading(u) * (q * 0.23)[:, None]; p[:, 2] = hh * (0.10 + 0.86 * np.sqrt(np.maximum(0, 1 - 0.75 * q * q)) * rng.uniform(0.05, 1, m) ** 0.6)
    L = leaf * rng.uniform(0.6, 1.25, m); cu, s, w = leaves(rng, p, L, L * 0.62, rng.uniform(0.7, 1.35, m), rng.uniform(0.2, 0.9, m), 7, u + rng.normal(0, 0.6, m), 0.6); t = np.linspace(0, 1, 7); w = (L * 0.62)[:, None] * np.sin(np.pi * np.clip(t * 0.94 + 0.03, 0, 1)) ** 0.75; ribbons(g, cu, s, w, rng.normal(1, 0.14, m), 0.0, np.clip(rng.uniform(-3, 0.8, m), 0, 1), 0.3)
    st = np.stack([c, (c + p) / 2 + [0, 0, 0.03], p], 1); tubes(g, st, 0.003, 0.8, 0.0, 0.3, 3)


def tall(g, rng, xy, h, tassel=True):
    """Maize or sugarcane."""
    n = len(xy); base = np.column_stack([xy, np.zeros(n)]); H = h * rng.normal(1, 0.06, n); t = np.linspace(0, 1, 5); st = base[:, None] + heading(rng.uniform(0, 6.3, n))[:, None] * (0.05 * h * t ** 2)[..., None]; st[..., 2] += H[:, None] * 0.86 * t; tubes(g, st, 0.0065 * h * (1 - 0.5 * t)[None], 0.9, 0.0, 0.25, 6); pl = rng.uniform(0, 3.14, n)
    for j in range(9):
        q = 0.12 + 0.84 * j / 9; b = base + (st[:, -1] - base) * q; L = h * 0.42 * math.sin(0.7 + 2.0 * j / 9) * rng.uniform(0.85, 1.15, n); c, s, w = leaves(rng, b, L, 0.036 * h * rng.uniform(0.85, 1.1, n), rng.uniform(0.35, 0.65, n), rng.uniform(1.0, 2.0, n), 12, pl + (j % 2) * np.pi + rng.normal(0, 0.25, n)); ribbons(g, c, s, w, rng.normal(1, 0.08, n), 0.0, np.clip(rng.uniform(-0.3, 1.2, n) - 0.35 * j, 0, 1), 0.35)
    if tassel:
        for _ in range(7): tp = st[:, -1]; a = unit(heading(rng.uniform(0, 6.3, n)) * 0.4 + [0, 0, 1.0]); c = tp[:, None] + a[:, None] * (np.linspace(0, 1, 5)[:, None] * 0.13 * h); tubes(g, c, 0.0022 * h, 1.1, 0.0, 1.0, 4)


def stubble(g, rng, xy, h):
    """Cut tillers in tufts, with some loose leaves."""
    n = len(xy); per = 13; m = n * per; b = np.repeat(np.column_stack([xy, np.zeros(n)]), per, 0) + np.column_stack([rng.normal(0, 0.02, (m, 2)), np.zeros(m)]); H = h * rng.normal(1, 0.16, m); t = np.linspace(0, 1, 4); d = heading(rng.uniform(0, 6.3, m)) * rng.gamma(2, 0.09, m)[:, None]; c = b[:, None] + d[:, None] * (H[:, None] * t ** 1.3)[..., None]; c[..., 2] += H[:, None] * t; tone = rng.normal(1, 0.13, m); tubes(g, c, 0.0024 * (1 - 0.2 * t)[None], tone, 0.0, rng.uniform(0.5, 1, m), 5)
    k = m // 2; i = rng.integers(0, m, k); c, s, w = leaves(rng, c[i, 2], h * rng.uniform(0.4, 1.0, k), 0.007 * np.ones(k), rng.uniform(0.5, 1.4, k), rng.uniform(0.6, 1.8, k)); ribbons(g, c, s, w, rng.normal(1.05, 0.13, k), 0.0, 1.0, 0.2)


def wrap(geo, size):
    """Repeat geometry that crosses the tile edge so that the tile repeats without a seam."""
    v, f, c = geo; ct = v[f].mean(1); out = [(v, f, c)]; m = 0.35 * size if size < 1.5 else 0.3
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            if dx or dy: p = ct[:, :2] + np.array([dx, dy]) * size; k = ((p > -m) & (p < size + m)).all(1); u, inv = np.unique(f[k], return_inverse=True); out.append((v[u] + np.array([dx, dy, 0]) * size, inv.reshape(-1, 4), c[u]))
    n = 0; V, F, C = [], [], []
    for a, b, d in out: V.append(a); F.append(b + n); C.append(d); n += len(a)
    return np.concatenate(V), np.concatenate(F), np.concatenate(C)


# ---------- rendering ----------
def scene(spp):
    bpy.ops.wm.read_factory_settings(use_empty=True); s = bpy.context.scene; s.render.engine = 'CYCLES'; s.cycles.samples = spp; s.cycles.use_denoising = True; s.cycles.max_bounces = 5; s.cycles.diffuse_bounces = 4; s.cycles.transmission_bounces = 4; s.cycles.pixel_filter_type = 'BLACKMAN_HARRIS'; s.cycles.filter_width = 1.3
    s.view_settings.view_transform = 'Raw'; w = bpy.data.worlds.new('w'); s.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (1, 1, 1, 1); w.node_tree.nodes['Background'].inputs[1].default_value = 0.75
    vl = s.view_layers[0]; vl.use_pass_z = vl.use_pass_normal = vl.use_pass_diffuse_color = True; return s


def material(trans=0.35, albedo=0.5):
    m = bpy.data.materials.new('m'); m.use_nodes = True; t = m.node_tree; t.nodes.clear(); at = t.nodes.new('ShaderNodeAttribute'); at.attribute_name = 'c'; sp = t.nodes.new('ShaderNodeSeparateColor'); mu = t.nodes.new('ShaderNodeMath'); mu.operation = 'MULTIPLY'; mu.inputs[1].default_value = albedo
    cb = t.nodes.new('ShaderNodeCombineColor'); d, tr, mx, o = (t.nodes.new(k) for k in ('ShaderNodeBsdfDiffuse', 'ShaderNodeBsdfTranslucent', 'ShaderNodeMixShader', 'ShaderNodeOutputMaterial')); L = t.links.new
    L(at.outputs['Color'], sp.inputs[0]); L(sp.outputs[0], mu.inputs[0]); [L(mu.outputs[0], cb.inputs[i]) for i in range(3)]; L(cb.outputs[0], d.inputs[0]); L(cb.outputs[0], tr.inputs[0]); mx.inputs[0].default_value = trans; L(d.outputs[0], mx.inputs[1]); L(tr.outputs[0], mx.inputs[2]); L(mx.outputs[0], o.inputs[0]); return m


def flat():
    """Emits the vertex attribute, for the rank and kind channels."""
    m = bpy.data.materials.new('f'); m.use_nodes = True; t = m.node_tree; t.nodes.clear(); at = t.nodes.new('ShaderNodeAttribute'); at.attribute_name = 'c'; e = t.nodes.new('ShaderNodeEmission'); o = t.nodes.new('ShaderNodeOutputMaterial'); t.links.new(at.outputs['Color'], e.inputs[0]); t.links.new(e.outputs[0], o.inputs[0]); return m


def mesh(geo, mat):
    v, f, c = geo; me = bpy.data.meshes.new('g'); me.vertices.add(len(v)); me.vertices.foreach_set('co', v.astype(np.float32).ravel()); me.loops.add(f.size); me.loops.foreach_set('vertex_index', f.astype(np.int32).ravel()); me.polygons.add(len(f)); me.polygons.foreach_set('loop_start', np.arange(len(f), dtype=np.int32) * 4)
    a = me.attributes.new('c', 'FLOAT_COLOR', 'POINT'); a.data.foreach_set('color', np.column_stack([c, np.ones(len(c))]).astype(np.float32).ravel()); me.update(calc_edges=True); me.shade_smooth() if hasattr(me, 'shade_smooth') else None
    o = bpy.data.objects.new('g', me); o.data.materials.append(mat); bpy.context.scene.collection.objects.link(o); return o


def shoot(s, cam_loc, cam_rot, width, height, px, py, transparent):
    c = bpy.data.cameras.new('c'); c.type = 'ORTHO'; c.ortho_scale = max(width, height); c.clip_end = 50; o = bpy.data.objects.new('c', c); o.location = cam_loc; o.rotation_euler = cam_rot; s.collection.objects.link(o); s.camera = o
    s.render.resolution_x, s.render.resolution_y, s.render.resolution_percentage = px, py, 100; s.render.film_transparent = transparent; im = s.render.image_settings
    if hasattr(im, 'media_type'): im.media_type = 'MULTI_LAYER_IMAGE'
    im.file_format = 'OPEN_EXR_MULTILAYER'; im.color_depth = '32'; f = tempfile.mktemp(suffix='.exr'); s.render.filepath = f; bpy.ops.render.render(write_still=True); e = OpenEXR.File(f, separate_channels=True); r = {k: np.array(ch.pixels) for part in e.parts for k, ch in part.channels.items()}
    get = lambda p, cs: np.stack([next(v for k, v in r.items() if k.endswith(f'{p}.{c}')) for c in cs], -1)
    return {'rgba': get('Combined', 'RGBA'), 'n': get('Normal', 'XYZ'), 'z': cam_loc[2] - get('Depth', 'V' if any(k.endswith('Depth.V') for k in r) else 'Z')[..., 0]}


def sun(s, e, elev=0.95, az=0.7, angle=0.35):
    l = bpy.data.lights.new('s', 'SUN'); l.energy = e; l.angle = angle; o = bpy.data.objects.new('s', l); o.rotation_euler = (math.pi / 2 - elev, 0, az); s.collection.objects.link(o)


def save(name, *ch): cv2.imwrite(str(OUT / f'{name}.png'), np.dstack([np.clip(c, 0, 1)[..., None] * 255 for c in (ch[2], ch[1], ch[0], ch[3])]).round().astype(np.uint8)); print(name, [round(float(c.mean()), 3) for c in ch], flush=True)


def norm(x, a=None, lo=0.5, hi=99.5, target=0.5):
    """Scale brightness so that the mean is `target`; the shader divides by it."""
    m = x[a > 0.6].mean() if a is not None else x.mean(); return np.clip(x / m * target, 0, 1)


def tile(name, size, build, ground=None, trans=0.3, light=0.0):
    rng = np.random.default_rng(len(name) * 7 + ord(name[0])); s = scene(A.spp); g = Geo(); build(g, rng); geo = wrap(g.get(), size); ob = mesh(geo, material(trans))
    if ground is not None: k = np.array([[-1, -1, ground], [2, -1, ground], [2, 2, ground], [-1, 2, ground]], float) * [size, size, 1]; mesh((k, np.array([[0, 1, 2, 3]]), np.array([[0.7, 1, 0]] * 4)), material(0))
    if light: sun(s, light)
    r = shoot(s, (size / 2, size / 2, 12), (0, 0, 0), size, size, A.px, A.px, False); lum, z, n = r['rgba'], r['z'], r['n']; lum = lum[..., 0]
    sw = [o for o in bpy.data.objects if o.type == 'MESH']; fm = flat(); [o.data.materials.clear() or o.data.materials.append(fm) for o in sw]; s.cycles.samples = 16; s.cycles.use_denoising = False; q = shoot(s, (size / 2, size / 2, 12), (0, 0, 0), size, size, A.px, A.px, False)['rgba']
    return lum, z, n, q


def stems(n, size, rng, lo=0.10, hi=0.38, rank=None):
    """Loose straw: bent stems lying flat. Lower rank lies higher, so that any coverage can be cut from one image."""
    L = rng.uniform(lo, hi, n); a = rng.normal(0, 0.9, n) + (rng.random(n) < 0.35) * rng.uniform(0, 3.14, n); k = 6; t = np.linspace(-0.5, 0.5, k); p = rng.uniform(0, size, (n, 2)); d = heading(a); q = np.stack([-d[:, 1], d[:, 0], np.zeros(n)], -1); rk = np.arange(n) / n if rank is None else rank
    c = np.column_stack([p, 0.004 + (1 - rk) * 0.05])[:, None] + d[:, None] * (L[:, None] * t)[..., None] + q[:, None] * (rng.normal(0, 0.05, n)[:, None] * L[:, None] * (4 * t ** 2) + rng.normal(0, 0.02, n)[:, None] * L[:, None] * np.sin(t * 7))[..., None]; c[..., 2] += rng.normal(0, 0.012, n)[:, None] * t * 2; return c, L, rk


def straw(g, rng, size=1.0):
    n = 1500; c, L, rk = stems(n, size, rng); tone = np.clip(rng.normal(1.0, 0.17, n), 0.5, 1.5); f = rng.random(n) < 0.55; tubes(g, c[f], 0.0021 * rng.uniform(0.8, 1.3, f.sum())[:, None], tone[f], rk[f], 0.0, 6)
    b = ~f; s = unit(np.cross(np.gradient(c[b], axis=1), [0, 0, 1.0]) + rng.normal(0, 0.25, (b.sum(), 1, 3))); ribbons(g, c[b], s, 0.0075 * rng.uniform(0.6, 1.2, b.sum())[:, None] * np.ones(6), tone[b] * 1.06, rk[b], 0.0, 0.3)


# ---------- jobs ----------
def periodic(rng, px, octaves, beta):
    f = np.hypot(*np.meshgrid(np.fft.fftfreq(px) * px, np.fft.fftfreq(px) * px)); amp = np.where((f >= octaves[0]) & (f <= octaves[1]), np.maximum(f, 1.0) ** -beta, 0); x = np.fft.ifft2(np.fft.fft2(rng.normal(0, 1, (px, px))) * amp).real; return x / x.std()


def job_soil():
    """Tilled alluvial soil: aggregates of several sizes on a rough surface, 1.6 m."""
    rng = np.random.default_rng(3); size = 1.6; m = 512; H = periodic(rng, m, (2, 60), 1.6) * 0.007; s = scene(A.spp); g = Geo(); yy, xx = np.mgrid[-1:2 + 1e-9:1 / m, -1:2 + 1e-9:1 / m][:, m // 2:-m // 2, m // 2:-m // 2]; k = xx.shape[0]; z = H[(yy * m).round().astype(int) % m, (xx * m).round().astype(int) % m]
    i = np.arange(k * k).reshape(k, k); tone = 1 + 0.05 * periodic(rng, m, (2, 30), 1.2)[(yy * m).round().astype(int) % m, (xx * m).round().astype(int) % m]; g.add(np.stack([xx * size, yy * size, z], -1), np.stack([i[:-1, :-1], i[:-1, 1:], i[1:, 1:], i[1:, :-1]], -1), np.stack([tone, z * 0, z * 0], -1))
    for n, r0, sig in ((30000, 0.0032, 0.35), (7000, 0.0075, 0.45), (420, 0.017, 0.4), (36, 0.034, 0.3)):
        p = rng.uniform(0, 1, (n, 2)); r = np.minimum(r0 * np.exp(rng.normal(0, sig, n)), 0.07); zz = H[(p[:, 1] * m).astype(int) % m, (p[:, 0] * m).astype(int) % m]; u, v = np.meshgrid(np.linspace(0, 2 * np.pi, 9)[:-1], np.array([0.0, 0.45, 0.95, 1.4, 1.9, 2.6])); d = np.stack([np.sin(v) * np.cos(u), np.sin(v) * np.sin(u), np.cos(v)], -1)
        jit = 1 + rng.normal(0, 0.21, (n, 6, 8)); jit[:, 0] = jit[:, 0].mean(1, keepdims=True); sc = rng.uniform(0.72, 1.3, (n, 1, 1, 3)) * [1, 1, 0.8]; a = rng.uniform(0, 6.3, n); q = d[None] * jit[..., None] * sc * r[:, None, None, None]; ca, sa = np.cos(a)[:, None, None], np.sin(a)[:, None, None]; q = np.stack([q[..., 0] * ca - q[..., 1] * sa, q[..., 0] * sa + q[..., 1] * ca, q[..., 2]], -1); c = np.column_stack([p * size, zz + r * 0.05]); V = c[:, None, None] + q
        ii = np.arange(n * 48).reshape(n, 6, 8); jj = np.roll(ii, -1, 2); f = np.stack([ii[:, :-1], ii[:, 1:], jj[:, 1:], jj[:, :-1]], -1); to = np.broadcast_to(np.clip(rng.normal(1.04, 0.10, n), 0.7, 1.4)[:, None, None], (n, 6, 8)); G2 = Geo(); G2.add(V, f, np.stack([to, to * 0, to * 0], -1)); v3, f3, c3 = wrap(G2.get(), size); g.add(v3, f3, c3)
    mesh(g.get(), material(0)); sun(s, 0.9, 0.9, 0.6, 0.5); r = shoot(s, (size / 2, size / 2, 12), (0, 0, 0), size, size, A.px, A.px, False); lum, z, n = r['rgba'], r['z'], r['n']
    save('soil_t', norm(lum[..., 0]), n[..., 0] * 0.5 + 0.5, n[..., 1] * 0.5 + 0.5, (z - z.min()) / (np.percentile(z, 99.9) - z.min()))


def job_straw():
    l, z, n, q = tile('straw', 1.0, straw, ground=0.0, trans=0.15, light=0.7); rk = np.clip(q[..., 1], 0, 1); cov = np.sort(rk.ravel()); eq = np.searchsorted(cov, rk) / rk.size; bare = rk > 0.985; print('covered', 1 - bare.mean()); m = l[~bare].mean(); save('straw_t', np.clip(l / m * 0.5, 0, 1), n[..., 0] * 0.5 + 0.5, n[..., 1] * 0.5 + 0.5, np.where(bare, 1, eq))


def grid(rng, size, row, plant, jitter=0.25, turn=0):
    a = np.arange(round(size / row)) * row + row / 2; b = np.arange(round(size / plant)) * plant + plant / 2; p = np.stack(np.meshgrid(b, a), -1).reshape(-1, 2); return p + rng.normal(0, 1, p.shape) * [plant * jitter, row * jitter * 0.45]


def canopy(name, size, build):
    l, z, n, q = tile(name, size, build, ground=0.0, light=0.9); h = np.clip((z - np.percentile(z, 0.5)) / (np.percentile(z, 99.8) - np.percentile(z, 0.5)), 0, 1); save(name + '_t', norm(l), np.clip(q[..., 2], 0, 1), n[..., 0] * 0.5 + 0.5, h)


def job_green(): canopy('green', 1.2, lambda g, r: grass(g, r, grid(r, 1.2, 0.15, 0.028, 0.6), 0.75, 'green'))
def job_ricecan(): canopy('ricecan', 1.2, lambda g, r: grass(g, r, grid(r, 1.2, 0.15, 0.030, 0.6), 0.9, 'rice'))
def job_wheatcan(): canopy('wheatcan', 1.2, lambda g, r: grass(g, r, grid(r, 1.2, 0.15, 0.022, 0.6), 0.9, 'wheat'))
def job_broadcan(): canopy('broadcan', 2.4, lambda g, r: broad(g, r, grid(r, 2.4, 0.4, 0.24, 0.25), 0.5))


def card(name, width, depth, height, build, spp=None, zoom=1.0, trans=0.4):
    """Side view of a strip of canopy. Plants near the left and right edges are repeated so that cards tile sideways."""
    rng = np.random.default_rng(len(name) * 13 + ord(name[1])); s = scene(spp or A.spp); g = Geo(); build(g, rng); v, f, c = g.get(); V, F, C, n = [], [], [], 0
    for dx in (-1, 0, 1): V.append(v + [dx * width, 0, 0]); F.append(f + n); C.append(c); n += len(v)
    geo = (np.concatenate(V), np.concatenate(F), np.concatenate(C)); mesh(geo, material(trans)); k = np.array([[-9, -9, 0], [9, -9, 0], [9, 9, 0], [-9, 9, 0]], float); fl = mesh((k, np.array([[0, 1, 2, 3]]), np.array([[0.5, 0, 0]] * 4)), material(0)); fl.visible_camera = False; sun(s, 1.2, 0.9, 0.5, 0.6)
    px = A.px // 2; py = round(px * height / width); cam = ((width / 2, -9, height / 2), (math.pi / 2, 0, 0)); r = shoot(s, *cam, width, height, px, py, True); cb = r['rgba']; al = np.clip(cb[..., 3], 0, 1); l = cb[..., 0] / np.maximum(al, 1e-3)
    fm = flat(); [o.data.materials.clear() or o.data.materials.append(fm) for o in bpy.data.objects if o.type == 'MESH']; s.cycles.samples = 16; s.cycles.use_denoising = False; q = shoot(s, *cam, width, height, px, py, True)['rgba']; ki = np.clip(q[..., 2] / np.maximum(q[..., 3], 1e-3), 0, 1)
    # Bleed colour into transparent texels so that mipmaps do not darken the edges.
    w = al + 1e-4; bl = lambda x: np.where(al > 0.5, x, sum(gaussian_filter(x * w, k) / gaussian_filter(w, k) for k in (2, 8)) / 2); save(name + '_c', norm(bl(l), al), bl(ki), np.linspace(1, 0, py)[:, None] * np.ones((1, px)), al)


def strip(rng, w, d, n): return np.column_stack([rng.uniform(0, w, n), rng.uniform(-d / 2, d / 2, n)])
def job_c_green(): card('green', 1.0, 0.22, 1.0, lambda g, r: grass(g, r, strip(r, 1, 0.22, 95), 0.98, 'green'))
def job_c_rice(): card('rice', 1.0, 0.22, 1.0, lambda g, r: grass(g, r, strip(r, 1, 0.22, 80), 0.98, 'rice'))
def job_c_wheat(): card('wheat', 1.0, 0.22, 1.0, lambda g, r: grass(g, r, strip(r, 1, 0.22, 95), 0.95, 'wheat'))
def job_c_broad(): card('broad', 1.0, 0.4, 1.0, lambda g, r: broad(g, r, strip(r, 1, 0.3, 7) * [1, 1], 1.0, 0.13, 100))
def job_c_tall(): card('tall', 1.0, 0.4, 1.0, lambda g, r: tall(g, r, np.column_stack([(np.arange(5) + 0.5 + r.normal(0, 0.15, 5)) / 5, r.uniform(-0.1, 0.1, 5)]), 0.96))
def job_c_stub(): card('stub', 1.0, 0.25, 1.0, lambda g, r: stubble(g, r, np.column_stack([(np.arange(18) % 9 + 0.5 + r.normal(0, 0.12, 18)) / 9, np.repeat([-0.1, 0.1], 9)]), 0.40))


def twig(g, rng, kind):
    """A leafy branch end that fills most of a 1 x 1 frame, seen from the side."""
    n = 90 if kind == 'broad' else 70; root = np.column_stack([rng.normal(0.5, 0.13, n), rng.normal(0, 0.15, n), rng.normal(0.5, 0.12, n)]); a = rng.uniform(0, 6.283, n); L = rng.uniform(0.12, 0.34, n); d = unit(np.stack([np.cos(a), rng.normal(0, 0.5, n), np.sin(a)], -1)); t = np.linspace(0, 1, 6); sag = 0.15 if kind == 'broad' else 0.45
    c = root[:, None] + d[:, None] * (L[:, None] * t)[..., None]; c[..., 2] -= sag * t ** 2 * L[:, None]; tubes(g, c, 0.0045 * (1 - 0.8 * t)[None], 0.4, 0.0, 1.0, 5); m = 20 if kind == 'broad' else 24
    q = rng.uniform(0.1, 1.02, (n, m)); i = np.minimum(4, (q * 5).astype(int)); fr = np.clip(q * 5 - i, 0, 1.1)[..., None]; nn = np.arange(n)[:, None]; p = (c[nn, i] * (1 - fr) + c[nn, i + 1] * fr).reshape(-1, 3); k = len(p); az = rng.uniform(0, 6.283, k); t = np.linspace(0, 1, 6)
    if kind == 'broad': LL = rng.uniform(0.045, 0.08, k); cu, s, w = leaves(rng, p, LL, LL * 0.5, rng.uniform(0.5, 1.7, k), rng.uniform(0.2, 0.9, k), 6, az, 1.0); w = (LL * 0.55)[:, None] * np.sin(np.pi * np.clip(t * 0.94 + 0.03, 0, 1)) ** 0.8
    else: LL = rng.uniform(0.09, 0.17, k); cu, s, w = leaves(rng, p, LL, LL * 0.14, rng.uniform(1.7, 2.6, k), rng.uniform(0.1, 0.6, k), 6, az, 0.8)
    keep = ((cu[..., 0] > 0.01) & (cu[..., 0] < 0.99) & (cu[..., 2] > 0.01) & (cu[..., 2] < 0.99)).all(1); ribbons(g, cu[keep], s[keep], w[keep], np.clip(rng.normal(1, 0.16, keep.sum()), 0.6, 1.5), 0.0, np.clip(rng.uniform(-6, 1, keep.sum()), 0, 1), 0.2)
def job_c_leafb(): card1('leafb', 'broad')
def job_c_leafn(): card1('leafn', 'narrow')
def card1(name, kind):
    global Geo; card(name, 1.0, 1.0, 1.0, lambda g, r: (twig(g, r, kind)), trans=0.45)


JOBS = {k[4:]: v for k, v in list(globals().items()) if k.startswith('job_')}
for n in (A.names or JOBS): JOBS[n]()
