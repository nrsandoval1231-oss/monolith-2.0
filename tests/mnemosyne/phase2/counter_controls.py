"""Development component checks kept outside application accuracy."""
import json
from pathlib import Path
import sys

from cache_controls import controls
from learned_requests import predict_pair as statistical
from request_features import predict_pair as syntax


def check(single_rows, question_rows):
    fixture = json.loads(Path(__file__).with_name("request_transfer.json").read_bytes())
    if len(fixture) != len({r["question"] for r in fixture}) or len(fixture) != 64:
        raise ValueError("Incomplete transfer controls")
    prior = [r["case"] for r in question_rows if r["mode"] == "countmodel"]
    singles = controls(single_rows, question_rows, extra=True)
    return dict(singles={name: singles[name] for name in ("condraw", "condrule", "condlearn")},
                questions=[dict(case=c, syntax=syntax(c["question"]), statistical=statistical(c["question"]))
                           for c in fixture + prior])


if __name__ == "__main__":
    def rows(p):
        return list(map(json.loads, Path(p).read_bytes().splitlines()))
    print(json.dumps(check(rows(sys.argv[1]), rows(sys.argv[2])), sort_keys=True))
