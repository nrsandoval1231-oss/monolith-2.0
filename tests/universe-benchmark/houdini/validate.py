"""Check a topology file, and a placement against its topology."""

import argparse
import hashlib
import json
import sys
from pathlib import Path

import numpy as np

import muv

UNIVERSE_RADIUS = 30.0
MAX_DRIFT = 0.15
FIXTURE_KEY = "synthetic_test_fixture"


class ValidationError(ValueError):
    pass


def load_topology(path):
    meta, arrays = muv.read(path)
    n = meta.get("count")
    names = meta.get("clusterNames")
    if not isinstance(n, int) or n < 1 or not isinstance(names, list) or not names:
        raise ValidationError("topology meta needs count and clusterNames")
    if not isinstance(meta.get("seed"), int):
        raise ValidationError("topology meta needs an integer seed")
    kinds = {"cluster": "u1", "community": "u4", "radius": "f4", "edges": "u4", "suggested": "u1"}
    for name, dtype in kinds.items():
        if name not in arrays or arrays[name].dtype != np.dtype(dtype):
            raise ValidationError(f"topology section {name!r} is missing or has the wrong type")
    if any(arrays[k].size != n for k in ("cluster", "community", "radius")):
        raise ValidationError("per-note sections do not match count")
    if arrays["edges"].size != 2 * arrays["suggested"].size:
        raise ValidationError("edges and suggested lengths disagree")
    if arrays["cluster"].max() >= len(names):
        raise ValidationError("cluster index has no name")
    if not np.isfinite(arrays["radius"]).all() or (arrays["radius"] <= 0).any():
        raise ValidationError("note radii must be finite and positive")
    if (arrays["suggested"] > 1).any():
        raise ValidationError("suggested must be 0 or 1")
    pairs = arrays["edges"].reshape(-1, 2)
    if pairs.size:
        if pairs.max() >= n or (pairs[:, 0] >= pairs[:, 1]).any():
            raise ValidationError("links need 0 <= a < b < count")
        if len(np.unique(pairs, axis=0)) != len(pairs):
            raise ValidationError("links must be unique")
    return meta, arrays


def sha256(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def _cluster_metrics(position, cluster):
    ids = np.unique(cluster)
    if ids.size < 2:
        return {"clusters": int(ids.size), "own_nearest": 1.0, "min_centroid_distance": None}
    centres = np.stack([position[cluster == i].mean(axis=0) for i in ids])
    nearest = np.empty(len(position), dtype=ids.dtype)
    for start in range(0, len(position), 8192):
        block = position[start:start + 8192]
        nearest[start:start + 8192] = ids[((block[:, None] - centres[None]) ** 2).sum(axis=2).argmin(axis=1)]
    gaps = np.linalg.norm(centres[:, None] - centres[None], axis=2)
    np.fill_diagonal(gaps, np.inf)
    return {
        "clusters": int(ids.size),
        "own_nearest": float((nearest == cluster).mean()),
        "min_centroid_distance": float(gaps.min()),
    }


def validate(topology_path, placement_path, *, allow_fixture=False, expected_sha256=None,
             expected_version=None, expected_licence=None):
    failures = []
    try:
        topo_meta, topo = load_topology(topology_path)
        meta, arrays = muv.read(placement_path)
    except (OSError, muv.MuvError, ValidationError) as error:
        return {"ok": False, "failures": [str(error)]}
    n, links = topo_meta["count"], topo["suggested"].size
    report = {
        "bytes": Path(placement_path).stat().st_size,
        "sha256": sha256(placement_path),
        "count": n,
        "links": links,
    }

    def check(condition, message):
        if not condition:
            failures.append(message)
        return condition

    check(expected_sha256 in (None, report["sha256"]), "sha256 mismatch")
    check(allow_fixture or not meta.get(FIXTURE_KEY), "synthetic test fixture is not a Houdini result")
    check(meta.get("arm") == "houdini", "meta.arm must be 'houdini'")
    check(meta.get("topology_sha256") == sha256(topology_path), "placement was built from a different topology")
    check(meta.get("count") == n and meta.get("links") == links, "meta counts disagree with topology")
    version = meta.get("houdini_version")
    check(isinstance(version, str) and bool(version), "meta.houdini_version is missing")
    check(expected_version in (None, version), "houdini_version differs from preflight")
    licence = meta.get("licence")
    check(expected_licence in (None, licence), "licence differs from preflight")
    if check(isinstance(licence, dict), "meta.licence is missing"):
        from preflight import classify_licence

        check(licence == classify_licence(licence.get("category")), "licence stamp is inconsistent")

    lengths = {"position": 3 * n, "control": 3 * links, "drift": 3 * n}
    check(set(arrays) == set(lengths), f"sections must be exactly {sorted(lengths)}")
    shaped = True
    for name, length in lengths.items():
        array = arrays.get(name)
        if not check(
            array is not None and array.dtype == np.dtype("<f4") and array.size == length,
            f"{name} must be f32 of length {length}",
        ):
            shaped = False
        elif not check(bool(np.isfinite(array).all()), f"{name} has non-finite values"):
            shaped = False
    if not shaped:
        return {**report, "ok": False, "failures": failures}

    position, control, drift = (arrays[k].reshape(-1, 3).astype(np.float64) for k in lengths)
    extent = float(np.linalg.norm(position, axis=1).max())
    report["extent"] = extent
    check(extent <= UNIVERSE_RADIUS * 1.02, f"notes exceed the universe radius ({extent:.1f})")
    if n >= 100:
        # Catches a metres/centimetres style mistake as well as a collapsed solve.
        check(extent >= UNIVERSE_RADIUS * 0.2, f"universe is implausibly small ({extent:.2f})")
    if links:
        check(float(np.linalg.norm(control, axis=1).max()) <= UNIVERSE_RADIUS * 1.02, "control point out of bounds")
    biggest = float(np.linalg.norm(drift, axis=1).max())
    report["max_drift"] = biggest
    check(biggest <= MAX_DRIFT + 1e-6, f"drift exceeds {MAX_DRIFT} ({biggest:.3f})")
    report["separation"] = metrics = _cluster_metrics(position, topo["cluster"])
    if metrics["clusters"] > 1:
        check(metrics["own_nearest"] >= 0.8, "clusters are not separated")
        check(metrics["min_centroid_distance"] >= 3.0, "cluster centres are too close")
    return {**report, "ok": not failures, "failures": failures}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("topology")
    parser.add_argument("placement")
    parser.add_argument("--sha256")
    args = parser.parse_args(argv)
    report = validate(args.topology, args.placement, expected_sha256=args.sha256)
    print(json.dumps(report, indent=2))
    return 0 if report["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
