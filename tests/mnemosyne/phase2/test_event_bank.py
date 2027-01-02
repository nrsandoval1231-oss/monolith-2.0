from collections import Counter, defaultdict
from pathlib import Path
import json
import subprocess
import sys

from event_bank import CONDITIONS, ROWS, STYLES, OTHER_VALUES, OLD_VALUES, display_date, generate


def source(row, ref):
    return row["history"][ref["session"]]["turns"][ref["turn"]]["content"]


def test_event_balance_and_evidence():
    bank, labels = generate(76907)
    assert len(bank) == len(labels) == len({r["id"] for r in bank}) == 48
    assert Counter((l["scenario"], l["condition"], l["style"]) for l in labels) == {
        (i, c, s): 1 for i in range(8) for c in CONDITIONS for s in STYLES
    }
    assert Counter(l["answerability"] for l in labels) == {"answerable": 32, "missing": 16}
    assert generate(76907) == (bank, labels)
    assert generate(76908) != (bank, labels)
    for row, label in zip(bank, labels, strict=True):
        event, neighbor, chair, verb, d1, d2, _, _, value = ROWS[label["scenario"]]
        assert row["id"] == label["id"]
        assert row["question"].count("?") == row["question"].count(event) == 2
        assert label["fact_order"] == [0, 1]
        assert len(row["required"]) == len(label["claims"]) == 2
        assert row["required"] == [{k: c[k] for k in ("session", "turn")} for c in label["claims"]]
        assert label["claims"][0]["value"] == chair
        assert source(row, row["required"][0]) == f"{chair} {verb} the {event} on {display_date(d1, label['style'])}."
        if label["condition"] == "missing_or_reversed":
            assert label["claims"][1]["value"] is None and row["expected"] is None
        else:
            assert label["claims"][1]["value"] == value
            assert row["expected"] == " ".join(source(row, ref) for ref in row["required"])
        if label["condition"] == "outdated":
            i = label["scenario"]
            assert len({value, OTHER_VALUES[i], OLD_VALUES[i]}) == 3
            assert OTHER_VALUES[i] in row["history"][2]["turns"][2]["content"]
            assert OLD_VALUES[i] in row["history"][3]["turns"][2]["content"]
            assert neighbor in row["history"][2]["turns"][2]["content"]
            assert display_date("2016-01-02", label["style"]) in row["history"][3]["turns"][2]["content"]


def test_event_date_style_is_only_content_difference():
    bank, labels = generate(76907)
    pairs = defaultdict(dict)
    for row, label in zip(bank, labels, strict=True):
        pairs[label["pair_id"]][label["style"]] = row
    assert len(pairs) == 24
    for pair in pairs.values():
        named, iso = pair["named"], pair["iso"]
        scenario = int(next(k for k, v in pairs.items() if v is pair).split("-")[0])
        dates = (*ROWS[scenario][4:6], "2016-01-02")
        normalized = json.dumps(named, ensure_ascii=False)
        for day in dates:
            normalized = normalized.replace(display_date(day, "named"), day)
        normalized = json.loads(normalized)
        normalized["id"] = iso["id"]
        assert normalized == iso


def test_event_cli(tmp_path):
    script = Path(__file__).with_name("event_bank.py")
    labels_path = tmp_path / "labels.json"
    output = subprocess.check_output([sys.executable, str(script), "--seed", "76907", "--labels", str(labels_path)])
    bank, labels = generate(76907)
    assert json.loads(output) == bank
    assert json.loads(labels_path.read_text(encoding="utf-8")) == labels
