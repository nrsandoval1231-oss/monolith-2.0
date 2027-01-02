"""Check year and ordering decisions separately from application recall."""
import json
from pathlib import Path
import sys

from cache_controls import controls
from event_scope import conflict
from claim_order import should_reverse


def check(single_rows, question_rows):
    fixture = json.loads(Path(__file__).with_name("scope_transfer.json").read_bytes())
    singles = controls(single_rows, question_rows, scope=True)
    return dict(singles={name: singles[name] for name in ("condcount", "scopeyear", "scopeorder")},
                questions=[dict(case=c, observed=(conflict(c["question"], c["claim"]) if "claim" in c
                                                   else should_reverse(c["question"], c["claims"])))
                           for c in fixture])


if __name__ == "__main__":
    def rows(p):
        return list(map(json.loads, Path(p).read_bytes().splitlines()))
    print(json.dumps(check(rows(sys.argv[1]), rows(sys.argv[2])), sort_keys=True))
