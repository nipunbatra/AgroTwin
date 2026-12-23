"""Pack baked PNGs into grey 2 x 2 WebP sheets (R, G / B, A), which keeps every channel free of colour subsampling.

    python scripts/assets/pack.py baked_dir src/assets
"""
import pathlib
import sys

import cv2
import numpy as np

src, dst = map(pathlib.Path, sys.argv[1:3])
for f in sorted(src.glob('*_[tc].png')):
    b, g, r, a = cv2.split(cv2.imread(str(f), -1)); q = 74 if f.stem.endswith('_t') else 84
    sheet = np.vstack([np.hstack([r, g]), np.hstack([b, a])]); o = dst / f'{f.stem}.webp'; cv2.imwrite(str(o), cv2.merge([sheet] * 3), [cv2.IMWRITE_WEBP_QUALITY, q]); print(o.name, sheet.shape, o.stat().st_size // 1024, 'KB')
