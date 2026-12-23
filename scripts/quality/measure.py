"""Measure one version of AgroTwin and add it to the history.

    npm run quality                 measure and record the version in package.json
    npm run quality -- --trial      print the results without recording them

Renders fixed views of the built site in headless Chrome and compares their image
statistics with photographs. Generates cloud-free Sentinel-2-like images on fixed
dates and compares their structure with a real Sentinel-2 scene of farmland. Counts
geometry and runs the tests. Results go to src/data/quality.json and public/quality/.
The method follows OpenKiln (https://github.com/nipunbatra/openkiln).

Needs: pip install playwright opencv-python-headless numpy scipy
"""
import argparse
import base64
import functools
import gzip
import hashlib
import http.server
import json
import pathlib
import subprocess
import tempfile
import threading

import cv2
import numpy as np
from playwright.sync_api import sync_playwright

import satellite
from features import Photographs, prepare, readable, vector

ROOT = pathlib.Path(__file__).resolve().parents[2]
HISTORY = ROOT / 'src/data/quality.json'
SHOTS = ROOT / 'public/quality'
W, H = 1440, 960

G = "ground({},{},{},{},{})"    # x, z, yaw, pitch, eye height
D = "drone({},{},{},{},{})"     # target x, target z, distance, elevation, azimuth
# name, title, day of simulation (fraction = time of day), camera. World: Punjab, mixed residue practices, seed 7.
VIEWS = [
    ('rice', 'Standing rice, eye level', 345 + 10 / 24, G.format(-20, -20, 0.35, -0.16, 1.7)),
    ('transplanting', 'Transplanting in standing water', 262 + 14.5 / 24, "near(16,.36,2.4)"),
    ('harvest', 'Combine harvest', 397 + 12.6 / 24, "near(26,.42,.9)"),
    ('straw', 'Loose straw and stubble', 399 + 11 / 24, G.format(-10, -30, 2.6, -0.30, 1.7)),
    ('fire', 'Residue fire', 738 + 17.35 / 24, D.format(-39, 152, 105, 0.36, 2.2)),
    ('burned', 'Partly burned field', 405 + 11 / 24, D.format(3, -80, 215, 0.62, 0.6)),
    ('wheat', 'Ripening wheat, eye level', 560 + 9.5 / 24, G.format(20, -60, 1.2, -0.12, 1.7)),
    ('village', 'Village and lanes', 405 + 9.5 / 24, D.format(-215, -165, 150, 0.42, 0.9)),
    ('landscape', 'Landscape from the air', 405 + 10 / 24, D.format(0, 0, 520, 0.36, 0.5)),
    ('overhead', 'Overhead', 405 + 11 / 24, "top(0,-40,330)"),
]
# Displayed only: enlarged synthetic satellite images of the same scene.
SATS = [('sat1', 'Satellite, 1 m', 'vhr', 405), ('sat3', 'Satellite, 3 m', 'planet', 405), ('sat10', 'Satellite, 10 m', 's2', 405)]
S2_DAYS = [262, 300, 345, 392, 405, 425, 500, 545, 562, 590, 740, 760]
SETUP = """() => {
  const a = window.agrotwin, v = a.v; a.stop && a.stop(); v.reduce = true; v.goal = null;
  window.sel = () => { v.sel.visible = false; v.goal = null; v.following = false; v.dirty = true; };
  window.ground = (x, z, yaw, p, h) => { v.setMode('ground'); v.gx = x; v.gz = z; v.yaw = yaw; v.pitch = p; v.eyeH = h; sel(); };
  window.drone = (x, z, d, el, az) => { v.setMode('drone'); v.target.set(x, 0, z); v.dist = d; v.el = el; v.az = az; sel(); };
  window.top_ = (x, z, d) => { v.setMode('nadir'); v.target.set(x, 0, z); v.dist = d; v.el = 1.5605; v.az = 0; sel(); };
  window.near = (d, el, az) => { const f = v.sides[0].follow || v.target; drone(f.x, f.z, d, el, az); v.target.y = 0.8; };
}"""
SHOOT = """(js) => {
  const v = agrotwin.v, r = v.r; v.resize(%d, %d, 1); (0, eval)(js.replace(/^top\\(/, 'top_(')); v.clock = 40;
  for (let i = 0; i < 2; i++) v.frame(0, true);
  const i = r.info.render, o = { triangles: i.triangles, calls: i.calls, url: v.canvas.toDataURL('image/png') }; v.target.y = 0; return o;
}""" % (W, H)
SCENE = """() => {
  let triangles = 0, instances = 0, meshes = 0; agrotwin.v.scene.traverse((o) => { if (!o.isMesh || !o.geometry) return; const g = o.geometry, n = (g.index ? g.index.count : g.attributes.position.count) / 3, k = o.isInstancedMesh ? o.count : g.isInstancedBufferGeometry ? g.instanceCount : 1; triangles += n * k; meshes++; if (k > 1) instances += k; });
  return { triangles: Math.round(triangles), instances, meshes, textures: agrotwin.v.r.info.memory.textures };
}"""
IMAGE = """async ([sensor, day]) => { const a = agrotwin, im = await a.ea.ask('img', { cfg: a.cfg, sensor, day, obs: a.obs, bands: ['B2', 'B3', 'B4', 'B8'], clear: true }, 'q'); return { w: im.bands.B4.w, h: im.bands.B4.h, d: ['B2', 'B3', 'B4', 'B8'].map((b) => Array.from(im.bands[b].d)) }; }"""


