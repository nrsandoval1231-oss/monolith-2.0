from collections import Counter
import json
from pathlib import Path
import subprocess
import sys

from refute_bank import CONDITIONS, ROWS, generate


def test_balanced_refutation_pairs():
    bank, labels = generate(82703)
    assert len(bank) == len(labels) == len({r["id"] for r in bank}) == 48
    assert Counter((l["scenario"], l["condition"]) for l in labels) == {
        (i, c): 1 for i in range(8) for c in CONDITIONS
    }
    assert Counter(l["answerability"] for l in labels) == {"answerable": 24, "missing": 24}
    assert generate(82703) == (bank, labels)
    assert generate(82704) != (bank, labels)
    for row, label in zip(bank, labels, strict=True):
        subject, q1, q2, stable, v1, fact, v2, alt, implicit, noise = ROWS[label["scenario"]]
        condition = label["condition"]
        assert row["id"] == label["id"]
        assert subject in row["question"]
        assert row["question"] == q1 + " " + q2
        assert v1 in stable and v2 in fact and alt != v2
        refs = [{k: c[k] for k in ("session", "turn")} for c in label["claims"]]
        assert row["required"] == list({(r["session"], r["turn"]): r for r in refs}.values())
        def content(ref):
            return row["history"][ref["session"]]["turns"][ref["turn"]]["content"]
        assert stable in content(refs[0])
        assert fact in content(refs[1])
        turns = [t["content"] for s in row["history"] for t in s["turns"]]
        assert (noise in turns) == (condition == "unrelated")
        if condition in ("direct", "corroborated", "unrelated"):
            assert row["expected"] == stable + " " + fact
            assert [c["value"] for c in label["claims"]] == [v1, v2]
        else:
            assert row["expected"] is None
            assert [c["value"] for c in label["claims"]] == [v1, None]
        if condition == "direct" and label["scenario"] % 2 == 0:
            assert refs[0] == refs[1]
        if label["scenario"] % 2:
            assert refs[0]["session"] != refs[1]["session"]
        if condition == "corroborated":
            assert f"Another workshop record confirms: {fact}" in turns
        if condition == "conflicting":
            assert implicit in turns
        if condition == "denied":
            assert f"The report of {v2} for the {subject} was mistaken. That detail was never true." in turns
        if condition == "unresolved":
            assert any(v2 + " or " + alt in t for t in turns)


def test_cli(tmp_path):
    script = Path(__file__).with_name("refute_bank.py")
    path = tmp_path / "labels.json"
    output = subprocess.check_output([sys.executable, str(script), "--seed", "82703", "--labels", str(path)])
    bank, labels = generate(82703)
    assert json.loads(output) == bank
    assert json.loads(path.read_text(encoding="utf-8")) == labels
