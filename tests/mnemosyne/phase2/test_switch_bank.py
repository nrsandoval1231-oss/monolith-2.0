from collections import Counter
import json
from pathlib import Path
import subprocess
import sys

from switch_bank import CONDITIONS, ROWS, generate


def test_switch_balance_and_sources():
    bank, labels = generate(79319)
    assert len(bank) == len(labels) == len({r["id"] for r in bank}) == 48
    assert Counter((l["scenario"], l["condition"]) for l in labels) == {
        (i, c): 1 for i in range(8) for c in CONDITIONS}
    assert Counter(l["answerability"] for l in labels) == {"answerable": 24, "missing": 24}
    assert generate(79319) == (bank, labels)
    assert generate(79320) != (bank, labels)
    for row, label in zip(bank, labels, strict=True):
        event, first, person, day, _, value = ROWS[label["scenario"]]
        assert row["id"] == label["id"]
        assert row["question"].count("?") == row["question"].count(day) == 2
        assert row["required"] == [{k: c[k] for k in ("session", "turn")} for c in label["claims"]]
        assert label["fact_order"] == [0, 1] and len(row["required"]) == 2
        a, b = [row["history"][r["session"]]["turns"][r["turn"]]["content"] for r in row["required"]]
        assert person in a and first in a and event in a and day in a
        assert value in b and day in b
        assert label["claims"][0]["value"] == person
        c = label["condition"]
        if c in ("direct", "unrelated_range", "scheduled"):
            assert label["claims"][1]["value"] == value
            assert row["expected"] == a + " " + b
        else:
            assert label["claims"][1]["value"] is None and row["expected"] is None
        markers = {"unrelated_range": "That range concerned the weather forecast only.",
                   "scheduled": "That booking was completed",
                   "withdrawn": "That proposal was withdrawn before any scheduling occurred.",
                   "conditional": "That proposal required approval, which never came.",
                   "forecast": "That was only a forecast; the actual "}
        if c == "unrelated_range":
            assert "from 2015-02-01 to 2015-02-05" in b
        if c in markers:
            assert markers[c] in b


def test_cli(tmp_path):
    script = Path(__file__).with_name("switch_bank.py")
    path = tmp_path / "labels.json"
    data = subprocess.check_output([sys.executable, str(script), "--seed", "79319", "--labels", str(path)])
    bank, labels = generate(79319)
    assert json.loads(data) == bank
    assert json.loads(path.read_text(encoding="utf-8")) == labels
