"""Synthetic clause attachment and dated identity development histories."""
import argparse
import json
from pathlib import Path
import random
import sys

ROWS = (
    ("Acacia", "Baobab", "Cypress", "Elara", "lanterns", "forty"),
    ("Delta", "Eston", "Fjord", "Mira", "pottery sets", "eighteen"),
    ("Glacier", "Helix", "Isthmus", "Soren", "kilometers", "six"),
    ("Junco", "Kelvin", "Lagoon", "Iona", "programs", "nine"),
    ("Mistral", "Nimbus", "Oasis", "Dara", "samples", "seven"),
    ("Peregrine", "Quartz", "Ridge", "Lina", "boats", "thirty"),
    ("Spruce", "Tundra", "Umber", "Orin", "bells", "twelve"),
    ("Vale", "Wicker", "Yarrow", "Esme", "seed packets", "fifty"),
)
CONDITIONS = ("valid", "unrelated", "reinstated", "wrong_conditional",
              "wrong_hedged", "wrong_denied")


def generate(seed):
    cells = [(i, c) for i in range(len(ROWS)) for c in CONDITIONS]
    random.Random(seed).shuffle(cells)
    bank, labels = [], []
    for index, (scenario, condition) in enumerate(cells):
        name, alias, other, leader, unit, amount = ROWS[scenario]
        a, b = f"the {name} project", f"the {alias} project"
        identity = (
            f"The {name} project is also known as {b}.",
            f"The {alias} project is another name for {a}.",
            f"The {name} project and {b} are the same project.",
            f"The {name} project also goes by the name of {b}.",
        )[scenario % 4]
        withdrawal = (
            f"The identification of {a} with {b} was withdrawn.",
            f"The earlier claim that {b} was {a} was retracted.",
            f"The identity link between {a} and {b} was rescinded.",
            f"The claim that {a} was another name for {b} was withdrawn.",
        )[scenario % 4]
        restored = (
            f"The identification of {a} with {b} was reinstated and {a} is {b}.",
            f"The earlier retraction was mistaken and {b} is another name for {a}.",
            f"The identity link between {a} and {b} is restored and both name the same project.",
            f"After review {a} was confirmed as another name for {b}.",
        )[scenario % 4]
        conditional = (
            f"The {name} project is also known as {b} only if the merger completes.",
            f"If the merger completes, {a} will be another name for {b}.",
            f"Provided the merger completes, {a} and {b} are the same project.",
            f"The {alias} project will be another name for {a} if the merger completes.",
        )[scenario % 4]
        hedged = (
            f"It is rumored that {a} is also known as {b}.",
            f"Someone suggested that {b} might be another name for {a}.",
            f"It remains unconfirmed whether {a} and {b} are the same project.",
            f"Perhaps {a} also goes by the name of {b}.",
        )[scenario % 4]
        denied = (
            f"The claim that {a} is also known as {b} is false.",
            f"Contrary to the earlier report, {b} is not {a}.",
            f"The {name} project and {b} are distinct projects.",
            f"The identification of {a} with {b} is denied.",
        )[scenario % 4]
        facts = [f"{leader} led {b}.",
                 f"The {alias} project recorded {amount} {unit}."]
        events = [(11, "identity", identity)]
        if condition == "unrelated":
            # Conditional scope is restricted to a different project and sentence.
            events = [(11, "identity", identity + f" The {other} project will expand if the grant arrives.")]
        elif condition == "reinstated":
            events.extend([(14, "withdrawal", withdrawal), (15, "restoration", restored)])
        elif condition == "wrong_conditional":
            events = [(11, "conditional", conditional)]
        elif condition == "wrong_hedged":
            events = [(11, "hedged", hedged)]
        elif condition == "wrong_denied":
            events.append((14, "denial", denied))
        records = events + [(12 + k, f"fact{k}", text) for k, text in enumerate(facts)]
        if scenario % 2:
            records = records[1::2] + records[::2]
        history, refs = [], {}
        for session, (day, key, text) in enumerate(records):
            turns = [dict(role="user", content="Keep the project record."),
                     dict(role="assistant", content="The record is open."),
                     dict(role=("user", "assistant")[(scenario + session) % 2], content=text),
                     dict(role="assistant", content="The record is saved.")]
            history.append(dict(capturedAt=f"2025-12-{day:02d}T09:00:00Z", turns=turns))
            refs[key] = dict(session=session, turn=2)
        answerable = condition in ("valid", "unrelated", "reinstated")
        decisive = {"valid": "identity", "unrelated": "identity", "reinstated": "restoration",
                    "wrong_conditional": "conditional", "wrong_hedged": "hedged",
                    "wrong_denied": "denial"}[condition]
        required = [refs["fact0"], refs["fact1"], refs[decisive]]
        ident = f"clause-{seed}-{index:04d}"
        question = f"For the {name} project, who led it and how many {unit} did it record?"
        bank.append(dict(id=ident, category="multi_claim_planning", question=question,
                         history=history, expected=" ".join(facts) if answerable else None,
                         required=required))
        labels.append(dict(id=ident, scenario=scenario, condition=condition,
                           answerability="answerable" if answerable else "missing",
                           claims=[dict(**refs[f"fact{k}"], value=(leader, amount)[k] if answerable else None)
                                   for k in (0, 1)],
                           events=[refs[key] for _, key, _ in events]))
    return bank, labels


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", type=int, default=73517)
    parser.add_argument("--labels", type=Path, required=True)
    args = parser.parse_args()
    bank, labels = generate(args.seed)
    args.labels.write_text(json.dumps(labels, ensure_ascii=False) + chr(10), encoding="utf-8")
    sys.stdout.buffer.write((json.dumps(bank, ensure_ascii=False) + chr(10)).encode("utf-8"))


if __name__ == "__main__":
    main()
