"""Statistics used to compare synthetic Sentinel-2 images with a real one.

Works on 72 x 72 pixel patches (720 m) of 10 m surface reflectance in green, red
and near infrared. The distance uses structure only: variation inside fields, spatial
correlation, how peaked the edges are, grain and how the bands vary together at
short range. Mean levels and the contrast between fields are left out, because
they follow the cropping calendar: fields in Punjab are nearly synchronous, those
in the reference scene are not. Contrast is still reported by name.

    python3 scripts/quality/satellite.py scene.tif 3 2 1 4 [7 6 5 8 ...]

builds real_s2.npz from a real scene. The numbers are the 1-based positions of
blue, green, red and near infrared, repeated for each date. Digital numbers are
divided by 10000. Patches with more than a fifth of forest or water are skipped.
"""
import pathlib
import sys

import numpy as np
from scipy.ndimage import uniform_filter

P = 72
NAMES = ['spread', 'inner', 'edges', 'slope', 'grain']


def _slope(x):
    w = np.hanning(P); f = np.abs(np.fft.fftshift(np.fft.fft2((x - x.mean()) * np.outer(w, w)))) ** 2
    v, u = np.indices(f.shape); r = np.hypot(u - P // 2, v - P // 2).astype(int)
    a = np.bincount(r.ravel(), f.ravel()) / np.bincount(r.ravel()); k = np.arange(2, P // 2)
    return -np.polyfit(np.log(k), np.log(a[k] + 1e-12), 1)[0] / 2


def vector(patch):
    """patch: bands (blue, green, red, nir) x 72 x 72, reflectance."""
    out = []; logs = [np.log(np.clip(b, 0.005, None)) for b in patch[1:]]
    for x in logs:
        m = uniform_filter(x, 3); sd = np.sqrt(np.maximum(0, uniform_filter(x * x, 3) - m * m))[1:-1, 1:-1]
        gx, gy = np.diff(x, axis=1)[:-1], np.diff(x, axis=0)[:, :-1]; g = np.hypot(gx, gy); z = x - x.mean()
        fine = x[1:-1, 1:-1] - m[1:-1, 1:-1]
        out += [np.log(x.std()), np.log(np.percentile(sd, 30)), np.log(np.percentile(sd, 60)), np.log(np.percentile(sd, 92)),
                _slope(x), (z[:, 1:] * z[:, :-1]).mean() / z.var(), (z[:, 5:] * z[:, :-5]).mean() / z.var(),
                np.log((g ** 4).mean() / (g ** 2).mean() ** 2), np.log(fine.std() / x.std())]
    c = np.corrcoef([l.ravel() for l in logs]); f = [(l - uniform_filter(l, 5)).ravel() for l in logs]; cf = np.corrcoef(f)
    return np.array(out + [c[0, 1], c[1, 2], cf[0, 1], cf[1, 2]])


KEEP = [i + 9 * b for b in range(3) for i in (1, 2, 4, 5, 7, 8)] + [29, 30]


def structure(patch):
    """The part of the vector that enters the distance."""
    return vector(patch)[KEEP]


def readable(patch):
    """Values reported by name, from the red band except where stated."""
    v = vector(patch); return {'spread': 100 * np.exp(v[9]), 'inner': 100 * np.exp(v[10]), 'edges': 100 * np.exp(v[12]), 'slope': v[13], 'grain': np.exp(v[17])}


def patches(cube, mask, step=24):
    _, h, w = cube.shape
    for y in range(0, h - P + 1, step):
        for x in range(0, w - P + 1, step):
            if mask[y:y + P, x:x + P].mean() < 0.2: yield cube[:, y:y + P, x:x + P]


if __name__ == '__main__':
    import rasterio
    idx = [int(i) for i in sys.argv[2:]]; dates = [idx[i:i + 4] for i in range(0, len(idx), 4)]
    with rasterio.open(sys.argv[1]) as r: cubes = [r.read(d).astype(float) / 1e4 for d in dates]
    water = np.any([c[3] < c[1] * 1.25 for c in cubes], 0); forest = np.all([c[2] < 0.034 for c in cubes], 0)
    mask = uniform_filter((water | (uniform_filter(forest.astype(float), 5) > 0.6)).astype(float), 3) > 0.3
    ps = [p for c in cubes for p in patches(c, mask)]
    names = NAMES; V = np.array([structure(p) for p in ps]); T = np.array([[readable(p)[k] for k in names] for p in ps])
    np.savez_compressed(pathlib.Path(__file__).with_name('real_s2.npz'), vectors=V.astype(np.float32), readable=T.astype(np.float32), names=names)
    print(len(ps), 'patches,', f'{mask.mean():.0%} of the scene masked'); print(names, np.percentile(T, [5, 50, 95], axis=0).round(2).tolist())
