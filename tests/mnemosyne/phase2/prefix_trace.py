"""Compare discourse normalization on synthetic inputs without passing labels to readers."""
import json
from pathlib import Path
import sys

from prefix_model import normalize, TRAIN
from prefix_rules import split_intro


def transform(mode, question):
    if mode == "prefixrule":
        return split_intro(question)
    if mode not in ("prefixnb", "prefixsafe"):
        raise ValueError(mode)
    return normalize(question, safe=mode == "prefixsafe")


if __name__ == "__main__":
    modes = ("prefixrule", "prefixnb", "prefixsafe")
    banks = [json.loads(Path(name).read_bytes()) for name in sys.argv[1:]]
    print(json.dumps({"training": TRAIN, "rows": [
        {"id": c["id"], "queries": {m: transform(m, c["question"]) for m in modes}}
        for bank in banks for c in bank]}, sort_keys=True))