# Displayed only: one field from standing crop to tillage, from the air and in every sensor.
SHEET = """async () => { const a = agrotwin; a.setMode('fire'); const r = await a.panels.fire.export(240); window.cam = [a.v.target.x, a.v.target.z, a.v.dist, a.v.el, a.v.az]; return r; }"""


def sheet(pg, folder):
    png = lambda u: cv2.imdecode(np.frombuffer(base64.b64decode(u.split(',')[1]), np.uint8), 1)
    r = pg.evaluate(SHEET); air = []
    for s in r['stages']:
        pg.evaluate('(t) => agrotwin.setT(t, true)', s['t']); pg.wait_for_timeout(300); pg.wait_for_function('!agrotwin.e3.busy'); pg.wait_for_timeout(200)
        img = png(pg.evaluate(SHOOT, 'drone(...cam)')['url']); h, w = img.shape[:2]; air.append(cv2.resize(img[:, (w - h) // 2:(w + h) // 2], (240, 240), interpolation=cv2.INTER_AREA))
    rows = [('drone', 'From the air', '3D view', 'Flames, smoke and the ground', air)] + [(k['id'], k['title'], k['res'], k['see'], [png(u) for u in c]) for k, c in zip(r['rows'], r['cells'])]
    for i, _, _, _, c in rows: cv2.imwrite(str(folder / f'stage-{i}.webp'), np.hstack([np.pad(x, ((0, 0), (0, 0 if j == len(c) - 1 else 6), (0, 0)), constant_values=255) for j, x in enumerate(c)]), [cv2.IMWRITE_WEBP_QUALITY, 80])
    print('  Fire sheet', flush=True)
    return {'field': r['field'], 'stages': [[s['label'], s['when']] for s in r['stages']], 'rows': [list(x[:4]) for x in rows]}


def fingerprint(root):
    """Hash of the code that decides what is drawn and simulated. tests/release.test.ts computes the same."""
    h = hashlib.sha256()
    for d in ('src/config', 'src/landscape', 'src/observe', 'src/render', 'src/sim', 'src/spectral'):
        for f in sorted((root / d).rglob('*'), key=lambda f: f.relative_to(root).as_posix()):
            if f.is_file(): h.update(f.relative_to(root).as_posix().encode()); h.update(f.read_bytes())
    return h.hexdigest()[:16]


def serve(folder):
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a): pass
    s = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=str(folder)))
    threading.Thread(target=s.serve_forever, daemon=True).start()
    return f'http://127.0.0.1:{s.server_port}/'


