"""hython: topology .muv -> editable SOP network -> .hip and placement .muv."""

import argparse
import ctypes
import json
import os
import sys
import threading
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
# Where the benchmark harness looks; .tmp/ is gitignored.
DEFAULT_OUT = HERE.parents[2] / ".tmp" / "universe-benchmark" / "houdini"
sys.path.insert(0, str(HERE))

import numpy as np

import muv
import preflight
import validate

# name: (label, default, min, max). Integers stay integers in Houdini.
PARMS = {
    "spread": ("Spread", 20.0, 5.0, 24.0),
    "attraction": ("Link attraction", 0.35, 0.0, 1.0),
    "bundling": ("Edge bundling", 0.6, 0.0, 1.0),
    "curl": ("Curl drift", 0.12, 0.0, validate.MAX_DRIFT),
    "seed": ("Seed", 1, 0, 1000000),
    "iterations": ("Relax iterations", 24, 0, 200),
}
# What the File SOP feeds the first wrangle.
INPUT_ATTRS = {
    "point": ("cluster", "community", "pscale"),
    "primitive": ("suggested",),
    "detail": ("cluster_count",),
}
# (node name, run over, vex file), in cook order.
STAGES = (
    ("SEED_CLUSTERS", "point", "seed_clusters.vfl"),
    ("SCATTER_COMMUNITIES", "point", "scatter.vfl"),
    ("RELAX_LINKS", "detail", "relax.vfl"),
    ("DRIFT_CURL", "point", "drift.vfl"),
    ("BUNDLE_LINKS", "primitive", "bundle.vfl"),
)


def lower_priority():
    if os.name != "nt":
        os.nice(10)
        return
    from ctypes import wintypes

    kernel = ctypes.windll.kernel32
    kernel.GetCurrentProcess.restype = wintypes.HANDLE
    kernel.SetPriorityClass.argtypes = (wintypes.HANDLE, wintypes.DWORD)
    kernel.SetPriorityClass(kernel.GetCurrentProcess(), 0x4000)  # below normal


def outputs(out_dir, stem):
    out_dir = Path(out_dir)
    return {
        "placement": out_dir / f"{stem}.placement.muv",
        # Only run.py promotes this, after validation.
        "pending": out_dir / f"{stem}.placement.muv.pending",
        "timing": out_dir / f"{stem}.generation.json",
    }


def discard(out_dir, stem):
    """Remove everything that could pass for a result of an earlier or failed run."""
    paths = outputs(out_dir, stem)
    for path in (*paths.values(), Path(f"{paths['pending']}.tmp")):
        path.unlink(missing_ok=True)


def _set(node, name, value):
    parm = node.parm(name)
    if parm is None:
        raise RuntimeError(f"{node.name()} has no parameter {name!r}; check this Houdini version")
    parm.set(value)


def _cook(node):
    node.cook(force=True)
    if node.errors():
        raise RuntimeError(f"{node.name()}: {'; '.join(node.errors())}")


def write_input_geometry(hou, meta, arrays, path):
    geo = hou.Geometry()
    for name in ("cluster", "community"):
        geo.addAttrib(hou.attribType.Point, name, 0)
    geo.addAttrib(hou.attribType.Point, "pscale", 0.0)
    geo.addAttrib(hou.attribType.Prim, "suggested", 0)
    geo.addAttrib(hou.attribType.Global, "cluster_count", 0)
    geo.setGlobalAttribValue("cluster_count", len(meta["clusterNames"]))
    points = geo.createPoints(((0.0, 0.0, 0.0),) * meta["count"])
    geo.setPointIntAttribValues("cluster", arrays["cluster"].tolist())
    geo.setPointIntAttribValues("community", arrays["community"].tolist())
    geo.setPointFloatAttribValues("pscale", arrays["radius"].tolist())
    # One open two-point polygon per persisted link, in link order.
    for a, b in arrays["edges"].reshape(-1, 2).tolist():
        link = geo.createPolygon()
        link.addVertex(points[a])
        link.addVertex(points[b])
        link.setIsClosed(False)
    if arrays["suggested"].size:
        geo.setPrimIntAttribValues("suggested", arrays["suggested"].tolist())
    geo.saveToFile(str(path))


