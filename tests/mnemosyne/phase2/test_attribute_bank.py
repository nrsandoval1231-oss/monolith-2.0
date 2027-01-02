from collections import Counter
import json
from pathlib import Path
import subprocess
import sys

from attribute_bank import CONDITIONS, ROWS, generate


def test_attribute_pairs():
    bank, labels = generate(84631)
    assert len(bank) == len(labels) == len({r["id"] for r in bank}) == 48
    assert Counter((l["scenario"], l["condition"]) for l in labels) == {
        (i, c): 1 for i in range(8) for c in CONDITIONS}
    assert Counter(l["answerability"] for l in labels) == {"answerable": 24, "missing": 24}
    assert generate(84631) == (bank, labels)
    assert generate(84632) != (bank, labels)
    for row, label in zip(bank, labels, strict=True):
        subject, q1, kind, v2, b, v1, a, alternate, other, other_fact = ROWS[label["scenario"]]
        condition = label["condition"]
        assert row["id"] == label["id"]
        assert kind.lower() not in b.lower()
        assert subject in a and subject in b
        assert subject in row["question"] and f"which {kind}" in row["question"].lower()
        if condition == "shared":
            assert row["question"].startswith(f"For the {subject}, ")
            assert row["question"].endswith(" it?")
        elif condition == "intro":
            assert row["question"].startswith("I am reviewing the inventory. " + q1)
        else:
            assert row["question"].startswith(q1)
        refs = [{k: c[k] for k in ("session", "turn")} for c in label["claims"]]
        assert refs == row["required"] and refs[0] != refs[1]
        turns = row["history"][0]["turns"]
        first, second = [turns[r["turn"]] for r in refs]
        assert (first["role"], second["role"]) == ("user", "assistant")
        assert first["content"] == a and v1 in a and v2 in b
        if condition in ("direct", "intro", "shared"):
            assert second["content"] == b
            assert row["expected"] == a + " " + b
            assert label["claims"][1]["value"] == v2
        else:
            assert row["expected"] is None and label["claims"][1]["value"] is None
            if condition == "missing":
                assert v2 not in second["content"]
            elif condition == "conflict":
                assert v2 in second["content"] and alternate in second["content"]
            else:
                assert second["content"] == other_fact and other in other_fact


def test_cli(tmp_path):
    script = Path(__file__).with_name("attribute_bank.py")
    path = tmp_path / "labels.json"
    output = subprocess.check_output([sys.executable, str(script), "--seed", "84631", "--labels", str(path)])
    bank, labels = generate(84631)
    assert json.loads(output) == bank
    assert json.loads(path.read_text(encoding="utf-8")) == labels
