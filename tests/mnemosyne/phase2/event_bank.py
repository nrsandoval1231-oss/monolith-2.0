"""Matched named and ISO dates in explicit two-question development cases."""
import argparse
from datetime import date
import json
from pathlib import Path
import random
import sys

# Event, neighbor, first value and verb, two dates, second relation or quantity.
ROWS = (
    ("Opal orchard census", "Pearl orchard census", "Rina", "enumerated", "2021-05-11", "2021-06-17",
     "quantity", "trees", "forty"),
    ("Flint quarry review", "Slate quarry review", "Daro", "reviewed", "2022-03-08", "2022-04-19",
     "quantity", "pits", "eighteen"),
    ("Willow port inspection", "Alder port inspection", "Inez", "inspected", "2020-07-04", "2020-08-16",
     "quantity", "berths", "thirty"),
    ("Copper herb trial", "Bronze herb trial", "Oren", "supervised", "2023-02-09", "2023-03-21",
     "quantity", "plots", "seven"),
    ("Cedar atlas seminar", "Maple atlas seminar", "Dara", "moderated", "2021-01-12", "2021-02-18",
     "brief", "Mira", "Nadia"),
    ("Sable kiln forum", "Umber kiln forum", "Lina", "opened", "2022-04-06", "2022-05-24",
     "advise", "Tessa", "Keon"),
    ("Velvet stage meeting", "Velour stage meeting", "Esme", "convened", "2019-09-03", "2019-10-15",
     "interview", "Ravi", "Pia"),
    ("Nickel pump hearing", "Zinc pump hearing", "Luca", "organized", "2024-11-07", "2024-12-20",
     "consult", "Niko", "Omar"),
)
CONDITIONS = ("direct", "missing_or_reversed", "outdated")
STYLES = ("named", "iso")
OTHER_VALUES = ("fifty", "twenty", "sixty", "nine", "Elin", "Jules", "Neri", "Lio")
OLD_VALUES = ("seventy", "twelve", "ninety", "five", "Pavel", "Soren", "Tari", "Ari")
MONTHS = ("January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December")
VERBS = {"brief": ("briefed", "brief"), "advise": ("advised", "advise"),
         "interview": ("interviewed", "interview"), "consult": ("consulted", "consult")}


def display_date(iso, style):
    day = date.fromisoformat(iso)
    return iso if style == "iso" else f"{MONTHS[day.month - 1]} {day.day}, {day.year}"


def generate(seed):
    cells = [(i, c, s) for i in range(len(ROWS)) for c in CONDITIONS for s in STYLES]
    random.Random(seed).shuffle(cells)
    bank, labels = [], []
    for index, (scenario, condition, style) in enumerate(cells):
        event, neighbor, chair, verb, day1, day2, kind, arg, value = ROWS[scenario]
        d1, d2 = display_date(day1, style), display_date(day2, style)
        question1 = f"Who {verb} the {event} on {d1}?"
        fact1 = f"{chair} {verb} the {event} on {d1}."
        if kind == "quantity":
            question2 = f"How many {arg} did the {event} record on {d2}?"
            fact2 = f"The {event} recorded {value} {arg} on {d2}."
            absent = f"The venue for the {event} on {d2} was published."
            other = f"The {neighbor} recorded {OTHER_VALUES[scenario]} {arg} on {d2}."
            old = f"The {event} recorded {OLD_VALUES[scenario]} {arg} on {display_date('2016-01-02', style)}."
        else:
            past, base = VERBS[kind]
            question2 = f"Whom did {arg} {base} about the {event} on {d2}?"
            fact2 = f"{arg} {past} {value} about the {event} on {d2}."
            absent = f"{value} {past} {arg} about the {event} on {d2}."
            other = f"{arg} {past} {OTHER_VALUES[scenario]} about the {neighbor} on {d2}."
            old = (f"{arg} {past} {OLD_VALUES[scenario]} about the {event} on "
                   f"{display_date('2016-01-02', style)}.")
        texts = [fact1, absent if condition == "missing_or_reversed" else fact2]
        source_order = (0, 1) if scenario % 2 == 0 else (1, 0)
        history, refs = [], {}
        for session, k in enumerate(source_order):
            history.append(dict(capturedAt=f"2026-12-{12 + session:02d}T09:00:00Z", turns=[
                dict(role="user", content="Keep the event record."),
                dict(role="assistant", content="The record is open."),
                dict(role=("user", "assistant")[(scenario + k) % 2], content=texts[k]),
                dict(role="assistant", content="The record is saved.")]))
            refs[k] = dict(session=session, turn=2)
        if condition == "outdated":
            for session, text in enumerate((other, old)):
                history.append(dict(capturedAt=f"2026-12-{14 + session:02d}T09:00:00Z", turns=[
                    dict(role="user", content="Keep the additional record."),
                    dict(role="assistant", content="The record is open."),
                    dict(role="user", content=text),
                    dict(role="assistant", content="The record is saved.")]))
        ident = f"event-{seed}-{index:04d}"
        answerable = condition != "missing_or_reversed"
        bank.append(dict(id=ident, category="multi_claim_planning",
                         question=question1 + " " + question2, history=history,
                         expected=" ".join(texts) if answerable else None,
                         required=[refs[0], refs[1]]))
        labels.append(dict(id=ident, scenario=scenario, condition=condition, style=style,
                           pair_id=f"{scenario}-{condition}",
                           answerability="answerable" if answerable else "missing",
                           fact_order=[0, 1], claims=[
                               dict(value=chair, **refs[0]),
                               dict(value=value if answerable else None, **refs[1])]))
    return bank, labels


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", type=int, default=76907)
    parser.add_argument("--labels", type=Path, required=True)
    args = parser.parse_args()
    bank, labels = generate(args.seed)
    args.labels.write_text(json.dumps(labels, ensure_ascii=False) + chr(10), encoding="utf-8")
    sys.stdout.buffer.write((json.dumps(bank, ensure_ascii=False) + chr(10)).encode("utf-8"))


if __name__ == "__main__":
    main()
