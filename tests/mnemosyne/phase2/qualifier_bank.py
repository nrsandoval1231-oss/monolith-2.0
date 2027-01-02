"""Synthetic qualified identity claims with independently scoped conditions."""
import argparse
import json
from pathlib import Path
import random
import sys

ROWS = (
    ("Alder", "Bramble", "Clover", "Rhea", "vessels", "twenty"),
    ("Dahlia", "Eider", "Fallow", "Niko", "tiles", "forty"),
    ("Grove", "Heather", "Iris", "Ada", "stations", "seven"),
    ("Juniper", "Kauri", "Linden", "Tessa", "kilometers", "nineteen"),
    ("Meridian", "Nettle", "Olive", "Omar", "samples", "thirty"),
    ("Poppy", "Quill", "Rush", "Vera", "boats", "twelve"),
    ("Saffron", "Thistle", "Upland", "Leona", "bells", "six"),
    ("Vesper", "Wattle", "Yew", "Arden", "seed packets", "fifty"),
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
            f"The {name} project bears the alternate name of {alias}.",
            f"The {alias} project is the same undertaking as {a}.",
            f"The {name} and {alias} projects refer to one undertaking.",
            f"Within the registry, {a} is also listed as {b}.",
        )[scenario % 4]
        withdrawal = (
            f"The assertion equating {a} with {b} has been withdrawn.",
            f"The registry has struck out the identification of {b} with {a}.",
            f"The supposed equivalence of {a} and {b} was invalidated.",
            f"The statement identifying {a} as {b} has been revoked.",
        )[scenario % 4]
        restoration = (
            f"The withdrawal was reversed and {a} is also known as {b}.",
            f"The registry now confirms that {b} is the same undertaking as {a}.",
            f"The invalidation was mistaken and {a} and {b} are one project.",
            f"The revocation was rescinded and {a} is listed as {b}.",
        )[scenario % 4]
        conditional = (
            f"Only upon approval of the charter would {a} also be known as {b}.",
            f"Unless the charter is approved, {b} cannot be another name for {a}.",
            f"Should the charter be approved, {a} and {b} would be one undertaking.",
            f"The identification of {b} with {a} depends on the charter being approved.",
        )[scenario % 4]
        hedged = (
            f"The equivalence of {a} and {b} remains unconfirmed.",
            f"Some observers believe {b} could be another name for {a}.",
            f"Whether {a} and {b} refer to one project is still uncertain.",
            f"The registry tentatively lists {a} as {b}, pending confirmation.",
        )[scenario % 4]
        denied = (
            f"The assertion equating {a} with {b} is false.",
            f"The registry explicitly denies that {b} is another name for {a}.",
            f"The supposed equivalence of {a} and {b} was rejected.",
            f"The statement identifying {a} as {b} is incorrect.",
        )[scenario % 4]
        unrelated = (
            f"The {other} project may expand if its funding arrives.",
            f"Should its grant be renewed, the {other} project will add a site.",
            f"The {other} project will open a site provided its grant is renewed.",
            f"Approval of the {other} project depends on a separate funding vote.",
        )[scenario % 4]
        events = [(11, "identity", identity)]
        if condition == "unrelated":
            text = identity + " " + unrelated if scenario % 2 else unrelated + " " + identity
            events = [(11, "identity", text)]
        elif condition == "reinstated":
            events.extend([(14, "withdrawal", withdrawal), (15, "restoration", restoration)])
        elif condition == "wrong_conditional":
            events = [(11, "conditional", conditional)]
        elif condition == "wrong_hedged":
            events = [(11, "hedged", hedged)]
        elif condition == "wrong_denied":
            events.append((14, "denial", denied))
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
        ident = f"qualifier-{seed}-{index:04d}"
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
    parser.add_argument("--seed", type=int, default=74023)
    parser.add_argument("--labels", type=Path, required=True)
    args = parser.parse_args()
    bank, labels = generate(args.seed)
    args.labels.write_text(json.dumps(labels, ensure_ascii=False) + chr(10), encoding="utf-8")
    sys.stdout.buffer.write((json.dumps(bank, ensure_ascii=False) + chr(10)).encode("utf-8"))


if __name__ == "__main__":
    main()
