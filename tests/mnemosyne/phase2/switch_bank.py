"""Synthetic scheduling contrasts with anaphoric qualifications."""
import argparse
import json
from pathlib import Path
import random
import sys

ROWS = (
    ("Malachite depot briefing", "opened", "Asha", "2021-03-12", "drivers", "forty"),
    ("Beryl ferry drill", "chaired", "Bram", "2022-04-14", "boats", "six"),
    ("Coral kiln review", "led", "Cleo", "2020-05-16", "inspectors", "thirty"),
    ("Jade canal survey", "opened", "Dion", "2023-06-18", "teams", "eighteen"),
    ("Quartz orchard forum", "moderated", "Ena", "2021-07-20", "Faron", "Gita"),
    ("Amber harbor hearing", "organized", "Hugo", "2022-08-22", "Ines", "Jori"),
    ("Copper bridge assembly", "convened", "Kara", "2019-09-24", "Leto", "Mina"),
    ("Sable loom session", "scheduled", "Neri", "2024-10-26", "Oren", "Pia"),
)
CONDITIONS = ("direct", "unrelated_range", "scheduled", "withdrawn", "conditional", "forecast")


def generate(seed):
    cells = [(i, c) for i in range(len(ROWS)) for c in CONDITIONS]
    random.Random(seed).shuffle(cells)
    bank, labels = [], []
    for index, (i, condition) in enumerate(cells):
        event, first, person, day, arg, value = ROWS[i]
        quantity = i < 4
        office = f"{event} office"
        obj = f"{value} {arg}" if quantity else value
        tail = "" if quantity else f" for the {event}"
        q1 = f"Who {first} the {event} on {day}?"
        q2 = (f"How many {arg} did the {office} actually schedule on {day}?" if quantity else
              f"Whom did the {office} actually schedule for the {event} on {day}?")
        a = f"{person} {first} the {event} on {day}."
        if condition in ("direct", "unrelated_range"):
            b = f"The {office} scheduled {obj}{tail} on {day}."
            if condition == "unrelated_range":
                b += " The weather forecast ran from 2015-02-01 to 2015-02-05. That range concerned the weather forecast only."
        elif condition == "scheduled":
            b = f"The {office} booked {obj}{tail} on {day}. That booking was completed and entered as the scheduling action."
        elif condition == "withdrawn":
            b = f"The {office} proposed scheduling {obj}{tail} on {day}. That proposal was withdrawn before any scheduling occurred."
        elif condition == "conditional":
            b = f"The {office} proposed scheduling {obj}{tail} on {day}. That proposal required approval, which never came."
        else:
            unknown = "number" if quantity else "person"
            b = f"The {office} forecast that it would schedule {obj}{tail} on {day}. That was only a forecast; the actual {unknown} scheduled was not recorded."
        order = (0, 1) if i % 2 == 0 else (1, 0)
        history, refs = [], {}
        for session, k in enumerate(order):
            history.append(dict(capturedAt=f"2026-12-{12 + session:02d}T09:00:00Z", turns=[
                dict(role="user", content="Keep the session record."),
                dict(role="assistant", content="The record is open."),
                dict(role=("user", "assistant")[(i + k) % 2], content=(a, b)[k]),
                dict(role="assistant", content="The record is saved.")]))
            refs[k] = dict(session=session, turn=2)
        answerable = condition in ("direct", "unrelated_range", "scheduled")
        ident = f"switch-{seed}-{index:04d}"
        bank.append(dict(id=ident, category="multi_claim_planning", question=q1 + " " + q2,
                         history=history, expected=a + " " + b if answerable else None,
                         required=[refs[0], refs[1]]))
        labels.append(dict(id=ident, scenario=i, condition=condition,
                           answerability="answerable" if answerable else "missing", fact_order=[0, 1],
                           claims=[dict(value=person, **refs[0]),
                                   dict(value=value if answerable else None, **refs[1])]))
    return bank, labels


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", type=int, default=79319)
    parser.add_argument("--labels", type=Path, required=True)
    args = parser.parse_args()
    bank, labels = generate(args.seed)
    args.labels.write_text(json.dumps(labels, ensure_ascii=False) + chr(10), encoding="utf-8")
    sys.stdout.buffer.write((json.dumps(bank, ensure_ascii=False) + chr(10)).encode("utf-8"))


if __name__ == "__main__":
    main()