def build_network(hou, input_path, values):
    container = hou.node("/obj").createNode("geo", "memory_universe")
    controls = container.createNode("null", "CONTROLS")
    group = controls.parmTemplateGroup()
    for name, (label, default, low, high) in PARMS.items():
        template = hou.IntParmTemplate if isinstance(default, int) else hou.FloatParmTemplate
        group.append(template(name, label, 1, default_value=(default,), min=low, max=high))
    controls.setParmTemplateGroup(group)
    for name in PARMS:
        _set(controls, name, values[name])

    previous = container.createNode("file", "TOPOLOGY")
    _set(previous, "file", str(input_path).replace("\\", "/"))
    for name, run_over, source in STAGES:
        node = container.createNode("attribwrangle", name)
        node.setInput(0, previous)
        _set(node, "class", run_over)
        _set(node, "snippet", (HERE / "vex" / source).read_text(encoding="utf-8"))
        previous = node
    out = container.createNode("null", "OUT")
    out.setInput(0, previous)
    out.setDisplayFlag(True)
    out.setRenderFlag(True)
    container.layoutChildren()
    return out


def extract(out, count, links):
    geo = out.geometry()
    position = np.frombuffer(geo.pointFloatAttribValuesAsString("P"), np.float32)
    drift = np.frombuffer(geo.pointFloatAttribValuesAsString("drift"), np.float32)
    control = (
        np.frombuffer(geo.primFloatAttribValuesAsString("ctrl"), np.float32)
        if links else np.empty(0, np.float32)
    )
    if (position.size, control.size, drift.size) != (3 * count, 3 * links, 3 * count):
        raise RuntimeError("cooked geometry does not match the topology")
    return {"position": position, "control": control, "drift": drift}


def build(hou, topology_path, out_dir, seed=None, overrides=None):
    started = time.perf_counter()
    topology_path, out_dir = Path(topology_path).resolve(), Path(out_dir).resolve()
    stem = topology_path.stem
    discard(out_dir, stem)
    meta, arrays = validate.load_topology(topology_path)
    licence = preflight.classify_licence(hou.licenseCategory())
    geometry = out_dir / f"{stem}.input.bgeo.sc"
    hip = out_dir / f"{stem}{licence['hip_extension']}"
    pending, timing = outputs(out_dir, stem)["pending"], outputs(out_dir, stem)["timing"]
    for path in (geometry, hip, pending, timing):
        preflight.ensure_output_allowed(path, licence)
    out_dir.mkdir(parents=True, exist_ok=True)

    values = {name: spec[1] for name, spec in PARMS.items()}
    values.update(overrides or {})
    values["seed"] = int(meta["seed"] if seed is None else seed) % 1000001

    hou.hipFile.clear(suppress_save_prompt=True)
    write_input_geometry(hou, meta, arrays, geometry)
    out = build_network(hou, geometry, values)
    _cook(out)
    links = int(arrays["suggested"].size)
    result = extract(out, meta["count"], links)
    hou.hipFile.save(file_name=str(hip).replace("\\", "/"))
    # Houdini may choose another extension to match the licence; report what it did.
    saved_hip = Path(hou.hipFile.path()).resolve()
    try:
        preflight.ensure_output_allowed(saved_hip, licence)
    except preflight.OutputRefused:
        # Delete only what this run can have written.
        if saved_hip.parent == out_dir:
            saved_hip.unlink(missing_ok=True)
        raise
    muv.write(pending, {
        "arm": "houdini",
        "count": meta["count"],
        "links": links,
        "seed": values["seed"],
        "topology_sha256": validate.sha256(topology_path),
        "houdini_version": hou.applicationVersionString(),
        "licence": licence,
        "parameters": values,
    }, result)
    seconds = time.perf_counter() - started
    timing.write_text(json.dumps({"generation_seconds": seconds}), encoding="utf-8")
    return {"pending": str(pending), "hip": str(saved_hip), "generation_seconds": seconds, "licence": licence}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("topology")
    parser.add_argument("--out", default=str(DEFAULT_OUT))
    parser.add_argument("--seed", type=int, help="default: the topology seed")
    parser.add_argument("--scale", type=int, help="fail unless the topology has this many notes")
    parser.add_argument("--timeout", type=float, default=1800.0, help="seconds")
    args = parser.parse_args(argv)
    lower_priority()
    # Best effort only: a cook may hold the interpreter, so run.py also enforces the limit.
    watchdog = threading.Timer(args.timeout, os._exit, args=(124,))
    watchdog.daemon = True
    watchdog.start()
    if args.scale is not None and validate.load_topology(args.topology)[0]["count"] != args.scale:
        raise SystemExit(f"topology does not have {args.scale} notes")

    import hou

    result = build(hou, args.topology, args.out, seed=args.seed)
    watchdog.cancel()
    print(f"generated in {result['generation_seconds']:.2f}s", file=sys.stderr)
    print(json.dumps(result))
    return 0


if __name__ == "__main__":
    sys.exit(main())
