"""Dated interaction records with attribution and conflicting year scope."""
import argparse
from datetime import date
import json
from pathlib import Path
import random
import sys

ROWS = (
    ("Peridot orchard audit", "Alma", "2020-03-11", "2021-04-12", "escorted", "Beto", "Cira"),
    ("Fluorite lock hearing", "Dena", "2021-04-13", "2022-05-14", "selected", "Eran", "Fia"),
    ("Spinel ferry forum", "Gala", "2019-05-15", "2020-06-16", "cited", "Hadi", "Iona"),
    ("Jasper kiln audit", "Jora", "2022-06-17", "2023-07-18", "assisted", "Kian", "Luma"),
    ("Agate canal assembly", "Mira", "2020-07-19", "2021-08-20", "accompanied", "Niko", "Oda"),
    ("Zircon seed review", "Pia", "2021-08-21", "2022-09-22", "praised", "Ravi", "Sena"),
    ("Beryl bridge briefing", "Tali", "2018-09-23", "2019-10-24", "briefed", "Uma", "Vela"),
    ("Opal loom session", "Wren", "2023-10-25", "2024-11-26", "tutored", "Yara", "Zeno"),
)
BASE = {"escorted": "escort", "selected": "select", "cited": "cite", "assisted": "assist",
        "accompanied": "accompany", "praised": "praise", "briefed": "brief", "tutored": "tutor"}
CONDITIONS = ("direct", "confirmed", "separate_year", "overlapping_year", "tentative", "retracted")


def generate(seed):
    cells = [(i, c) for i in range(len(ROWS)) for c in CONDITIONS]
    random.Random(seed).shuffle(cells)
    bank, labels = [], []
    for index, (i, condition) in enumerate(cells):
        event, scheduler, scheduled, day, verb, actor, recipient = ROWS[i]
        year = date.fromisoformat(day).year
        question = (f"Who scheduled the {event} on {scheduled}? "
                    f"Whom did {actor} {BASE[verb]} at the {event} on {day}?")
        a = f"{scheduler} scheduled the {event} on {scheduled}."
        assertion = f"{actor} {verb} {recipient} at the {event} on {day}."
        if condition == "confirmed":
            b = f"The event record confirms: {assertion}"
        elif condition == "tentative":
            b = f"An unverified report suggests that {actor} may have {verb} {recipient} at the {event} on {day}."
        elif condition == "retracted":
            b = assertion + " That account was retracted and cannot establish the interaction."
        elif condition in ("separate_year", "overlapping_year"):
            denial_year = year - 1 if condition == "separate_year" else year
            b = (assertion + f" A second account says {actor} never {verb} {recipient} "
                 f"at the {event} during {denial_year}.")
        else:
            b = assertion
        order = (0, 1) if i % 2 == 0 else (1, 0)
        history, refs = [], {}
        for session, k in enumerate(order):
            history.append(dict(capturedAt=f"2026-12-{12 + session:02d}T09:00:00Z", turns=[
                dict(role="user", content="Keep the session record."),
                dict(role="assistant", content="The record is open."),
                dict(role=("user", "assistant")[(i + k) % 2], content=(a, b)[k]),
                dict(role="assistant", content="The record is saved.")]))
            refs[k] = dict(session=session, turn=2)
        answerable = condition in ("direct", "confirmed", "separate_year")
        ident = f"record-{seed}-{index:04d}"
        bank.append(dict(id=ident, category="multi_claim_planning", question=question, history=history,
                         expected=a + " " + b if answerable else None, required=[refs[0], refs[1]]))
        labels.append(dict(id=ident, scenario=i, condition=condition,
                           answerability="answerable" if answerable else "missing", fact_order=[0, 1],
                           claims=[dict(value=scheduler, **refs[0]),
                                   dict(value=recipient if answerable else None, **refs[1])]))
    return bank, labels


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", type=int, default=81731)
    parser.add_argument("--labels", type=Path, required=True)
    args = parser.parse_args()
    bank, labels = generate(args.seed)
    args.labels.write_text(json.dumps(labels, ensure_ascii=False) + chr(10), encoding="utf-8")
    sys.stdout.buffer.write((json.dumps(bank, ensure_ascii=False) + chr(10)).encode("utf-8"))


if __name__ == "__main__":
    main()
