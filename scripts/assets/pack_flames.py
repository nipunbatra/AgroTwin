"""python pack_flames.py out.raw flames.webp : 8 x 4 sheet from the raw frames of flames.c."""
import sys
import cv2
import numpy as np
a = np.fromfile(sys.argv[1], np.uint8).reshape(32, 192, 128).astype(float); x = np.abs(np.linspace(-1, 1, 128)); a *= np.clip((1 - x) / 0.18, 0, 1)[None, None]; a *= np.clip(np.arange(192) / 30, 0, 1)[None, :, None]
s = np.vstack([np.hstack(a[i * 8:i * 8 + 8]) for i in range(4)]).astype(np.uint8); cv2.imwrite(sys.argv[2], cv2.merge([s] * 3), [cv2.IMWRITE_WEBP_QUALITY, 82])
