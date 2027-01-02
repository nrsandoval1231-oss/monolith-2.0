from collections import Counter
import json
from pathlib import Path
import subprocess
import sys

from source_bank import CONDITIONS, ROWS, generate


def test_source_turn_pairs():
    bank, labels = generate(83419)
    assert len(bank) == len(labels) == len({r["id"] for r in bank}) == 48
    assert Counter((l["scenario"], l["condition"]) for l in labels) == {
        (i, c): 1 for i in range(8) for c in CONDITIONS}
    assert Counter(l["answerability"] for l in labels) == {"answerable": 24, "missing": 24}
    assert generate(83419) == (bank, labels)
    assert generate(83420) != (bank, labels)
    for row, label in zip(bank, labels, strict=True):
        subject, q1, q2, a, b, v1, v2, equal, alternate, unrelated, denial, unresolved = ROWS[label["scenario"]]
        condition = label["condition"]
        challenge = dict(direct="", equal=equal, unrelated=unrelated,
                         alternate=alternate, denial=denial, unresolved=unresolved)[condition]
        assert row["id"] == label["id"]
        assert row["question"] == q1 + " " + q2
        assert q1.startswith("Who ") and subject in q1
        assert q2.startswith(("Where ", "What ")) and subject in q2
        refs = [{k: c[k] for k in ("session", "turn")} for c in label["claims"]]
        assert refs == row["required"] and refs[0] != refs[1]
        turns = row["history"][0]["turns"]
        first, second = [turns[r["turn"]] for r in refs]
        assert first["role"] == "user" and second["role"] == "assistant"
        assert first["content"] == a and second["content"] == b + (" " + challenge if challenge else "")
        assert v1 in a and v2 in b
        if condition in ("direct", "equal", "unrelated"):
            assert row["expected"] == a + " " + b
            assert label["claims"][1]["value"] == v2
        else:
            assert row["expected"] is None and label["claims"][1]["value"] is None


def test_cli(tmp_path):
    script = Path(__file__).with_name("source_bank.py")
    path = tmp_path / "labels.json"
    output = subprocess.check_output([sys.executable, str(script), "--seed", "83419", "--labels", str(path)])
    bank, labels = generate(83419)
    assert json.loads(output) == bank
    assert json.loads(path.read_text(encoding="utf-8")) == labels
