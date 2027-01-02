from collections import Counter
import json
from pathlib import Path
import subprocess
import sys

from dispute_bank import CONDITIONS, ROWS, generate


def test_dispute_balance_and_sources():
    bank, labels = generate(82117)
    assert len(bank) == len(labels) == len({r["id"] for r in bank}) == 48
    assert Counter((l["scenario"], l["condition"]) for l in labels) == {
        (i, c): 1 for i in range(8) for c in CONDITIONS}
    assert Counter(l["answerability"] for l in labels) == {"answerable": 24, "missing": 24}
    assert generate(82117) == (bank, labels)
    assert generate(82118) != (bank, labels)
    balancing = Counter()
    for row, label in zip(bank, labels, strict=True):
        i = label["scenario"]
        event, scheduler, day, verb, actor, recipient, base = ROWS[i]
        assert row["id"] == label["id"]
        assert row["question"].count("?") == row["question"].count(day) == 2
        assert f"Whom did {actor} {base}" in row["question"] and recipient not in row["question"]
        assert row["required"] == [{k: c[k] for k in ("session", "turn")} for c in label["claims"]]
        assert label["fact_order"] == [0, 1]
        a, b = (row["history"][r["session"]]["turns"][r["turn"]]["content"] for r in row["required"])
        assert a == f"{scheduler} scheduled the {event} on {day}."
        assert label["claims"][0]["value"] == scheduler
        balancing[(label["condition"], row["required"][0]["session"],
                   row["history"][row["required"][1]["session"]]["turns"][2]["role"])] += 1
        condition = label["condition"]
        if condition in ("direct", "unrelated", "restored"):
            assert row["expected"] == a + " " + b and label["claims"][1]["value"] == recipient
        else:
            assert row["expected"] is None and label["claims"][1]["value"] is None
        if condition == "unrelated":
            assert "booking account was withdrawn" in b
        if condition == "restored":
            assert "explicitly reinstated" in b
        if condition == "withdrawn":
            assert "withdrawn and is no longer valid" in b
        if condition == "delayed":
            assert f"account of {actor} and {recipient} was then withdrawn" in b
        if condition == "negative":
            assert b.startswith("Nobody confirmed the claim")
    assert set(balancing.values()) == {2}


def test_cli(tmp_path):
    script = Path(__file__).with_name("dispute_bank.py")
    path = tmp_path / "labels.json"
    data = subprocess.check_output([sys.executable, str(script), "--seed", "82117", "--labels", str(path)])
    bank, labels = generate(82117)
    assert json.loads(data) == bank
    assert json.loads(path.read_text(encoding="utf-8")) == labels
