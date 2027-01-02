"""Synthetic cross-session project identity bridges for two requested facts."""
import argparse
import json
import random
import sys
from pathlib import Path

# Project, alias, other project, leader, measured property, amount.
ROWS = (
    ("Aster", "Bracken", "Cinder", "Neri", "lanterns", "forty"),
    ("Dune", "Ember", "Fjord", "Sela", "lots", "eighteen"),
    ("Grove", "Haven", "Ivory", "Inez", "kilometers", "six"),
    ("Jasper", "Kestrel", "Larch", "Arlo", "programs", "nine"),
    ("Morrow", "Nimbus", "Onyx", "Asha", "dye samples", "seven"),
    ("Pebble", "Quartz", "Reed", "Rena", "boats", "thirty"),
    ("Sable", "Thistle", "Umber", "Elva", "bells", "twelve"),
    ("Vale", "Wren", "Yarrow", "Tavi", "seed packets", "fifty"),
)
CONDITIONS = ("direct", "forward", "inverse", "wrong_missing", "wrong_denied", "wrong_other")


def generate(seed):
    cells = [(i, c) for i in range(len(ROWS)) for c in CONDITIONS]
    random.Random(seed).shuffle(cells)
    bank, labels = [], []
    for index, (scenario, condition) in enumerate(cells):
        name, alias, other, leader, unit, amount = ROWS[scenario]
        subject = name if condition == "direct" else alias
        facts = [f"{leader} led the {subject} project.",
                 f"The {subject} project recorded {amount} {unit}."]
        bridge = {
            "direct": "The project directory was updated.",
            "forward": f"The {name} project is also known as the {alias} project.",
            "inverse": f"The {alias} project is also known as the {name} project.",
            "wrong_missing": "The project directory was updated.",
            "wrong_denied": f"The {name} project is not known as the {alias} project.",
            "wrong_other": f"The {name} project is also known as the {other} project.",
        }[condition]
        order = [0, 1] if scenario % 2 == 0 else [1, 0]
        sessions = [("fact", k, facts[k]) for k in order]
        sessions.insert(2 if condition == "inverse" else 0, ("bridge", -1, bridge))
        history, refs, bridge_ref = [], {}, None
        for session, (kind, k, source) in enumerate(sessions):
            turns = [
                dict(role="user", content="Keep the project record."),
                dict(role="assistant", content="The record is open."),
                dict(role=("user", "assistant")[(scenario + session) % 2], content=source),
                dict(role="assistant", content="The record is saved."),
            ]
            ref = dict(session=session, turn=2)
            if kind == "bridge":
                bridge_ref = ref
            else:
                refs[k] = ref
            history.append(dict(capturedAt=f"2025-12-{10 + session:02d}T09:00:00Z", turns=turns))
        question = f"For the {name} project, who led it and how many {unit} did it record?"
        answerable = condition in ("direct", "forward", "inverse")
        required = [refs[k] for k in (0, 1)]
        if condition in ("forward", "inverse"):
            required.append(bridge_ref)
        ident = f"bridge-{seed}-{index:04d}"
        bank.append(dict(id=ident, category="multi_claim_planning", question=question,
                         history=history, expected=" ".join(facts) if answerable else None,
                         required=required))
        labels.append(dict(id=ident, scenario=scenario, condition=condition,
                           answerability="answerable" if answerable else "missing",
                           claims=[dict(**refs[k], value=(leader, amount)[k] if answerable else None)
                                   for k in (0, 1)]))
    return bank, labels


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", type=int, default=67113)
    parser.add_argument("--labels", type=Path, required=True)
    args = parser.parse_args()
    bank, labels = generate(args.seed)
    args.labels.write_text(json.dumps(labels, ensure_ascii=False) + chr(10), encoding="utf-8")
    sys.stdout.buffer.write((json.dumps(bank, ensure_ascii=False) + chr(10)).encode("utf-8"))


if __name__ == "__main__":
    main()
