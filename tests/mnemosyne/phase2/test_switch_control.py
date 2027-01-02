import http.client

import joint_plan
from rolebind_reader import read_rolebind
from switch_control import read_control


def lines(*texts):
    return [{"text": t, "speaker": "Recorder", "date": "2025-01-15"} for t in texts]


def test_control_matches_stock_with_identical_deterministic_planner(monkeypatch):
    def forbidden(*args, **kwargs):
        raise AssertionError("Model transport must not run")

    monkeypatch.setattr(joint_plan, "infer_joint_plan", forbidden)
    monkeypatch.setattr(http.client.HTTPConnection, "connect", forbidden)
    source = lines("Cedar budget was 42.", "Birch capacity was 80.")
    q = "What was Cedar's budget? What was Birch's capacity?"
    fixed = lambda q, ls: {"count": 2, "tokens": 0, "slots": [
        {"status": "supported", "id": 0}, {"status": "supported", "id": 1}]}
    native = read_rolebind(q, source, infer_fn=fixed)
    wrapped = read_control(q, source)
    assert wrapped.pop("countTrace") == {"count": 2, "tokens": 0, "invalid": False}
    assert wrapped == native


def test_missing_or_partial_lines_abstain(monkeypatch):
    monkeypatch.setattr(joint_plan, "infer_joint_plan",
                        lambda *a: (_ for _ in ()).throw(AssertionError("model called")))
    r = read_control("What was Cedar's budget?", lines("Birch budget was 42."))
    assert r["answer"] is None and r["tokens"] == 0 and r["countTrace"]["count"] == 1
    r = read_control("What was Cedar's budget?",
                     lines("Cedar budget was 42. Birch capacity was 80."))
    assert r["answer"] is None


def test_single_complete_line_matches_stock():
    q = "What was Cedar's budget?"
    source = lines("Cedar budget was 42.")
    fixed = lambda q, ls: {"count": 1, "tokens": 0,
                            "slots": [{"status": "supported", "id": 0}]}
    native = read_rolebind(q, source, infer_fn=fixed)
    result = read_control(q, source)
    result.pop("countTrace")
    assert result == native
