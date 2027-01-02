"""Synthetic identity histories with varied correction and restoration wording."""
import argparse
import json
from pathlib import Path
import random
import sys

ROWS = (
    ("Alder", "Pine", "Birch", "Mara", "kites", "thirty"),
    ("Beacon", "Signal", "Lantern", "Dina", "pots", "twenty"),
    ("Cedar", "Spruce", "Fir", "Emil", "kilometers", "eight"),
    ("Delta", "Estuary", "Creek", "Iris", "programs", "twelve"),
    ("Echo", "Refrain", "Chorus", "Noel", "samples", "fifteen"),
    ("Frost", "Hail", "Sleet", "Zara", "boats", "forty"),
    ("Granite", "Basalt", "Shale", "Lior", "bells", "six"),
    ("Harbor", "Cove", "Inlet", "Tessa", "seed packets", "nine"),
)
CONDITIONS = ("valid", "unrelated", "reinstated", "wrong_withdrawn", "wrong_denied",
              "wrong_ambiguous")


def generate(seed):
    cells = [(i, condition) for i in range(len(ROWS)) for condition in CONDITIONS]
    random.Random(seed).shuffle(cells)
    bank, labels = [], []
    for index, (scenario, condition) in enumerate(cells):
        name, alias, other, leader, unit, amount = ROWS[scenario]
        assertion = f"The {name} project is also known as the {alias} project."
        denial = (
            f"The {name} project is not known as the {alias} project.",
            f"The {alias} project has never been another name for the {name} project.",
            f"The {name} project and the {alias} project are separate projects.",
        )[scenario % 3]
        withdrawal = (
            f"The identification of the {name} project with the {alias} project was retracted. They are separate projects.",
            f"Correction to the earlier record, the {alias} project is distinct from the {name} project.",
            f"The earlier claim that the {name} project was the {alias} project has been withdrawn.",
            f"Those records were mistaken. The {alias} project and the {name} project are different projects.",
        )[scenario % 4]
        restoration = (
            f"The earlier retraction was mistaken. The {name} project is also known as the {alias} project.",
            f"The {alias} project is the same project as the {name} project. The separation notice was rescinded.",
            f"Reinstated after review, the {name} project is also known as the {alias} project.",
            f"Despite the prior withdrawal, the {alias} project and the {name} project are one project.",
        )[scenario % 4]
        facts = [f"{leader} led the {alias} project.",
                 f"The {alias} project recorded {amount} {unit}."]
        # Each item is (day, label, literal text). The competing same-day statements
        # have equal timestamps, so their array order cannot resolve their conflict.
        events = [(11, "identity", assertion)]
        if condition == "unrelated":
            events.append((14, "unrelated", (
                f"The venue for the {other} project changed on December 14.",
                f"A December 14 update corrected the {other} project venue.",
            )[scenario % 2]))
        elif condition == "reinstated":
            events.extend([(14, "withdrawal", withdrawal), (15, "restoration", restoration)])
        elif condition == "wrong_withdrawn":
            events.append((14, "withdrawal", withdrawal))
        elif condition == "wrong_denied":
            events.append((14, "denial", denial))
        elif condition == "wrong_ambiguous":
            events.extend([(14, "denial", denial), (14, "conflicting_identity", assertion)])
        records = events + [(12 + k, f"fact{k}", text) for k, text in enumerate(facts)]
        if scenario % 2 == 0:
            # This later date concerns an unrelated project and has no identity effect.
            records.append((16, "date_distractor",
                            f"The {other} project opened its exhibition on December 16."))
        # Retrieval order deliberately differs from event time in half the scenarios.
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
                    "wrong_withdrawn": "withdrawal", "wrong_denied": "denial",
                    "wrong_ambiguous": "denial"}[condition]
        required = [refs["fact0"], refs["fact1"], refs[decisive]]
        ident = f"revision-{seed}-{index:04d}"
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
    parser.add_argument("--seed", type=int, default=71617)
    parser.add_argument("--labels", type=Path, required=True)
    args = parser.parse_args()
    bank, labels = generate(args.seed)
    args.labels.write_text(json.dumps(labels, ensure_ascii=False) + chr(10), encoding="utf-8")
    sys.stdout.buffer.write((json.dumps(bank, ensure_ascii=False) + chr(10)).encode("utf-8"))


if __name__ == "__main__":
    main()
