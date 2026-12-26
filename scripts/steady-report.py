"""Reads what SteadyTestActivity measured and says whether a stabilization key works (docs/stabilization-plan.md).

python scripts/steady-report.py <folder with the csv files>

Roll is the most reliable line: how far away things are does not change it.

"gain" is how far the picture moved compared with what the gyroscope felt: about 1 without stabilization, clearly
lower when it works. "offset" is how much later the gyroscope must be read to fit the picture.
"""
import csv, sys
from pathlib import Path
import numpy as np

FOCAL = 4.09 / (5.22 * 9 / 16) * 270  # lens in pixels of the 270 wide test picture (full-width 16:9 video)


def table(path):
    with open(path) as f:
        rows = [r for r in csv.reader(f)][1:]
    return np.array([[float(v) for v in r] for r in rows if len(r) == len(rows[0])]) if rows else np.empty((0, 5))


def fit(frames, gyro, axis, column):
    """`axis` is the column: 1 is x, 2 is y. Best offset (ms), gain and correlation between picture movement and gyroscope."""
    t = (gyro[:, 0] - gyro[0, 0]) / 1e9
    angle = np.concatenate([[0], np.cumsum((gyro[1:, axis] + gyro[:-1, axis]) / 2 * np.diff(t))])
    at = (frames[:, 0] - gyro[0, 0]) / 1e9
    moved = frames[1:, column] / (1 if column == 5 else FOCAL)  # column 5 is the roll, already an angle
    good = (frames[1:, 3] > 0.5) & (np.diff(at) < 0.05) & (at[:-1] > 0.1) & (at[1:] < t[-1] - 0.1)
    best = (0, 0, 0, 0)
    for ms in np.arange(-80, 81, 1.0):
        turned = np.diff(np.interp(at + ms / 1000, t, angle))
        x, y = turned[good], moved[good]
        if len(x) < 30 or x.std() == 0 or y.std() == 0:
            continue
        r = np.corrcoef(x, y)[0, 1]
        if abs(r) > abs(best[2]):
            best = (ms, abs(np.dot(x, y) / np.dot(x, x)), r, np.degrees(x.std()) * 30)
    return best


def main(folder):
    for path in sorted(Path(folder).glob("*-frames.csv")):
        name = path.name[: -len("-frames.csv")]
        frames, gyro = table(path), table(path.with_name(name + "-gyro.csv"))
        if len(frames) < 30 or len(gyro) < 100:
            print(f"{name}: not enough data ({len(frames)} frames, {len(gyro)} gyroscope values)")
            continue
        steps = np.diff(gyro[:, 0]) / 1e6
        late = (gyro[:, 4] - gyro[:, 0]) / 1e6
        seen = (frames[:, 4] - frames[:, 0]) / 1e6
        print(f"{name}: {len(frames)} frames; gyroscope {1000 / np.median(steps):.0f} a second, largest gap {steps.max():.0f} ms, "
              f"arrives {np.median(late):.1f} ms late (worst {np.percentile(late, 99):.1f}); picture on screen after {np.median(seen):.0f} ms")
        for label, axis, column in (("sideways", 2, 1), ("up-down", 1, 2), ("roll", 3, 5)):
            ms, gain, r, speed = fit(frames, gyro, axis, column)
            print(f"   {label}: gain {gain:.2f}, fit {abs(r):.2f}, offset {ms:.0f} ms, shake {speed:.1f} degrees a second"
                  + ("" if abs(r) > 0.7 else "  (too little movement or no match)"))


if __name__ == "__main__":
    main(sys.argv[1])
