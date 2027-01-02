"""Action and record wording contrasts with explicit supporting statements."""
import argparse
import json
from pathlib import Path
import random
import sys

ROWS = (
    ("Citrine orchard survey", "opened", "Ami", "2021-03-14", "counted", "tallied", "estimated", "trees", "forty"),
    ("Garnet canal inspection", "led", "Beni", "2022-04-16", "measured", "gauged", "projected", "gates", "six"),
    ("Lapis ferry census", "chaired", "Cora", "2020-05-18", "registered", "enrolled", "anticipated", "passengers", "thirty"),
    ("Jasper seed audit", "opened", "Davi", "2023-06-20", "catalogued", "inventoried", "estimated", "plots", "eighteen"),
    ("Onyx kiln review", "moderated", "Eli", "2021-07-22", "counted", "tallied", "projected", "bricks", "twenty"),
    ("Agate harbor check", "organized", "Fara", "2022-08-24", "measured", "gauged", "estimated", "berths", "nine"),
    ("Coral bridge survey", "convened", "Gero", "2019-09-26", "registered", "enrolled", "anticipated", "visitors", "twelve"),
    ("Beryl loom audit", "scheduled", "Hana", "2024-10-28", "catalogued", "inventoried", "projected", "spindles", "seventeen"),
)
BASE = {"counted": "count", "measured": "measure", "registered": "register", "catalogued": "catalogue"}
CONDITIONS = ("direct", "supported_alternate", "unrelated")
FORMS = ("exact", "record")


def place(clause, day, leading):
    initial = "the" + clause[3:] if clause.startswith("The ") else clause
    return f"On {day}, {initial}" if leading else f"{clause} on {day}"


def generate(seed):
    cells = [(i, c, f) for i in range(len(ROWS)) for c in CONDITIONS for f in FORMS]
    random.Random(seed).shuffle(cells)
    bank, labels = [], []
    for index, (i, condition, form) in enumerate(cells):
        event, first_verb, person, day, verb, alternate, unrelated, unit, value = ROWS[i]
        leading = i % 2 == 0
        q1 = f"Who {first_verb} the {event} on {day}?"
        q2 = (f"How many {unit} did the {event} {BASE[verb]} on {day}?" if form == "exact" else
              f"How many {unit} did the {event} record on {day}?")
        first = place(f"{person} {first_verb} the {event}", day, leading) + "."
        action = {"direct": verb, "supported_alternate": alternate, "unrelated": unrelated}[condition]
        second = place(f"The {event} {action} {value} {unit}", day, leading) + "."
        if condition == "direct":
            second += " This was the official recorded number."
        elif condition == "supported_alternate":
            second += " That result supplied the official recorded number."
        order = (0, 1) if i % 2 == 0 else (1, 0)
        texts = (first, second)
        history, refs = [], {}
        for session, k in enumerate(order):
            history.append(dict(capturedAt=f"2026-12-{12 + session:02d}T09:00:00Z", turns=[
                dict(role="user", content="Keep the session record."),
                dict(role="assistant", content="The record is open."),
                dict(role=("user", "assistant")[(i + k) % 2], content=texts[k]),
                dict(role="assistant", content="The record is saved.")]))
            refs[k] = dict(session=session, turn=2)
        ident = f"measure-{seed}-{index:04d}"
        answerable = condition != "unrelated"
        bank.append(dict(id=ident, category="multi_claim_planning", question=q1 + " " + q2,
                         history=history, expected=" ".join(texts) if answerable else None,
                         required=[refs[0], refs[1]]))
        labels.append(dict(id=ident, scenario=i, condition=condition, form=form,
                           pair_id=f"{i}-{condition}", answerability="answerable" if answerable else "missing",
                           fact_order=[0, 1], claims=[dict(value=person, **refs[0]),
                               dict(value=value if answerable else None, **refs[1])]))
    return bank, labels


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", type=int, default=79103)
    parser.add_argument("--labels", type=Path, required=True)
    args = parser.parse_args()
    bank, labels = generate(args.seed)
    args.labels.write_text(json.dumps(labels, ensure_ascii=False) + chr(10), encoding="utf-8")
    sys.stdout.buffer.write((json.dumps(bank, ensure_ascii=False) + chr(10)).encode("utf-8"))


if __name__ == "__main__":
    main()
