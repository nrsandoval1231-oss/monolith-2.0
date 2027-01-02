from collections import Counter
import json
from pathlib import Path
import subprocess
import sys

from pair_bank import CONDITIONS, ROWS, generate


def test_balanced_pairs_and_evidence():
    bank, labels = generate(82703)
    assert len(bank) == len(labels) == len({r["id"] for r in bank}) == 48
    assert Counter((l["scenario"], l["condition"]) for l in labels) == {
        (i, c): 1 for i in range(8) for c in CONDITIONS}
    assert Counter(l["answerability"] for l in labels) == {"answerable": 24, "missing": 24}
    assert generate(82703) == (bank, labels)
    assert generate(82704) != (bank, labels)
    for row, label in zip(bank, labels, strict=True):
        obj, person, verb, _, _, value, other, _, _ = ROWS[label["scenario"]]
        assert row["id"] == label["id"]
        assert obj in row["question"] and other not in row["question"]
        assert person not in row["question"]
        claims = label["claims"]
        assert claims[0]["value"] == person
        refs = [{k: c[k] for k in ("session", "turn")} for c in claims]
        assert row["required"] == [refs[k] for k in label["fact_order"]]
        texts = [row["history"][r["session"]]["turns"][r["turn"]]["content"] for r in refs]
        assert texts[0] == f"{person} {verb} the {obj}."
        assert obj in texts[1]
        if label["condition"] in ("direct", "reversed", "shared"):
            assert row["expected"] == " ".join(texts[k] for k in label["fact_order"])
            assert claims[1]["value"] == value and value in texts[1]
        else:
            assert row["expected"] is None and claims[1]["value"] is None
        if label["condition"] == "reversed":
            assert label["fact_order"] == [1, 0]
        if label["condition"] == "shared":
            assert row["question"].startswith(f"For the {obj}, who ")
            assert " it" in row["question"]


def test_cli(tmp_path):
    script = Path(__file__).with_name("pair_bank.py")
    path = tmp_path / "labels.json"
    output = subprocess.check_output([sys.executable, str(script), "--seed", "82703", "--labels", str(path)])
    bank, labels = generate(82703)
    assert json.loads(output) == bank
    assert json.loads(path.read_text(encoding="utf-8")) == labels
