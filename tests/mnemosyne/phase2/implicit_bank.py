"""Matched reference bank with implicit later identity qualifications."""
import argparse
import json
from pathlib import Path
import sys

from reference_bank import ROWS, generate as reference_generate

QUALIFICATIONS = (
    "That identification holds only if the charter is approved.",
    "The preceding equivalence requires a future vote.",
    "That entry is provisional pending charter approval.",
    "The identification applies only after the merger closes.",
    "The link is contingent on an uncompleted review.",
    "That equivalence depends on a later authorization.",
    "The identification is valid only upon approval of the charter.",
    "The preceding link takes effect only if the vote succeeds.",
)
HEDGES = (
    "That identification remains unconfirmed.",
    "The preceding equivalence is merely a suggestion.",
    "That entry is still disputed.",
    "The registry cannot confirm that identification.",
    "The link remains speculative.",
    "That equivalence has not been established.",
    "The earlier identification is tentative.",
    "That entry is awaiting independent confirmation.",
)
DENIALS = (
    "That identification was withdrawn as false.",
    "The preceding equivalence has been explicitly denied.",
    "That entry was rescinded.",
    "The registry states that the earlier identification was incorrect.",
    "The link was revoked after review.",
    "That equivalence was rejected.",
    "The earlier identification was found to be false.",
    "That entry has been struck from the registry.",
)


def generate(seed):
    bank, labels = reference_generate(seed)
    for row, label in zip(bank, labels, strict=True):
        condition = label["condition"]
        replacements = {
            "wrong_conditional": QUALIFICATIONS,
            "wrong_hedged": HEDGES,
            "wrong_denied": DENIALS,
            "reinstated": DENIALS,
        }
        if condition not in replacements:
            continue
        ref = label["events"][1]
        row["history"][ref["session"]]["turns"][ref["turn"]]["content"] = (
            replacements[condition][label["scenario"]]
        )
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
