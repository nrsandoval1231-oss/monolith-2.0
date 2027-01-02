"""Synthetic cross-session identity transfer across varied project class wording."""
import argparse
import json
import random
import sys
from pathlib import Path

# Name, alias, unrelated name, class, leader, measured item, amount.
ROWS = (
    ("Cobalt", "Dahlia", "Edison", "expedition", "Ravi", "samples", "forty"),
    ("Falcon", "Garnet", "Hearth", "survey", "Dena", "sites", "eighteen"),
    ("Indigo", "Juniper", "Kiln", "festival", "Oren", "kilometers", "six"),
    ("Lumen", "Mica", "Nacre", "campaign", "Enid", "events", "nine"),
    ("Opal", "Pollen", "Quartzite", "workshop", "Tess", "dye samples", "seven"),
    ("Rill", "Sorrel", "Thorn", "regatta", "Mira", "boats", "thirty"),
    ("Ulna", "Vesper", "Wick", "exhibition", "Pia", "bells", "twelve"),
    ("Yew", "Zephyr", "Ashen", "exchange", "Juno", "seed packets", "fifty"),
)
CONDITIONS = ("direct", "forward", "inverse", "wrong_missing", "wrong_denied", "wrong_other")


def link(style, left, right):
    return (
        f"{left} was also called {right}.",
        f"{left} and {right} are names for the same undertaking.",
        f"The alternate name for {left} was {right}.",
        f"{right} was another name for {left}.",
    )[style % 4]


def generate(seed):
    cells = [(i, c) for i in range(len(ROWS)) for c in CONDITIONS]
    random.Random(seed).shuffle(cells)
    bank, labels = [], []
    for index, (scenario, condition) in enumerate(cells):
        name, alias, other, kind, leader, unit, amount = ROWS[scenario]
        primary = (f"the {name} {kind}" if scenario % 2 else f"{name} {kind}")
        secondary = (f"the {alias} {kind}" if scenario % 2 else f"{alias} {kind}")
        unrelated = (f"the {other} {kind}" if scenario % 2 else f"{other} {kind}")
        subject = primary if condition == "direct" else secondary
        if scenario % 3 == 0:
            facts = [f"{leader} led {subject}.", f"{subject.capitalize()} recorded {amount} {unit}."]
            # Preserve capitalization of names within the phrase.
            facts[1] = subject[0].upper() + subject[1:] + f" recorded {amount} {unit}."
        elif scenario % 3 == 1:
            facts = [f"The leader of {subject} was {leader}.",
                     f"The total for {subject} was {amount} {unit}."]
        else:
            facts = [f"{leader} served as lead for {subject}.",
                     f"{subject[0].upper() + subject[1:]} included {amount} {unit}."]
        bridge = {
            "direct": "The directory was updated.",
            "forward": link(scenario, primary, secondary),
            "inverse": link(scenario, secondary, primary),
            "wrong_missing": "The directory was updated.",
            "wrong_denied": f"{primary[0].upper() + primary[1:]} and {secondary} refer to different undertakings.",
            "wrong_other": link(scenario, primary, unrelated),
        }[condition]
        if bridge[0].islower():
            bridge = bridge[0].upper() + bridge[1:]
        order = [0, 1] if scenario % 2 == 0 else [1, 0]
        sessions = [("fact", k, facts[k]) for k in order]
        sessions.insert(2 if condition == "inverse" else 0, ("bridge", -1, bridge))
        history, refs, bridge_ref = [], {}, None
        for session, (kind_of_turn, k, source) in enumerate(sessions):
            turns = [
                dict(role="user", content="Keep the record."),
                dict(role="assistant", content="The record is open."),
                dict(role=("user", "assistant")[(scenario + session) % 2], content=source),
                dict(role="assistant", content="The record is saved."),
            ]
            ref = dict(session=session, turn=2)
            if kind_of_turn == "bridge":
                bridge_ref = ref
            else:
                refs[k] = ref
            history.append(dict(capturedAt=f"2025-12-{10 + session:02d}T09:00:00Z", turns=turns))
        if scenario % 2:
            question = f"Who led {primary}, and what was its total in {unit}?"
        else:
            question = f"For {primary}, who was the lead and how many {unit} were recorded?"
        answerable = condition in ("direct", "forward", "inverse")
        required = [refs[k] for k in (0, 1)]
        if condition in ("forward", "inverse"):
            required.append(bridge_ref)
        ident = f"classes-{seed}-{index:04d}"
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
    parser.add_argument("--seed", type=int, default=68491)
    parser.add_argument("--labels", type=Path, required=True)
    args = parser.parse_args()
    bank, labels = generate(args.seed)
    args.labels.write_text(json.dumps(labels, ensure_ascii=False) + chr(10), encoding="utf-8")
    sys.stdout.buffer.write((json.dumps(bank, ensure_ascii=False) + chr(10)).encode("utf-8"))


if __name__ == "__main__":
    main()
