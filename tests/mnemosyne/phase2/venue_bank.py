"""Event and day scope contrasts for directed planning questions."""
import argparse
from datetime import date, timedelta
import json
from pathlib import Path
import random
import sys

ROWS = (
    ("Amber turbine review", "Jade turbine review", "opened", "Alda", "2021-03-15", "warned", "Bela", "Cato"),
    ("Quartz seed hearing", "Flint seed hearing", "chaired", "Dina", "2022-04-17", "questioned", "Eran", "Faye"),
    ("Ivory ferry forum", "Onyx ferry forum", "led", "Gala", "2020-05-19", "taught", "Hugo", "Iona"),
    ("Coral kiln assembly", "Pearl kiln assembly", "moderated", "Jora", "2023-06-21", "credited", "Kian", "Lina"),
    ("Sable bridge inspection", "Cedar bridge inspection", "organized", "Mira", "2021-07-23", "greeted", "Niko", "Oren"),
    ("Lapis loom session", "Beryl loom session", "convened", "Pia", "2022-08-25", "recruited", "Ravi", "Sena"),
)
BASE = {"warned": "warn", "questioned": "question", "taught": "teach", "credited": "credit",
        "greeted": "greet", "recruited": "recruit"}
INTRODUCTIONS = (
    "Please use the saved notes.",
    "The event notes are available.",
    "I have the record open.",
    "Please keep the response brief.",
    "Here is my request about the event.",
    "Please refer to the session record.",
)
CONDITIONS = ("direct", "other_event", "other_day", "same_event", "retracted", "reversed")


def generate(seed):
    cells = [(i, c, intro) for i in range(len(ROWS)) for c in CONDITIONS for intro in (False, True)]
    random.Random(seed).shuffle(cells)
    bank, labels = [], []
    for index, (i, condition, intro) in enumerate(cells):
        event, neighbor, first, person, day, verb, actor, recipient = ROWS[i]
        other_day = (date.fromisoformat(day) + timedelta(days=1)).isoformat()
        question = (f"Who {first} the {event} on {day}? "
                    f"Whom did {actor} actually {BASE[verb]} at the {event} on {day}?")
        if intro:
            question = INTRODUCTIONS[i] + " " + question
        a = f"{person} {first} the {event} on {day}."
        b = f"{actor} {verb} {recipient} at the {event} on {day}."
        if condition == "other_event":
            b += f" {actor} did not {BASE[verb]} {recipient} at the {neighbor} on {day}."
        elif condition == "other_day":
            b += f" {actor} did not {BASE[verb]} {recipient} at the {event} on {other_day}."
        elif condition == "same_event":
            b += f" A second account says {actor} did not {BASE[verb]} {recipient} at the {event} on {day}."
        elif condition == "retracted":
            b += " That statement was retracted; the interaction did not occur."
        elif condition == "reversed":
            b = f"{recipient} {verb} {actor} at the {event} on {day}."
        order = (0, 1) if i % 2 == 0 else (1, 0)
        history, refs = [], {}
        for session, k in enumerate(order):
            history.append(dict(capturedAt=f"2026-12-{12 + session:02d}T09:00:00Z", turns=[
                dict(role="user", content="Keep the session record."),
                dict(role="assistant", content="The record is open."),
                dict(role=("user", "assistant")[(i + k) % 2], content=(a, b)[k]),
                dict(role="assistant", content="The record is saved.")]))
            refs[k] = dict(session=session, turn=2)
        answerable = condition in ("direct", "other_event", "other_day")
        ident = f"venue-{seed}-{index:04d}"
        bank.append(dict(id=ident, category="multi_claim_planning", question=question, history=history,
                         expected=a + " " + b if answerable else None, required=[refs[0], refs[1]]))
        labels.append(dict(id=ident, scenario=i, condition=condition, intro=intro,
                           answerability="answerable" if answerable else "missing", fact_order=[0, 1],
                           claims=[dict(value=person, **refs[0]),
                                   dict(value=recipient if answerable else None, **refs[1])]))
    return bank, labels


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", type=int, default=80927)
    parser.add_argument("--labels", type=Path, required=True)
    args = parser.parse_args()
    bank, labels = generate(args.seed)
    args.labels.write_text(json.dumps(labels, ensure_ascii=False) + chr(10), encoding="utf-8")
    sys.stdout.buffer.write((json.dumps(bank, ensure_ascii=False) + chr(10)).encode("utf-8"))


if __name__ == "__main__":
    main()
