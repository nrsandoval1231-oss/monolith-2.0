"""Nothing here runs Houdini. Every placement below is a synthetic fixture in tmp_path."""

import json
import os
import re
import subprocess
import sys
from functools import partial
from pathlib import Path
from unittest.mock import MagicMock

import numpy as np
import pytest

import build_universe
import muv
import preflight
import run
import validate

HERE = Path(__file__).resolve().parent


def write_topology(path, n=400, k=4):
    cluster = (np.arange(n) % k).astype(np.uint8)
    edges = np.array([(i, i + k) for i in range(n - k)], np.uint32).ravel()
    muv.write(path, {"count": n, "seed": 7, "clusterNames": [f"synthetic-{i}" for i in range(k)],
                     "synthetic_test_fixture": True},
              {"cluster": cluster, "community": cluster.astype(np.uint32),
               "radius": np.full(n, 0.1, np.float32), "edges": edges,
               "suggested": np.zeros(edges.size // 2, np.uint8)})
    return path


def fixture_placement(tmp_path, meta_changes=None, mutate=None):
    topology = write_topology(tmp_path / "synthetic-topology.muv")
    _, topo = validate.load_topology(topology)
    n, links = topo["cluster"].size, topo["suggested"].size
    anchors = np.array([[20, 0, 0], [-20, 0, 0], [0, 20, 0], [0, -20, 0]], np.float32)
    rng = np.random.default_rng(1)
    arrays = {
        "position": (anchors[topo["cluster"]] + rng.uniform(-2, 2, (n, 3))).astype(np.float32).ravel(),
        "control": np.zeros(3 * links, np.float32),
        "drift": np.full(3 * n, 0.05, np.float32),
    }
    meta = {"synthetic_test_fixture": True, "arm": "houdini", "houdini_version": "FAKE", "count": n, "links": links,
            "topology_sha256": validate.sha256(topology),
            "licence": preflight.classify_licence("Apprentice"), **(meta_changes or {})}
    if mutate:
        mutate(arrays)
    placement = tmp_path / "synthetic-fixture.muv"
    muv.write(placement, meta, arrays)
    return topology, placement


def check(tmp_path, **kwargs):
    return validate.validate(*fixture_placement(tmp_path, **kwargs), allow_fixture=True)


def test_validator_accepts_the_clean_fixture_but_not_as_a_houdini_result(tmp_path):
    report = check(tmp_path)
    assert report["ok"], report["failures"]
    assert report["bytes"] > 0 and len(report["sha256"]) == 64
    strict = validate.validate(tmp_path / "synthetic-topology.muv", tmp_path / "synthetic-fixture.muv")
    assert not strict["ok"]


def set_value(name, index, value):
    def mutate(arrays):
        arrays[name][index] = value
    return mutate


def replace(name, change):
    def mutate(arrays):
        arrays[name] = change(arrays[name]).astype(np.float32)
    return mutate


@pytest.mark.parametrize("fault,expected", [
    (replace("position", lambda a: a[:-3]), "position must be"),
    (replace("control", lambda a: a[:-3]), "control must be"),
    (set_value("position", 0, np.nan), "non-finite"),
    (set_value("control", 0, np.inf), "non-finite"),
    (set_value("position", 0, 80), "exceed"),
    (set_value("control", 0, 80), "control point out"),
    (set_value("drift", 0, 0.2), "drift exceeds"),
    (replace("position", lambda a: a * 0.01), "implausibly small"),
    (replace("position", lambda a: np.random.default_rng(2).uniform(-10, 10, a.size)), "not separated"),
    (replace("drift", lambda a: a[:0]), "drift must be"),
])
def test_validator_catches_seeded_faults(tmp_path, fault, expected):
    report = check(tmp_path, mutate=fault)
    assert not report["ok"]
    assert any(expected in f for f in report["failures"]), report["failures"]


@pytest.mark.parametrize("changes,expected", [
    ({"topology_sha256": "0" * 64}, "different topology"),
    ({"count": 1}, "meta counts"),
    ({"licence": {**preflight.classify_licence("Apprentice"), "commercial_eligible": True}}, "inconsistent"),
    ({"arm": "three"}, "meta.arm"),
    ({"houdini_version": ""}, "houdini_version is missing"),
])
def test_validator_catches_bad_metadata(tmp_path, changes, expected):
    report = check(tmp_path, meta_changes=changes)
    assert any(expected in f for f in report["failures"]), report["failures"]


def test_topology_rejects_invented_or_repeated_links(tmp_path):
    for edges in ([0, 0], [1, 0], [0, 9], [0, 1, 0, 1]):
        path = tmp_path / "synthetic.muv"
        muv.write(path, {"count": 2, "seed": 1, "clusterNames": ["s"]}, {
            "cluster": np.zeros(2, np.uint8), "community": np.zeros(2, np.uint32),
            "radius": np.ones(2, np.float32), "edges": np.array(edges, np.uint32),
            "suggested": np.zeros(len(edges) // 2, np.uint8)})
        with pytest.raises(validate.ValidationError):
            validate.load_topology(path)


@pytest.mark.parametrize("name,eligible,extension", [
    ("licenseCategoryType.Commercial", True, ".hip"),
    ("licenseCategoryType.Indie", True, ".hiplc"),
    ("licenseCategoryType.Apprentice", False, ".hipnc"),
    ("licenseCategoryType.ApprenticeHD", False, ".hipnc"),
    ("licenseCategoryType.Education", False, ".hipnc"),
    ("licenseCategoryType.SomethingNew", False, ".hipnc"),
    (None, False, ".hipnc"),
])
def test_licence_classification(name, eligible, extension):
    licence = preflight.classify_licence(name)
    assert licence["commercial_eligible"] is eligible
    assert licence["use"] == ("commercial" if eligible else "noncommercial")
    assert licence["hip_extension"] == extension


def test_noncommercial_output_is_refused_unless_gitignored(tmp_path):
    noncommercial = preflight.classify_licence("Apprentice")
    # tmp_path is outside any repository; tracked source folders are not ignored.
    for path in (tmp_path / "x.muv", HERE / "x.muv", HERE / "muv.py"):
        with pytest.raises(preflight.OutputRefused):
            preflight.ensure_output_allowed(path, noncommercial)
    preflight.ensure_output_allowed(build_universe.DEFAULT_OUT / "not-yet" / "x.muv", noncommercial)
    preflight.ensure_output_allowed(tmp_path / "x.muv", preflight.classify_licence("Commercial"))


def test_preflight_on_this_machine_reports_missing():
    if preflight.find_installs():
        pytest.skip("Houdini is installed here; this asserts the missing case")
    report = preflight.preflight()
    assert report["status"] == "houdini_not_found"
    assert "licence" not in report and "version" not in report


COMMERCIAL = preflight.classify_licence("Commercial")


def stale(out, stem="synthetic-topology"):
    out.mkdir(exist_ok=True)
    paths = build_universe.outputs(out, stem)
    for path in (*paths.values(), out / "status.json"):
        path.write_text("stale")
    return paths


def status_of(out):
    status = json.loads((out / "status.json").read_text())
    entry = status["topologies"]["synthetic-topology"]
    assert set(entry) == {"status", "placement_sha256", "topology_sha256", "houdini_version",
                          "licence", "generation_ms", "reason"}
    return status["status"], entry


def test_run_fails_closed_without_houdini(tmp_path, monkeypatch):
    monkeypatch.setattr(preflight, "find_installs", lambda: [])
    topology = write_topology(tmp_path / "synthetic-topology.muv")
    out = tmp_path / "out"
    stale(out)
    assert run.main([str(topology), "--out", str(out)]) == 2
    assert [p.name for p in out.iterdir()] == ["status.json"]
    overall, entry = status_of(out)
    assert overall == entry["status"] == "houdini_not_found"
    assert entry["placement_sha256"] is None


@pytest.fixture
def fake_run(tmp_path, monkeypatch):
    """run.py driving fake_hython.py as a real child process. No Houdini involved."""
    topology = write_topology(tmp_path / "synthetic-topology.muv")
    out = tmp_path / "out"
    monkeypatch.setattr(run.preflight, "preflight", lambda: {
        "status": "ok", "hython": "unused", "version": "FAKE-HYTHON", "licence": COMMERCIAL})
    monkeypatch.setattr(run, "hython_command", lambda hython: [sys.executable, str(HERE / "fake_hython.py")])
    # The fake writes labelled fixtures, which the real gate always rejects.
    monkeypatch.setattr(run.validate, "validate", partial(validate.validate, allow_fixture=True))

    def go(mode, timeout=30):
        monkeypatch.setenv("FAKE_HYTHON_MODE", mode)
        paths = stale(out)
        return run.main([str(topology), "--out", str(out), "--timeout", str(timeout)]), paths

    return go, topology, out


def test_run_promotes_only_a_validated_pending_file(fake_run):
    go, topology, out = fake_run
    code, paths = go("ok")
    assert code == 0
    assert paths["placement"].is_file() and not paths["pending"].exists()
    overall, entry = status_of(out)
    assert overall == entry["status"] == "ok"
    assert entry["placement_sha256"] == validate.sha256(paths["placement"])
    assert entry["topology_sha256"] == validate.sha256(topology)
    assert entry["houdini_version"] == "FAKE-HYTHON" and entry["licence"] == COMMERCIAL
    assert entry["generation_ms"] == 1500.0 and entry["reason"] is None


@pytest.mark.parametrize("mode,failure,timeout", [
    ("crash_after_write", "hython_error", 30),
    ("watchdog", "timeout", 30),
    ("hang_after_write", "timeout", 3),
    ("silent", "no_output", 30),
    ("invalid", "validation_failed", 30),
    ("wrong_licence", "validation_failed", 30),
])
def test_every_failure_leaves_no_result_behind(fake_run, monkeypatch, mode, failure, timeout):
    go, _, out = fake_run
    monkeypatch.setattr(run, "GRACE_SECONDS", 0)
    code, _ = go(mode, timeout)
    assert code == 1
    assert [p.name for p in out.iterdir()] == ["status.json"]
    overall, entry = status_of(out)
    assert overall == "generation_failed" and entry["status"] == failure
    assert entry["reason"] and entry["placement_sha256"] is None


def test_the_real_gate_rejects_what_the_fake_hython_writes(fake_run, monkeypatch):
    go, _, out = fake_run
    monkeypatch.setattr(run.validate, "validate", run.validate.validate.func)
    code, paths = go("ok")
    assert code == 1 and not paths["placement"].exists()
    assert "synthetic test fixture" in status_of(out)[1]["reason"]


def test_builder_run_directly_never_yields_a_placement(tmp_path):
    """FAKE hou: exercises the file handling of build(), not Houdini."""
    topology = write_topology(tmp_path / "synthetic-topology.muv")
    out = tmp_path / "out"
    paths = stale(out)
    fake_hou = MagicMock(name="FAKE_hou")
    fake_hou.licenseCategory.return_value = "Commercial"
    fake_hou.applicationVersionString.return_value = "FAKE"
    fake_hou.Geometry.return_value.createPoints.return_value = list(range(400))
    fake_hou.hipFile.path.return_value = str(out / "synthetic-topology.hip")
    node = fake_hou.node.return_value.createNode.return_value
    node.createNode.return_value.errors.return_value = ()
    geo = node.createNode.return_value.geometry.return_value
    geo.pointFloatAttribValuesAsString.return_value = bytes(400 * 12)
    geo.primFloatAttribValuesAsString.return_value = bytes(396 * 12)
    build_universe.build(fake_hou, topology, out)
    assert paths["pending"].is_file() and not paths["placement"].exists()


def test_hip_extension_chosen_by_houdini_is_rechecked(tmp_path, monkeypatch):
    """FAKE hou: Houdini renames the file to somewhere that must be refused."""
    topology = write_topology(tmp_path / "synthetic-topology.muv")
    out = tmp_path / "out"
    out.mkdir()
    renamed = out / "synthetic-topology.renamed"

    def ensure(path, licence):
        if Path(path).suffix == ".renamed":
            raise preflight.OutputRefused("not ignored")

    monkeypatch.setattr(build_universe.preflight, "ensure_output_allowed", ensure)
    fake_hou = MagicMock(name="FAKE_hou")
    fake_hou.Geometry.return_value.createPoints.return_value = list(range(400))
    fake_hou.hipFile.save.side_effect = lambda **kwargs: renamed.write_text("FAKE")
    fake_hou.hipFile.path.return_value = str(renamed)
    monkeypatch.setattr(build_universe, "_cook", lambda node: None)
    monkeypatch.setattr(build_universe, "extract", lambda *a: {})
    with pytest.raises(preflight.OutputRefused):
        build_universe.build(fake_hou, topology, out)
    assert list(out.iterdir()) == []


def test_planted_hython_in_the_current_directory_is_ignored(tmp_path, monkeypatch):
    name = "hython.exe" if os.name == "nt" else "hython"
    for folder in ("cwd", "real"):
        (tmp_path / folder).mkdir()
        (tmp_path / folder / name).write_text("FAKE, never executed")
    monkeypatch.chdir(tmp_path / "cwd")
    monkeypatch.setenv("PATH", os.pathsep.join([".", str(tmp_path / "cwd"), str(tmp_path / "real")]))
    monkeypatch.delenv("HFS", raising=False)
    monkeypatch.setenv("ProgramFiles", str(tmp_path / "none"))
    monkeypatch.setattr(preflight, "_registry_installs", lambda: [])
    assert [i["hython"] for i in preflight.find_installs()] == [str((tmp_path / "real" / name).resolve())]


def test_preflight_tries_every_install(monkeypatch):
    monkeypatch.setattr(preflight, "find_installs", lambda: [{"hython": "FAKE-broken"}, {"hython": "FAKE-good"}])
    monkeypatch.setattr(preflight, "hardware", lambda: {})

    def query(hython):
        if hython == "FAKE-broken":
            raise RuntimeError("broken")
        return {"version": "FAKE", "licence_category": "Indie"}

    monkeypatch.setattr(preflight, "query_hython", query)
    report = preflight.preflight()
    assert report["status"] == "ok" and report["hython"] == "FAKE-good"


def test_vex_only_reads_what_the_network_defines():
    defined = {"point": {"P"}, "primitive": set(), "detail": set()}
    for scope, names in build_universe.INPUT_ATTRS.items():
        defined[scope] |= set(names)
    assert sorted(f for _, _, f in build_universe.STAGES) == sorted(p.name for p in (HERE / "vex").glob("*.vfl"))
    readers = {"point": "point", "prim": "primitive", "detail": "detail"}
    for _, run_over, source in build_universe.STAGES:
        code = re.sub(r"//.*", "", (HERE / "vex" / source).read_text())
        for parm in re.findall(r'chi?\("\.\./CONTROLS/(\w+)"\)', code):
            assert parm in build_universe.PARMS, f"{source}: unknown parameter {parm}"
        assert len(re.findall(r"\bchi?\(", code)) == len(re.findall(r'\bchi?\("\.\./CONTROLS/', code))
        for function, name in re.findall(r'\b(point|prim|detail)\(0, "(\w+)"', code):
            assert name in defined[readers[function]], f"{source}: {function} attribute {name} undefined"
        # @name is an element attribute of the wrangle's own class.
        for name in re.findall(r"\b[fivs]@(\w+)\s*=(?!=)", code):
            defined[run_over].add(name)
        for name in re.findall(r"\b[fivs]?@(\w+)", code):
            assert name in defined[run_over] | {"ptnum", "primnum"}, f"{source}: @{name} undefined"
        for name in re.findall(r'setpointattrib\(0, "(\w+)"', code):
            defined["point"].add(name)
    assert "drift" in defined["point"] and "ctrl" in defined["primitive"]


def test_network_call_structure_against_a_fake_hou(tmp_path):
    """FAKE hou (MagicMock): proves the calls made, NOT that Houdini accepts them."""
    fake_hou = MagicMock(name="FAKE_hou")
    nodes = {}

    def create(kind, name):
        nodes[name] = MagicMock(name=f"FAKE_{name}", kind=kind)
        nodes[name].createNode.side_effect = create
        return nodes[name]

    fake_hou.node.return_value.createNode.side_effect = create
    values = {name: spec[1] for name, spec in build_universe.PARMS.items()}
    build_universe.build_network(fake_hou, tmp_path / "in.bgeo.sc", values)
    assert list(nodes) == ["memory_universe", "CONTROLS", "TOPOLOGY",
                           *(s[0] for s in build_universe.STAGES), "OUT"]
    chain = ["TOPOLOGY", *(s[0] for s in build_universe.STAGES), "OUT"]
    for before, after in zip(chain, chain[1:]):
        nodes[after].setInput.assert_called_once_with(0, nodes[before])
    parms = {c.args[0] for c in fake_hou.FloatParmTemplate.call_args_list + fake_hou.IntParmTemplate.call_args_list}
    assert parms == set(build_universe.PARMS)
    assert {"class", "snippet"} <= {c.args[0] for c in nodes["RELAX_LINKS"].parm.call_args_list}

    geometry = fake_hou.Geometry.return_value
    geometry.createPoints.return_value = list(range(400))
    meta, arrays = validate.load_topology(write_topology(tmp_path / "synthetic.muv"))
    build_universe.write_input_geometry(fake_hou, meta, arrays, tmp_path / "in.bgeo.sc")
    assert geometry.createPolygon.call_count == arrays["suggested"].size


def test_hou_is_not_imported_at_module_level():
    code = "import sys, build_universe, preflight, run, validate; assert 'hou' not in sys.modules"
    subprocess.run([sys.executable, "-c", code], cwd=HERE, check=True, timeout=60)
