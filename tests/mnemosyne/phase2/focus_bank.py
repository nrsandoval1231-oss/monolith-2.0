"""Directed interaction planning contrasts across question emphasis and introductions."""
import argparse
import json
from pathlib import Path
import random
import sys

# Event, neighboring event, first action and actor, day, directed verb, actor, recipient.
ROWS = (
    ("Turquoise kiln review", "Copper kiln review", "opened", "Aven", "2021-03-15", "endorsed", "Bela", "Ciro"),
    ("Bronze harbor census", "Silver harbor census", "chaired", "Dara", "2022-04-17", "nominated", "Eli", "Fara"),
    ("Amber seed forum", "Jade seed forum", "led", "Gita", "2020-05-19", "commended", "Hugo", "Inez"),
    ("Opal canal audit", "Pearl canal audit", "moderated", "Jori", "2023-06-21", "congratulated", "Kira", "Luca"),
    ("Satin bridge hearing", "Velvet bridge hearing", "organized", "Mara", "2021-07-23", "welcomed", "Neri", "Omar"),
    ("Flint loom assembly", "Slate loom assembly", "convened", "Pia", "2022-08-25", "coached", "Ravi", "Sela"),
)
BASE = {"endorsed": "endorse", "nominated": "nominate", "commended": "commend",
        "congratulated": "congratulate", "welcomed": "welcome", "coached": "coach"}
INTRODUCTIONS = (
    "Please use the notes for this answer.",
    "The notes are available for reference.",
    "Please keep the answer concise.",
    "I have the event record handy.",
    "Please consider the saved record.",
    "Here is my request about the event.",
)
CONDITIONS = ("direct", "withdrawn", "reversed", "unrelated")


def generate(seed):
    cells = [(i, c, emphasis, intro) for i in range(len(ROWS)) for c in CONDITIONS
             for emphasis in (False, True) for intro in (False, True)]
    random.Random(seed).shuffle(cells)
    bank, labels = [], []
    for index, (i, condition, emphasis, intro) in enumerate(cells):
        event, neighbor, first, person, day, verb, actor, recipient = ROWS[i]
        q1 = f"Who {first} the {event} on {day}?"
        adverb = "actually " if emphasis else ""
        q2 = f"Whom did {actor} {adverb}{BASE[verb]} at the {event} on {day}?"
        question = q1 + " " + q2
        if intro:
            question = INTRODUCTIONS[i] + " " + question
        a = f"{person} {first} the {event} on {day}."
        b = f"{actor} {verb} {recipient} at the {event} on {day}."
        if condition == "withdrawn":
            b += " That statement was retracted; the interaction did not occur."
        elif condition == "reversed":
            b = f"{recipient} {verb} {actor} at the {event} on {day}."
        elif condition == "unrelated":
            b += f" {actor} did not {BASE[verb]} {recipient} at the {neighbor} on {day}. That denial applied only to the other event."
        order = (0, 1) if i % 2 == 0 else (1, 0)
        history, refs = [], {}
        for session, k in enumerate(order):
            history.append(dict(capturedAt=f"2026-12-{12 + session:02d}T09:00:00Z", turns=[
                dict(role="user", content="Keep the session record."),
                dict(role="assistant", content="The record is open."),
                dict(role=("user", "assistant")[(i + k) % 2], content=(a, b)[k]),
                dict(role="assistant", content="The record is saved.")]))
            refs[k] = dict(session=session, turn=2)
        answerable = condition in ("direct", "unrelated")
        ident = f"focus-{seed}-{index:04d}"
        bank.append(dict(id=ident, category="multi_claim_planning", question=question, history=history,
                         expected=a + " " + b if answerable else None, required=[refs[0], refs[1]]))
        labels.append(dict(id=ident, scenario=i, condition=condition, emphasis=emphasis, intro=intro,
                           answerability="answerable" if answerable else "missing", fact_order=[0, 1],
                           claims=[dict(value=person, **refs[0]),
                                   dict(value=recipient if answerable else None, **refs[1])]))
    return bank, labels


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", type=int, default=80519)
    parser.add_argument("--labels", type=Path, required=True)
    args = parser.parse_args()
    bank, labels = generate(args.seed)
    args.labels.write_text(json.dumps(labels, ensure_ascii=False) + chr(10), encoding="utf-8")
    sys.stdout.buffer.write((json.dumps(bank, ensure_ascii=False) + chr(10)).encode("utf-8"))


if __name__ == "__main__":
    main()
