"""Compares noise and detail in the pictures QualityTestActivity took. Usage: python quality-report.py <folder>

Noise: how much the same point changes between shots of a still scene. Detail: fine structure left in the average of
the shots, where the noise is mostly gone. Lower noise with equal detail is better.
"""
import collections, glob, os, sys
import numpy as np
from PIL import Image


def blur(a, r):
    """Box blur with a square of 2r+1 points."""
    for axis in (0, 1):
        wide = np.pad(a, [(r + 1, r) if i == axis else (0, 0) for i in (0, 1)], mode='edge')
        total = np.cumsum(wide, axis=axis, dtype=np.float64)
        n = a.shape[axis]
        a = (np.take(total, range(2 * r + 1, n + 2 * r + 1), axis) - np.take(total, range(n), axis)) / (2 * r + 1)
    return a.astype(np.float32)

groups = collections.defaultdict(list)
for path in sorted(glob.glob(os.path.join(sys.argv[1], '*-*.*'))):
    if path.endswith(('.y', '.jpg')):
        groups[os.path.basename(path).rsplit('-', 1)[0]].append(path)
for name, paths in groups.items():
    if paths[0].endswith('.y'):
        shots = [np.fromfile(p, np.uint8).reshape(-1, 2560 if os.path.getsize(p) == 2560 * 1440 else 1920).astype(np.float32) for p in paths]
    else:
        shots = [np.asarray(Image.open(p).convert('L'), np.float32) for p in paths]
    # Brightness can drift a little between shots; that is not noise.
    shots = [s - blur(s, 32) + shots[0].mean() for s in shots]
    pairs = [(a - b)[64:-64, 64:-64] for a, b in zip(shots, shots[1:])]
    # The median over blocks leaves out anything that moved.
    size = 32
    blocks = [np.sqrt((p[:p.shape[0] // size * size, :p.shape[1] // size * size].reshape(p.shape[0] // size, size, -1, size) ** 2).mean((1, 3)) / 2) for p in pairs]
    noise = np.median(blocks)
    mean = np.mean(shots, axis=0)
    fine = mean - blur(blur(mean, 2), 2)
    left = noise ** 2 / len(shots)
    detail = np.sqrt(max(0, float((fine[64:-64, 64:-64] ** 2).mean()) - left))
    print(f'{name:24} noise {noise:5.2f}  detail {detail:5.2f}  shots {len(shots)}  {os.path.getsize(paths[0]) / 1e6:.1f} MB')
