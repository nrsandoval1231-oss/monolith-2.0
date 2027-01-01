"""FAKE hython for tests. Runs no Houdini; writes labelled synthetic fixtures only.

Invoked as: fake_hython.py build_universe.py <topology> --out <dir> --timeout <s>
"""

import json
import os
import sys
import time

import numpy as np

import build_universe
import muv
import preflight
import validate

mode = os.environ["FAKE_HYTHON_MODE"]
topology = sys.argv[2]
out_dir = sys.argv[sys.argv.index("--out") + 1]
if mode == "silent":
    sys.exit(0)

meta, arrays = validate.load_topology(topology)
n, links = meta["count"], arrays["suggested"].size
anchors = np.array([[20, 0, 0], [-20, 0, 0], [0, 20, 0], [0, -20, 0]], np.float32)
position = anchors[arrays["cluster"]]
if mode == "invalid":
    position = position * 10
paths = build_universe.outputs(out_dir, build_universe.Path(topology).stem)
paths["timing"].write_text(json.dumps({"generation_seconds": 1.5}), encoding="utf-8")
muv.write(paths["pending"], {
    validate.FIXTURE_KEY: True, "arm": "houdini", "houdini_version": "FAKE-HYTHON",
    "count": n, "links": links, "topology_sha256": validate.sha256(topology),
    "licence": preflight.classify_licence("Indie" if mode == "wrong_licence" else "Commercial"),
}, {
    "position": position.astype(np.float32).ravel(),
    "control": np.zeros(3 * links, np.float32),
    "drift": np.zeros(3 * n, np.float32),
})
if mode == "crash_after_write":
    sys.exit(3)
if mode == "watchdog":
    sys.exit(124)
if mode == "hang_after_write":
    time.sleep(60)
