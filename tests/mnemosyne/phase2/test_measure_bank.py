from collections import Counter, defaultdict
import json
from pathlib import Path
import subprocess
import sys

from measure_bank import BASE, CONDITIONS, FORMS, ROWS, generate


def source(row, ref):
    return row["history"][ref["session"]]["turns"][ref["turn"]]["content"]


def test_measure_balance_and_evidence():
    bank, labels = generate(79103)
    assert len(bank) == len(labels) == len({r["id"] for r in bank}) == 48
    assert Counter((l["scenario"], l["condition"], l["form"]) for l in labels) == {
        (i, c, f): 1 for i in range(8) for c in CONDITIONS for f in FORMS}
    assert Counter(l["answerability"] for l in labels) == {"answerable": 32, "missing": 16}
    assert generate(79103) == (bank, labels)
    assert generate(79104) != (bank, labels)
    for row, label in zip(bank, labels, strict=True):
        event, first, person, day, verb, alternate, unrelated, unit, value = ROWS[label["scenario"]]
        assert row["id"] == label["id"]
        assert row["question"].count("?") == row["question"].count(day) == 2
        assert row["question"].count(event) == 2
        assert row["required"] == [{k: c[k] for k in ("session", "turn")} for c in label["claims"]]
        assert len(row["required"]) == 2 and label["fact_order"] == [0, 1]
        a, b = (source(row, ref) for ref in row["required"])
        assert person in a and first in a and day in a
        assert label["claims"][0]["value"] == person
        assert (BASE[verb] in row["question"]) if label["form"] == "exact" else ("record" in row["question"])
        action = {"direct": verb, "supported_alternate": alternate, "unrelated": unrelated}[label["condition"]]
        assert action in b and value in b and unit in b and day in b
        if label["condition"] == "unrelated":
            assert "official recorded" not in b and row["expected"] is None
            assert label["claims"][1]["value"] is None
        else:
            assert "official recorded number" in b
            assert label["claims"][1]["value"] == value
            assert row["expected"] == a + " " + b


def test_only_query_form_changes_in_pairs():
    bank, labels = generate(79103)
    pairs = defaultdict(dict)
    for row, label in zip(bank, labels, strict=True):
        pairs[label["pair_id"]][label["form"]] = row, label
    assert len(pairs) == 24
    for pair in pairs.values():
        a, al = pair["exact"]
        b, bl = pair["record"]
        assert a["question"] != b["question"]
        assert {k: v for k, v in a.items() if k not in ("id", "question")} == {
            k: v for k, v in b.items() if k not in ("id", "question")}
        assert {k: v for k, v in al.items() if k not in ("id", "form")} == {
            k: v for k, v in bl.items() if k not in ("id", "form")}


def test_cli(tmp_path):
    script = Path(__file__).with_name("measure_bank.py")
    path = tmp_path / "labels.json"
    data = subprocess.check_output([sys.executable, str(script), "--seed", "79103", "--labels", str(path)])
    bank, labels = generate(79103)
    assert json.loads(data) == bank
    assert json.loads(path.read_text(encoding="utf-8")) == labels
