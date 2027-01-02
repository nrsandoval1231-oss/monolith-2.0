from collections import Counter
import json
from pathlib import Path
import subprocess
import sys

from verb_bank import ALTERNATIVES, CONDITIONS, ROWS, generate


def test_balanced_verb_pairs():
    bank, labels = generate(82703)
    assert len(bank) == len(labels) == len({r["id"] for r in bank}) == 48
    assert Counter((l["scenario"], l["condition"]) for l in labels) == {
        (i, c): 1 for i in range(8) for c in CONDITIONS}
    assert Counter(l["answerability"] for l in labels) == {"answerable": 24, "missing": 24}
    assert generate(82703) == (bank, labels)
    assert generate(82704) != (bank, labels)
    for row, label in zip(bank, labels, strict=True):
        i = label["scenario"]
        subject, q1, q2, shared, a, b, v1, v2, distractor = ROWS[i]
        condition = label["condition"]
        assert row["id"] == label["id"]
        assert subject in row["question"]
        assert v1 in a and v2 in b
        assert row["history"][0]["turns"][2]["content"] == distractor
        assert label["claims"][0]["value"] == v1
        refs = [{k: c[k] for k in ("session", "turn")} for c in label["claims"]]
        assert row["required"] == [refs[k] for k in label["fact_order"]]
        texts = [row["history"][r["session"]]["turns"][r["turn"]]["content"] for r in refs]
        assert texts[0] == a
        if condition in ("direct", "reversed", "shared"):
            assert texts[1] == b and label["claims"][1]["value"] == v2
            assert row["expected"] == " ".join(texts[k] for k in label["fact_order"])
        else:
            assert row["expected"] is None and label["claims"][1]["value"] is None
        if condition == "reversed":
            assert row["question"] == q2 + " " + q1 and label["fact_order"] == [1, 0]
        if condition == "shared":
            assert row["question"] == shared
        if condition == "conflicting":
            assert ALTERNATIVES[i] in texts[1] and ALTERNATIVES[i] != v2
        if condition == "denied":
            assert "explicitly denied" in texts[1]


def test_cli(tmp_path):
    script = Path(__file__).with_name("verb_bank.py")
    path = tmp_path / "labels.json"
    output = subprocess.check_output([sys.executable, str(script), "--seed", "82703", "--labels", str(path)])
    bank, labels = generate(82703)
    assert json.loads(output) == bank
    assert json.loads(path.read_text(encoding="utf-8")) == labels
