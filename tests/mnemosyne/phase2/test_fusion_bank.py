from collections import Counter, defaultdict
from datetime import date, timedelta
import json
from pathlib import Path
import subprocess
import sys

from fusion_bank import BASE, CONDITIONS, PREAMBLE, ROWS, generate


def test_fusion_balance_and_evidence():
    bank, labels = generate(80117)
    assert len(bank) == len(labels) == len({r["id"] for r in bank}) == 48
    assert Counter((l["scenario"], l["condition"]) for l in labels) == {
        (i, c): 1 for i in range(8) for c in CONDITIONS}
    assert Counter(l["answerability"] for l in labels) == {"answerable": 16, "missing": 32}
    assert generate(80117) == (bank, labels)
    assert generate(80118) != (bank, labels)
    for row, label in zip(bank, labels, strict=True):
        event, first, person, day, verb, actor, recipient = ROWS[label["scenario"]]
        assert row["id"] == label["id"]
        assert row["question"].count("?") == row["question"].count(day) == 2
        assert row["required"] == [{k: c[k] for k in ("session", "turn")} for c in label["claims"]]
        assert label["fact_order"] == [0, 1] and len(row["required"]) == 2
        a, b = (row["history"][r["session"]]["turns"][r["turn"]]["content"] for r in row["required"])
        assert a == f"{person} {first} the {event} on {day}."
        assert label["claims"][0]["value"] == person
        condition = label["condition"]
        if condition in ("direct", "preamble"):
            assert label["claims"][1]["value"] == recipient
            assert row["expected"] == a + " " + b
            assert b == f"{actor} {verb} {recipient} at the {event} on {day}."
        else:
            assert label["claims"][1]["value"] is None and row["expected"] is None
        if condition == "reversed":
            assert b == f"{recipient} {verb} {actor} at the {event} on {day}."
        if condition == "wrong_day":
            assert (date.fromisoformat(day) + timedelta(days=1)).isoformat() in b
        if condition == "withdrawn":
            assert "That statement was retracted" in b
        if condition == "proposed":
            assert f"would {BASE[verb]}" in b and "never carried out" in b


def test_preamble_is_only_change():
    bank, labels = generate(80117)
    pairs = defaultdict(dict)
    for row, label in zip(bank, labels, strict=True):
        pairs[label["scenario"]][label["condition"]] = row, label
    for pair in pairs.values():
        direct, dl = pair["direct"]
        intro, il = pair["preamble"]
        assert intro["question"] == PREAMBLE + " " + direct["question"]
        assert {k: v for k, v in direct.items() if k not in ("id", "question")} == {
            k: v for k, v in intro.items() if k not in ("id", "question")}
        assert {k: v for k, v in dl.items() if k not in ("id", "condition")} == {
            k: v for k, v in il.items() if k not in ("id", "condition")}


def test_cli(tmp_path):
    script = Path(__file__).with_name("fusion_bank.py")
    path = tmp_path / "labels.json"
    data = subprocess.check_output([sys.executable, str(script), "--seed", "80117", "--labels", str(path)])
    bank, labels = generate(80117)
    assert json.loads(data) == bank
    assert json.loads(path.read_text(encoding="utf-8")) == labels
