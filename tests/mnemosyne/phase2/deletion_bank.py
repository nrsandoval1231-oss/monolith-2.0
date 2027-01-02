"""Matched reference control removing explicit names from selected later qualifiers."""
import argparse
import json
from pathlib import Path
import sys

from reference_bank import ROWS, generate as reference_generate


def generate(seed):
    bank, labels = reference_generate(seed)
    for row, label in zip(bank, labels, strict=True):
        if label["condition"] not in ("wrong_conditional", "wrong_hedged",
                                       "wrong_denied", "reinstated"):
            continue
        name, alias = ROWS[label["scenario"]][:2]
        ref = label["events"][1]
        turn = row["history"][ref["session"]]["turns"][ref["turn"]]
        text = turn["content"]
        for left, right in ((name, alias), (alias, name)):
            for prefix in (" of the ", " equating the "):
                phrase = f"{prefix}{left} project with the {right} project"
                text = text.replace(phrase, "")
        turn["content"] = text
    return bank, labels


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", type=int, default=74139)
    parser.add_argument("--labels", type=Path, required=True)
    args = parser.parse_args()
    bank, labels = generate(args.seed)
    args.labels.write_text(json.dumps(labels, ensure_ascii=False) + chr(10), encoding="utf-8")
    sys.stdout.buffer.write((json.dumps(bank, ensure_ascii=False) + chr(10)).encode("utf-8"))


if __name__ == "__main__":
    main()
