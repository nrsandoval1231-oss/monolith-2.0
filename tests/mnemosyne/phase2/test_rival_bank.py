from collections import Counter
import json
from pathlib import Path
import subprocess
import sys

from rival_bank import CONDITIONS, ROWS, generate


def test_paired_rival_cases():
    bank, labels = generate(82703)
    assert len(bank) == len(labels) == len({r["id"] for r in bank}) == 48
    assert Counter((l["scenario"], l["condition"]) for l in labels) == {
        (i, c): 1 for i in range(8) for c in CONDITIONS}
    assert Counter(l["answerability"] for l in labels) == {"answerable": 24, "missing": 24}
    assert generate(82703) == (bank, labels)
    assert generate(82704) != (bank, labels)
    positions = {}
    for row, label in zip(bank, labels, strict=True):
        i, condition = label["scenario"], label["condition"]
        subject, question, a, b, v1, v2, alternate, distractor = ROWS[i]
        assert row["id"] == label["id"]
        assert row["question"] == question and subject in question
        refs = [{k: c[k] for k in ("session", "turn")} for c in label["claims"]]
        assert row["required"] == refs
        assert refs[0] != refs[1]
        assert positions.setdefault(i, refs) == refs
        texts = [row["history"][r["session"]]["turns"][r["turn"]]["content"] for r in refs]
        assert texts[0] == a and v1 in a and v2 in b
        if condition in ("direct", "neutral", "unrelated"):
            assert texts[1] == b
            assert row["expected"] == a + " " + b
            assert label["claims"][1]["value"] == v2
        else:
            assert row["expected"] is None and label["claims"][1]["value"] is None
        if condition == "alternate":
            assert texts[1].startswith(b) and alternate in texts[1] and alternate != v2
        if condition == "denial":
            assert "explicitly denied" in texts[1]
        if condition == "unresolved":
            assert "unknown" in texts[1]
        if condition == "unrelated":
            assert row["history"][0]["turns"][2]["content"] == distractor


def test_cli(tmp_path):
    script = Path(__file__).with_name("rival_bank.py")
    path = tmp_path / "labels.json"
    output = subprocess.check_output([sys.executable, str(script), "--seed", "82703", "--labels", str(path)])
    bank, labels = generate(82703)
    assert json.loads(output) == bank
    assert json.loads(path.read_text(encoding="utf-8")) == labels
