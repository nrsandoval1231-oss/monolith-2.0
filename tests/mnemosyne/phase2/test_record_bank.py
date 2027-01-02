from collections import Counter
from datetime import date
import json
from pathlib import Path
import subprocess
import sys

from record_bank import BASE, CONDITIONS, ROWS, generate


def test_record_balance_and_evidence():
    bank, labels = generate(81731)
    assert len(bank) == len(labels) == len({r["id"] for r in bank}) == 48
    assert Counter((l["scenario"], l["condition"]) for l in labels) == {
        (i, c): 1 for i in range(8) for c in CONDITIONS}
    assert Counter(l["answerability"] for l in labels) == {"answerable": 24, "missing": 24}
    assert generate(81731) == (bank, labels)
    assert generate(81732) != (bank, labels)
    for row, label in zip(bank, labels, strict=True):
        event, scheduler, scheduled, day, verb, actor, recipient = ROWS[label["scenario"]]
        assert row["id"] == label["id"]
        assert row["question"].count("?") == 2
        assert scheduled in row["question"] and day in row["question"]
        assert f"Whom did {actor} {BASE[verb]}" in row["question"]
        assert recipient not in row["question"]
        assert row["required"] == [{k: c[k] for k in ("session", "turn")} for c in label["claims"]]
        assert label["fact_order"] == [0, 1] and len(row["required"]) == 2
        a, b = (row["history"][r["session"]]["turns"][r["turn"]]["content"] for r in row["required"])
        assert a == f"{scheduler} scheduled the {event} on {scheduled}."
        assert label["claims"][0]["value"] == scheduler
        condition = label["condition"]
        if condition in ("direct", "confirmed", "separate_year"):
            assert label["claims"][1]["value"] == recipient and row["expected"] == a + " " + b
        else:
            assert label["claims"][1]["value"] is None and row["expected"] is None
        if condition in ("separate_year", "overlapping_year"):
            year = date.fromisoformat(day).year
            denial_year = year - 1 if condition == "separate_year" else year
            assert f"{actor} never {verb} {recipient} at the {event} during {denial_year}." in b
            assert b.startswith(f"{actor} {verb} {recipient} at the {event} on {day}.")
        if condition == "confirmed":
            assert b.startswith("The event record confirms:")
        if condition == "tentative":
            assert "unverified" in b and f"may have {verb}" in b
        if condition == "retracted":
            assert "retracted" in b


def test_cli(tmp_path):
    script = Path(__file__).with_name("record_bank.py")
    path = tmp_path / "labels.json"
    data = subprocess.check_output([sys.executable, str(script), "--seed", "81731", "--labels", str(path)])
    bank, labels = generate(81731)
    assert json.loads(data) == bank
    assert json.loads(path.read_text(encoding="utf-8")) == labels