def display(cube, px):
    """Same stretch as the application, enlarged without interpolation, cropped to 3:2."""
    f = lambda b, hi: np.clip(np.maximum(0, b - 0.012) / hi, 0, 1) ** 0.72 * 255
    img = np.dstack([f(cube[0], 0.215), f(cube[1], 0.255), f(cube[2], 0.29)]).astype(np.uint8); h = img.shape[0]; img = img[h // 6:h // 6 + h * 2 // 3]
    return cv2.resize(img, (px, px * 2 // 3), interpolation=cv2.INTER_NEAREST if img.shape[1] < px else cv2.INTER_AREA)


def render(dist, only, sats=True, folder=None):
    out, cubes, flat, stages = [], [], [], None
    with sync_playwright() as p:
        b = p.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        pg = b.new_page(viewport={'width': 900, 'height': 700}, reduced_motion='reduce'); pg.set_default_timeout(300000)
        errors = []; pg.on('pageerror', lambda e: errors.append(str(e))); pg.on('console', lambda m: errors.append(m.text[:600]) if m.type == 'error' and 'favicon' not in m.text and '404' not in m.text else None)
        pg.goto(serve(dist)); pg.wait_for_function('window.agrotwin && agrotwin.w'); pg.evaluate('() => window.agrotwinReady || 0'); pg.evaluate(SETUP)
        # Keep the page's own loop from drawing between captures.
        pg.evaluate('() => { const v = agrotwin.v, f = v.frame.bind(v); v.frame = (d, force) => force ? f(d, true) : false; }')
        day = None
        for name, title, t, js in VIEWS:
            if only and name not in only: continue
            if t != day: pg.evaluate('(t) => agrotwin.setT(t, true)', t); day = t; pg.wait_for_timeout(300); pg.wait_for_function('!agrotwin.e3.busy'); pg.wait_for_timeout(200)
            r = pg.evaluate(SHOOT, js); img = cv2.imdecode(np.frombuffer(base64.b64decode(r.pop('url').split(',')[1]), np.uint8), 1)
            out.append((name, title, img, r)); print(f'  {title}', flush=True)
        scene = pg.evaluate(SCENE)
        if sats:
            get = lambda s, d: (lambda r: np.array(r['d'], np.float32).reshape(4, r['h'], r['w']))(pg.evaluate(IMAGE, [s, d]))
            for name, title, s, d in SATS: flat.append((name, title, display(get(s, d), 1080)))
            cubes = [get('s2', d) for d in S2_DAYS]
        if folder and pg.evaluate('() => !!(agrotwin.panels.fire && agrotwin.panels.fire.export)'): stages = sheet(pg, folder)
        b.close()
    if errors: raise SystemExit('Page errors: ' + '; '.join(errors))
    return out, scene, flat, cubes, stages


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--dist', default=str(ROOT / 'dist')); ap.add_argument('--source', default=str(ROOT), help='source tree the build came from')
    ap.add_argument('--version', default=json.loads((ROOT / 'package.json').read_text())['version'])
    ap.add_argument('--trial', action='store_true'); ap.add_argument('--views', default='', help='comma-separated, for quick trials'); ap.add_argument('--out', default='/tmp/agrotwin-trial')
    a = ap.parse_args(); only = [v for v in a.views.split(',') if v]

    ref, real = (np.load(pathlib.Path(__file__).with_name(f)) for f in ('photographs.npz', 'real_s2.npz'))
    photos, scenes = Photographs(ref['vectors'].astype(float)), Photographs(real['vectors'].astype(float))
    names, snames = [[str(n) for n in r['names']] for r in (ref, real)]
    folder = pathlib.Path(a.out) if a.trial else SHOTS / a.version; folder.mkdir(parents=True, exist_ok=True)
    shots, scene, flat, cubes, stages = render(pathlib.Path(a.dist), only, not only or 's2' in only, folder if not only or 'sheet' in only else None)
    views = {}
    save = lambda n, img: cv2.imwrite(str(folder / f'{n}.webp'), img, [cv2.IMWRITE_WEBP_QUALITY, 82])
    for name, title, img, info in shots:
        im = prepare(img); save(name, cv2.resize(img, (1080, 720), interpolation=cv2.INTER_AREA))
        views[name] = {'distance': round(float(photos.distance(vector(im))[0]), 2), **{k: round(float(v), 2) for k, v in readable(im).items()}, **info}
        print(name, views[name])
    for name, title, img in flat: save(name, img)
    med = lambda k: round(float(np.median([v[k] for v in views.values()])), 2)
    entry = {'version': a.version, 'source': fingerprint(pathlib.Path(a.source)), 'image': {k: med(k) for k in ['distance', *names]}, 'views': views}
    if cubes:
        d = [float(scenes.distance(satellite.structure(c))[0]) for c in cubes]; r = [satellite.readable(c) for c in cubes]
        entry['satellite'] = {'distance': round(float(np.median(d)), 2), 'worst': round(max(d), 2), **{k: round(float(np.median([q[k] for q in r])), 2) for k in snames}}
        print('satellite', entry['satellite'], [round(x, 2) for x in d])
    if only: return
    size = sum(len(gzip.compress(f.read_bytes())) for f in pathlib.Path(a.dist).rglob('*') if f.suffix in ('.js', '.css', '.html') and 'progress' not in f.name) + sum(f.stat().st_size for f in pathlib.Path(a.dist).rglob('*') if f.suffix in ('.webp', '.jpg', '.png') and 'quality' not in f.parts)
    entry |= {'geometry': {**scene, 'drawn': views['landscape']['triangles'], 'calls': views['landscape']['calls']}, 'download': round(size / 1e6, 2)}
    report = pathlib.Path(tempfile.mkdtemp()) / 'tests.json'
    subprocess.run(['npx', 'vitest', 'run', '--exclude', 'tests/release.test.ts', '--reporter=json', f'--outputFile={report}'], cwd=a.source, capture_output=True)
    t = json.loads(report.read_text()); entry['tests'] = {'passed': t['numPassedTests'], 'of': t['numTotalTests']}
    print(json.dumps({k: v for k, v in entry.items() if k != 'views'}))
    c = next(r for r in json.loads((pathlib.Path(a.source) / 'docs/inference_check.json').read_text())['byScenario'] if r['scenario'] == 'all'); entry['inference'] = {'right': c['correct'], 'wrong': c['wrong'], 'open': c['notIdentifiable']}
    if a.trial: return

    hist = json.loads(HISTORY.read_text()) if HISTORY.exists() else {}
    q = lambda x: [round(float(np.percentile(x, p)), 2) for p in (5, 50, 95)]
    for key, model, r, nm in (('photographs', photos, ref, names), ('sentinel', scenes, real, snames)):
        hist[key] = {'n': len(r['vectors']), 'distance': q(model.distance(r['vectors'].astype(float))), **{k: q(r['readable'][:, i]) for i, k in enumerate(nm)}}
    if stages: hist['sheet'] = {'version': a.version, **stages}
    hist['views'] = [[n, t] for n, t, *_ in VIEWS]; hist['satellites'] = [[n, t] for n, t, *_ in SATS]
    old = {e['version']: e for e in hist.get('versions', [])}
    if 'speed' in old.get(a.version, {}): entry['speed'] = old[a.version]['speed']
    old[a.version] = entry; hist['versions'] = sorted(old.values(), key=lambda e: [int(x) for x in e['version'].split('.')])
    HISTORY.parent.mkdir(exist_ok=True); HISTORY.write_text(json.dumps(hist, indent=1) + '\n')


if __name__ == '__main__':
    main()
