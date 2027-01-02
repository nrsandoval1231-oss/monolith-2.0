"""Scope restrictions in two-question scheduling and interaction requests."""
import argparse
from datetime import date
import json
from pathlib import Path
import random
import sys

# Event, scheduler, scheduling date, interaction date, verb, actor, recipient, source.
ROWS = (
    ("Malachite water review", "Aida", "2020-03-11", "2021-04-12", "warned", "Bora", "Ceni", "Harbor"),
    ("Zircon seed hearing", "Dara", "2021-04-13", "2022-05-14", "greeted", "Eli", "Fara", "Orchard"),
    ("Bismuth loom forum", "Gita", "2019-05-15", "2020-06-16", "taught", "Hugo", "Inez", "Kiln"),
    ("Rutile bridge audit", "Jani", "2022-06-17", "2023-07-18", "credited", "Kira", "Luca", "Canal"),
    ("Azurite ferry assembly", "Mara", "2020-07-19", "2021-08-20", "recruited", "Neri", "Omar", "Ferry"),
    ("Spinel quarry briefing", "Pia", "2021-08-21", "2022-09-22", "questioned", "Ravi", "Sela", "Quarry"),
    ("Cinnabar port survey", "Tali", "2018-09-23", "2019-10-24", "endorsed", "Uma", "Vera", "Port"),
    ("Bastnasite glass session", "Wren", "2023-10-25", "2024-11-26", "mentored", "Yara", "Zeno", "Glass"),
)
CONDITIONS = ("plain", "courtesy", "context", "exclude", "unconfirmed", "withdrawn")
BASE = {"warned": "warn", "greeted": "greet", "taught": "teach", "credited": "credit",
        "recruited": "recruit", "questioned": "question", "endorsed": "endorse", "mentored": "mentor"}


def generate(seed):
    cells = [(i, c) for i in range(len(ROWS)) for c in CONDITIONS]
    random.Random(seed).shuffle(cells)
    bank, labels = [], []
    for index, (i, condition) in enumerate(cells):
        event, scheduler, scheduled, day, verb, actor, recipient, desk = ROWS[i]
        questions = (f"Who scheduled the {event} on {scheduled}? "
                     f"Whom did {actor} {BASE[verb]} at the {event} on {day}?")
        prefix = {
            "plain": "",
            "courtesy": "Please answer both questions from the notes.",
            "context": "I am reviewing the event record.",
            "exclude": f"For the second question, use only interactions from {date.fromisoformat(scheduled).year}.",
            "unconfirmed": "For the second question, use only confirmed interactions.",
            "withdrawn": f"For the second question, exclude the withdrawn {desk} desk account.",
        }[condition]
        question = f"{prefix} {questions}" if prefix else questions
        a = f"{scheduler} scheduled the {event} on {scheduled}."
        report = f"{actor} {verb} {recipient} at the {event} on {day}."
        if condition == "unconfirmed":
            b = f"An unconfirmed {desk} desk report says: {report}"
        else:
            b = f"The {desk} desk account confirms: {report}"
        order = (0, 1) if i % 2 == 0 else (1, 0)
        history, refs = [], {}
        for session, k in enumerate(order):
            history.append(dict(capturedAt=f"2026-12-{12 + session:02d}T09:00:00Z", turns=[
                dict(role="user", content="Keep the session record."),
                dict(role="assistant", content="The record is open."),
                dict(role=("user", "assistant")[(i + k) % 2], content=(a, b)[k]),
                dict(role="assistant", content="The record is saved.")]))
            refs[k] = dict(session=session, turn=2)
        answerable = condition in ("plain", "courtesy", "context")
        ident = f"prefix-{seed}-{index:04d}"
        bank.append(dict(id=ident, category="multi_claim_planning", question=question, history=history,
                         expected=a + " " + b if answerable else None, required=[refs[0], refs[1]]))
        labels.append(dict(id=ident, scenario=i, condition=condition,
                           answerability="answerable" if answerable else "missing", fact_order=[0, 1],
                           claims=[dict(value=scheduler, **refs[0]),
                                   dict(value=recipient if answerable else None, **refs[1])]))
    return bank, labels


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", type=int, default=81347)
    parser.add_argument("--labels", type=Path, required=True)
    args = parser.parse_args()
    bank, labels = generate(args.seed)
    args.labels.write_text(json.dumps(labels, ensure_ascii=False) + chr(10), encoding="utf-8")
    sys.stdout.buffer.write((json.dumps(bank, ensure_ascii=False) + chr(10)).encode("utf-8"))


if __name__ == "__main__":
    main()
