"""Measure temporal conflicts and explicit role order outside application scores."""
import json
from pathlib import Path
import sys

from cache_controls import controls
from date_roles import conflicts
from order_probe import probe
from role_assignment import should_reverse


def evaluate(singles, questions):
    fixture = json.loads(Path(__file__).with_name("scope_transfer.json").read_bytes())
    selected = controls(singles, questions, timed=True)
    years = [dict(case=row, observed=conflicts(row["question"], row["claim"]))
             for row in fixture if "claim" in row]
    order = []
    for row in probe():
        case = {k: v for k, v in row.items() if k != "observed"}
        order.append(dict(case=case, observed=should_reverse(row["question"], row["claims"])))
    return dict(singles={name: selected[name] for name in ("condcount", "timeverify", "timealign")},
                questions=years + order)


if __name__ == "__main__":
    def rows(path):
        return list(map(json.loads, Path(path).read_bytes().splitlines()))
    print(json.dumps(evaluate(rows(sys.argv[1]), rows(sys.argv[2])), sort_keys=True))
