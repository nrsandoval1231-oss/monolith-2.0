import json
import struct
import subprocess
from pathlib import Path

import numpy as np
import pytest

import muv
import validate

ROOT = Path(__file__).resolve().parents[3]

# Obviously synthetic values, only ever held in memory or tmp_path.
META = {"synthetic_test_fixture": True, "label": "caf\u00e9 \u2014 \"q\"", "whole": 2.0,
        "small": 1e-7, "tiny": 0.000012, "big": 1.5e22, "neg": -0.25, "list": [1, None, False]}
ARRAYS = {
    "a": np.array([1, 2, 3, 4, 5], np.uint8),
    "b": np.array([1, 65535, 3], np.uint16),
    "c": np.array([0, 2**32 - 1], np.uint32),
    "d": np.array([1.5, -2.0], np.float32),
    "empty": np.array([], np.float32),
}


def test_round_trip():
    meta, arrays = muv.decode(muv.encode(META, ARRAYS))
    assert meta == META
    for name, value in ARRAYS.items():
        assert arrays[name].dtype == value.dtype
        np.testing.assert_array_equal(arrays[name], value)


def node(script, data=b""):
    result = subprocess.run(
        ["node", "--import", "tsx", "--input-type=module", "-e",
         "import {readFileSync} from 'node:fs';"
         "import {encodeMuv,decodeMuv} from './tests/universe-benchmark/contract.ts';" + script],
        cwd=ROOT, input=data, capture_output=True, timeout=60,
    )
    assert result.returncode == 0, result.stderr.decode()
    return result.stdout


def test_node_encodes_python_decodes_and_bytes_match():
    arrays = ",".join(
        f"{name}:new {kind}({json.dumps(ARRAYS[name].tolist())})"
        for name, kind in [("a", "Uint8Array"), ("b", "Uint16Array"), ("c", "Uint32Array"),
                           ("d", "Float32Array"), ("empty", "Float32Array")])
    data = node(f"process.stdout.write(encodeMuv({json.dumps(META)},{{{arrays}}}));")
    meta, decoded = muv.decode(data)
    assert meta == META
    np.testing.assert_array_equal(decoded["c"], ARRAYS["c"])
    assert data == muv.encode(META, ARRAYS)


def test_python_encodes_node_decodes():
    out = node(
        "const raw=readFileSync(0);"
        "const m=decodeMuv(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength));"
        "console.log(JSON.stringify({meta:m.meta,arrays:Object.fromEntries("
        "Object.entries(m.arrays).map(([k,v])=>[k,Array.from(v)]))}));",
        muv.encode(META, ARRAYS))
    got = json.loads(out)
    assert got["meta"] == META
    assert got["arrays"] == {k: v.tolist() for k, v in ARRAYS.items()}


def raw(header, payload=b"", magic=b"MUV1", size=None):
    head = header if isinstance(header, bytes) else json.dumps(header).encode()
    head += b" " * (-len(head) % 4)
    return magic + struct.pack("<I", len(head) if size is None else size) + head + payload


def section(**changes):
    return {"meta": {}, "sections": [{"name": "a", "type": "f32", "offset": 0, "length": 1, **changes}]}


@pytest.mark.parametrize("data", [
    b"", b"MUV1",
    raw(section(), b"\0" * 4, magic=b"MUV2"),
    raw(section(), b"\0" * 4, size=10_000),
    raw(section(), b"\0" * 4, size=13),
    raw(b"{not json"),
    raw(b"\xff\xfe"),
    raw([1, 2]),
    raw({"meta": [], "sections": []}),
    raw(section(type="f64"), b"\0" * 8),
    raw(section(offset=2), b"\0" * 8),
    raw(section(offset=4), b"\0" * 8),
    raw(section(offset=-4), b"\0" * 4),
    raw(section(length=2), b"\0" * 4),
    raw(section(length=True), b"\0" * 4),
    raw(section(length=10**18), b"\0" * 4),
    raw(section(), b"\0" * 8),
    raw(section(), b"\0" * 3),
    raw({"meta": {}, "sections": section()["sections"] * 2}, b"\0" * 4),
    raw({"meta": {}, "sections": [{"name": "a"}]}),
])
def test_malformed_files_are_rejected(data):
    with pytest.raises(muv.MuvError):
        muv.decode(data)


@pytest.mark.parametrize("meta,arrays", [
    ({"x": float("nan")}, {}),
    ({"1": 0}, {}),
    ({}, {"a": np.zeros(2, np.float64)}),
    ({}, {"a": np.zeros((2, 3), np.float32)}),
])
def test_writer_refuses_what_the_contract_cannot_hold(meta, arrays):
    with pytest.raises(muv.MuvError):
        muv.encode(meta, arrays)


def test_reads_the_shared_topology_exporter(tmp_path):
    out = node(
        "const d=await import('./tests/universe-benchmark/dataset.ts');"
        "process.stdout.write(d.topologyToMuv(d.createTopology(1000,20261231)));")
    meta, arrays = muv.decode(out)
    assert meta["synthetic"] is True and meta["count"] == 1000
    assert set(arrays) == {"cluster", "community", "radius", "edges", "suggested"}
    assert muv.encode(meta, arrays) == out
    (tmp_path / "synthetic-1000.muv").write_bytes(out)
    validate.load_topology(tmp_path / "synthetic-1000.muv")
