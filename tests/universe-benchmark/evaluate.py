"""Objective image metrics over capture.mjs stills. They support looking, never replace it.

usage: python tests/universe-benchmark/evaluate.py [captures_dir]

Each metric, what it can tell you, and what it cannot:
  clipped     pixels with all channels >= 250. Flags blown glow. Cannot judge whether
              a bright area below the threshold looks washed out.
  spread      p95-p5 luminance of foreground pixels. Tonal depth. A noisy image also scores high.
  edges       pixels with a strong luminance step. Detail or clutter; it cannot tell which.
  coverage    pixels that differ from the theme canvas. Fill, not composition.
  purity      of each note's 10 nearest screen neighbours, the share in the same cluster,
              from projected positions (the sidecar), with the chance level beside it.
              Geometry only: ignores occlusion, colour and whether a viewer perceives groups.
  palette     mean CIE76 distance of foreground pixels to the nearest family token.
              Legitimate blends and shading of tokens also count as distance.
  shimmer     pixels changing strongly under a 1/240 s camera step. Aliasing sensitivity
              mixed with real motion, so it is comparable only at matching times, and
              arms with different layouts move different content. Not a video judgement.
"""

import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
TOKENS = json.loads((ROOT / "brand" / "family-tokens.json").read_text())


def lab(rgb):
    c = rgb / 255.0
    c = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    xyz = c @ np.array([[0.4124, 0.2126, 0.0193], [0.3576, 0.7152, 0.1192], [0.1805, 0.0722, 0.9505]])
    xyz /= [0.95047, 1.0, 1.08883]
    f = np.where(xyz > 0.008856, np.cbrt(xyz), 7.787 * xyz + 16 / 116)
    return np.stack([116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])], -1)


def rgb(value):
    return np.array([int(value[i:i + 2], 16) for i in (1, 3, 5)], float)


def load(path):
    return np.asarray(Image.open(path).convert("RGB"), float)


def luma(image):
    return image @ np.array([0.2126, 0.7152, 0.0722])


def purity(notes, k=10, limit=1500):
    if len(notes) <= k:
        return None, None
    data = np.array(notes, float)
    data = data[:: max(1, len(data) // limit)]
    points, cluster = data[:, :2], data[:, 2]
    distance = ((points[:, None] - points[None]) ** 2).sum(-1)
    np.fill_diagonal(distance, np.inf)
    near = np.argpartition(distance, k, axis=1)[:, :k]
    share = np.unique(cluster, return_counts=True)[1] / len(cluster)
    return float((cluster[near] == cluster[:, None]).mean()), float((share ** 2).sum())


def measure(path):
    side = json.loads(path.with_suffix(".json").read_text())
    image = load(path)
    light = luma(image)
    background = rgb(TOKENS["night" if side["theme"] == "night" else "ivory"])
    foreground = np.abs(image - background).max(-1) > 10
    gradient = np.hypot(*np.gradient(light))
    jitter = path.with_name(path.stem + "-jitter.png")
    tokens = lab(np.array([rgb(v) for v in TOKENS.values()]))
    sample = image[foreground][:: max(1, int(foreground.sum()) // 20000)]
    same, chance = purity(side["notes"])
    return {
        "image": path.name,
        "arm": side["arm"],
        "count": side["count"],
        "theme": side["theme"],
        "t": side["t"],
        "clipped": float((image >= 250).all(-1).mean()),
        "spread": float(np.subtract(*np.percentile(light[foreground], [95, 5]))) if len(sample) else 0.0,
        "edges": float((gradient > 12).mean()),
        "coverage": float(foreground.mean()),
        "purity": same,
        "purity_chance": chance,
        "palette": float(np.sqrt(((lab(sample)[:, None] - tokens[None]) ** 2).sum(-1)).min(1).mean()) if len(sample) else None,
        "shimmer": float((np.abs(light - luma(load(jitter))) > 24).mean()) if jitter.exists() else None,
    }


def main():
    folder = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / ".tmp" / "universe-benchmark" / "captures"
    stills = sorted(p for p in (folder / "stills").glob("*.png") if not p.stem.endswith("-jitter"))
    if not stills:
        raise SystemExit(f"no stills under {folder}")
    rows = [measure(p) for p in stills]
    names = ["clipped", "spread", "edges", "coverage", "purity", "purity_chance", "palette", "shimmer"]
    groups = {}
    for row in rows:
        groups.setdefault((row["count"], row["theme"], row["arm"]), []).append(row)
    summary = []
    for (count, theme, arm), members in sorted(groups.items()):
        means = {n: float(np.mean([m[n] for m in members if m[n] is not None] or [np.nan])) for n in names}
        summary.append({"count": count, "theme": theme, "arm": arm, "stills": len(members), **means})
    (folder / "metrics.json").write_text(json.dumps({"synthetic": True, "summary": summary, "stills": rows}, indent=1))
    table = ["Synthetic data. Means over stills; see evaluate.py for what each metric cannot tell you.", "",
             "| notes | theme | arm | " + " | ".join(names) + " |", "|" + " --- |" * (len(names) + 3)]
    table += [f"| {s['count']} | {s['theme']} | {s['arm']} | " + " | ".join(f"{s[n]:.3f}" for n in names) + " |" for s in summary]
    (folder / "metrics.md").write_text("\n".join(table) + "\n")
    print("\n".join(table))


if __name__ == "__main__":
    main()
