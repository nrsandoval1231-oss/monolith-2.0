from collections import Counter, defaultdict
from datetime import date
import json
from pathlib import Path
import subprocess
import sys

from prefix_bank import BASE, CONDITIONS, ROWS, generate


def test_prefix_balance_and_sources():
    bank, labels = generate(81347)
    assert len(bank) == len(labels) == len({r["id"] for r in bank}) == 48
    assert Counter((l["scenario"], l["condition"]) for l in labels) == {
        (i, c): 1 for i in range(8) for c in CONDITIONS}
    assert Counter(l["answerability"] for l in labels) == {"answerable": 24, "missing": 24}
    assert generate(81347) == (bank, labels)
    assert generate(81348) != (bank, labels)
    for row, label in zip(bank, labels, strict=True):
        event, scheduler, scheduled, day, verb, actor, recipient, desk = ROWS[label["scenario"]]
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
        assert f"{actor} {verb} {recipient} at the {event} on {day}." in b
        c = label["condition"]
        if c in ("plain", "courtesy", "context"):
            assert row["expected"] == a + " " + b and label["claims"][1]["value"] == recipient
        else:
            assert row["expected"] is None and label["claims"][1]["value"] is None
        if c == "exclude":
            assert f"only interactions from {date.fromisoformat(scheduled).year}" in row["question"]
            assert scheduled[:4] != day[:4]
        if c == "unconfirmed":
            assert "only confirmed interactions" in row["question"] and b.startswith("An unconfirmed ")
        if c == "withdrawn":
            assert f"exclude the withdrawn {desk} desk account" in row["question"]
            assert b.startswith(f"The {desk} desk account")


def test_framing_preserves_evidence():
    bank, labels = generate(81347)
    groups = defaultdict(list)
    for row, label in zip(bank, labels, strict=True):
        if label["condition"] in ("plain", "courtesy", "context"):
            groups[label["scenario"]].append((row, label))
    for group in groups.values():
        assert len(group) == 3
        baseline = next(row for row, label in group if label["condition"] == "plain")
        for row, label in group:
            assert {k: v for k, v in row.items() if k not in ("id", "question")} == {
                k: v for k, v in baseline.items() if k not in ("id", "question")}
            assert row["question"].endswith(baseline["question"])


def test_cli(tmp_path):
    script = Path(__file__).with_name("prefix_bank.py")
    path = tmp_path / "labels.json"
    data = subprocess.check_output([sys.executable, str(script), "--seed", "81347", "--labels", str(path)])
    bank, labels = generate(81347)
    assert json.loads(data) == bank
    assert json.loads(path.read_text(encoding="utf-8")) == labels
