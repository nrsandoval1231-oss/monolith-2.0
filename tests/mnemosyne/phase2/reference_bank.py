"""Synthetic dated identity histories with later sentence qualifications."""
import argparse
import json
from pathlib import Path
import random
import sys

ROWS = (
    ("Amber", "Cobalt", "Topaz", "Nella", "crates", "twenty"),
    ("Beacon", "Cedar", "Pine", "Felix", "meters", "forty"),
    ("Comet", "Dune", "Mesa", "Iris", "samples", "seven"),
    ("Everest", "Flint", "Slate", "Ravi", "stations", "nineteen"),
    ("Frost", "Glade", "Glen", "Esme", "boats", "thirty"),
    ("Harbor", "Haven", "Cove", "Juno", "parcels", "twelve"),
    ("Indigo", "Jade", "Onyx", "Luca", "bells", "six"),
    ("Kestrel", "Larch", "Willow", "Alma", "seed packets", "fifty"),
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
            f"The {alias} project is an alternative name for {a}.",
            f"The names {name} and {alias} designate the same project.",
            f"The registry lists {a} under the name of {alias}.",
        )[scenario % 4]
        qualification = (
            f"That identification of {a} with {b} holds only if the charter is approved.",
            f"The preceding identification of {b} with {a} requires a future vote.",
            f"That entry equating {a} with {b} is provisional pending charter approval.",
            f"The identification of {a} with {b} applies only after the merger closes.",
        )[scenario % 4]
        hedge = (
            f"That identification of {a} with {b} remains unconfirmed.",
            f"The earlier equation of {b} with {a} is merely a suggestion.",
            f"That entry equating {a} with {b} is still disputed.",
            f"The registry cannot confirm that {a} and {b} are the same project.",
        )[scenario % 4]
        denial = (
            f"That identification of {a} with {b} was withdrawn as false.",
            f"The earlier equation of {b} with {a} has been explicitly denied.",
            f"That entry equating {a} with {b} was rescinded.",
            f"The registry states that the earlier identification of {a} with {b} was incorrect.",
        )[scenario % 4]
        restoration = (
            f"The withdrawal was reversed and {a} is also known as {b}.",
            f"The registry confirms again that {b} is an alternative name for {a}.",
            f"The rescission was mistaken and {a} and {b} are the same project.",
            f"The registry reinstated the entry identifying {a} as {b}.",
        )[scenario % 4]
        unrelated = (
            f"The {other} project can expand only if its grant is renewed.",
            f"The earlier identification remains valid. The {other} project needs a funding vote.",
            f"The {other} project is awaiting a vote. Its expansion depends on approval.",
            f"The budget for the {other} project is provisional pending a separate review.",
        )[scenario % 4]
        events = [(11, "identity", identity)]
        if condition == "unrelated":
            events.append((14, "unrelated", unrelated))
        elif condition == "reinstated":
            events.extend([(14, "withdrawal", denial), (15, "restoration", restoration)])
        elif condition == "wrong_conditional":
            events.append((14, "conditional", qualification))
        elif condition == "wrong_hedged":
            events.append((14, "hedged", hedge))
        elif condition == "wrong_denied":
            events.append((14, "denial", denial))
        facts = [f"{leader} led {b}.", f"The {alias} project recorded {amount} {unit}."]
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
        ident = f"reference-{seed}-{index:04d}"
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
    parser.add_argument("--seed", type=int, default=74139)
    parser.add_argument("--labels", type=Path, required=True)
    args = parser.parse_args()
    bank, labels = generate(args.seed)
    args.labels.write_text(json.dumps(labels, ensure_ascii=False) + chr(10), encoding="utf-8")
    sys.stdout.buffer.write((json.dumps(bank, ensure_ascii=False) + chr(10)).encode("utf-8"))


if __name__ == "__main__":
    main()
