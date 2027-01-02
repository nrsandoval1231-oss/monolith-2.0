"""Two-request planning contrasts for directed event relations."""
import argparse
from datetime import date, timedelta
import json
from pathlib import Path
import random
import sys

# Event, first action and actor, date, directed action, subject, recipient.
ROWS = (
    ("Carnelian seed forum", "opened", "Ari", "2021-03-15", "briefed", "Bela", "Cora"),
    ("Garnet loom audit", "chaired", "Dina", "2022-04-17", "advised", "Eli", "Fara"),
    ("Lazuli ferry review", "led", "Gita", "2020-05-19", "interviewed", "Hugo", "Inez"),
    ("Jasper canal hearing", "moderated", "Jori", "2023-06-21", "consulted", "Kira", "Luca"),
    ("Onyx kiln assembly", "organized", "Mara", "2021-07-23", "introduced", "Neri", "Omar"),
    ("Agate orchard inspection", "convened", "Pia", "2022-08-25", "notified", "Ravi", "Sela"),
    ("Coral harbor briefing", "scheduled", "Tali", "2019-09-27", "thanked", "Uma", "Vera"),
    ("Beryl bridge session", "opened", "Wren", "2024-10-29", "appointed", "Yara", "Zeno"),
)
BASE = {"briefed": "brief", "advised": "advise", "interviewed": "interview",
        "consulted": "consult", "introduced": "introduce", "notified": "notify",
        "thanked": "thank", "appointed": "appoint"}
CONDITIONS = ("direct", "preamble", "reversed", "wrong_day", "withdrawn", "proposed")
PREAMBLE = "Please answer both questions using the records."


def generate(seed):
    cells = [(i, c) for i in range(len(ROWS)) for c in CONDITIONS]
    random.Random(seed).shuffle(cells)
    bank, labels = [], []
    for index, (i, condition) in enumerate(cells):
        event, first, person, day, verb, actor, recipient = ROWS[i]
        q1 = f"Who {first} the {event} on {day}?"
        q2 = f"Whom did {actor} actually {BASE[verb]} at the {event} on {day}?"
        question = q1 + " " + q2
        if condition == "preamble":
            question = PREAMBLE + " " + question
        a = f"{person} {first} the {event} on {day}."
        b = f"{actor} {verb} {recipient} at the {event} on {day}."
        if condition == "reversed":
            b = f"{recipient} {verb} {actor} at the {event} on {day}."
        elif condition == "wrong_day":
            other = (date.fromisoformat(day) + timedelta(days=1)).isoformat()
            b = f"{actor} {verb} {recipient} at the {event} on {other}."
        elif condition == "withdrawn":
            b += " That statement was retracted; the interaction did not occur."
        elif condition == "proposed":
            b = f"It was proposed that {actor} would {BASE[verb]} {recipient} at the {event} on {day}. That proposal was never carried out."
        order = (0, 1) if i % 2 == 0 else (1, 0)
        history, refs = [], {}
        for session, k in enumerate(order):
            history.append(dict(capturedAt=f"2026-12-{12 + session:02d}T09:00:00Z", turns=[
                dict(role="user", content="Keep the session record."),
                dict(role="assistant", content="The record is open."),
                dict(role=("user", "assistant")[(i + k) % 2], content=(a, b)[k]),
                dict(role="assistant", content="The record is saved.")]))
            refs[k] = dict(session=session, turn=2)
        answerable = condition in ("direct", "preamble")
        ident = f"fusion-{seed}-{index:04d}"
        bank.append(dict(id=ident, category="multi_claim_planning", question=question, history=history,
                         expected=a + " " + b if answerable else None, required=[refs[0], refs[1]]))
        labels.append(dict(id=ident, scenario=i, condition=condition,
                           answerability="answerable" if answerable else "missing", fact_order=[0, 1],
                           claims=[dict(value=person, **refs[0]),
                                   dict(value=recipient if answerable else None, **refs[1])]))
    return bank, labels


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", type=int, default=80117)
    parser.add_argument("--labels", type=Path, required=True)
    args = parser.parse_args()
    bank, labels = generate(args.seed)
    args.labels.write_text(json.dumps(labels, ensure_ascii=False) + chr(10), encoding="utf-8")
    sys.stdout.buffer.write((json.dumps(bank, ensure_ascii=False) + chr(10)).encode("utf-8"))


if __name__ == "__main__":
    main()
