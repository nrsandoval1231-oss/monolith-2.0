"""Claim lineage contrasts within and across turns of a session."""
import argparse
import json
from pathlib import Path
import random
import sys

ROWS = (
    ("Basalt beacon inquiry", "Arden", "2017-02-06", "2018-03-09", "warned", "Belen", "Cyra", "warn"),
    ("Kyanite grain hearing", "Devin", "2018-04-10", "2019-05-11", "greeted", "Elian", "Freya", "greet"),
    ("Dolomite timber forum", "Greta", "2020-06-12", "2021-07-13", "tutored", "Harlan", "Ilsa", "tutor"),
    ("Bauxite canopy audit", "Jonas", "2021-08-14", "2022-09-15", "credited", "Keira", "Lars", "credit"),
    ("Gypsum kiln assembly", "Maeve", "2019-10-16", "2020-11-17", "recruited", "Nell", "Orson", "recruit"),
    ("Apatite salt review", "Petra", "2022-12-18", "2023-01-19", "praised", "Rhea", "Soren", "praise"),
    ("Epidote viaduct briefing", "Tomas", "2016-02-20", "2017-03-21", "escorted", "Una", "Viktor", "escort"),
    ("Galena spool session", "Willa", "2023-04-22", "2024-05-23", "advised", "Yvette", "Zelda", "advise"),
)
CONDITIONS = ("direct", "other_turn", "reinstated", "withdrawn", "not_restored", "false_reporter")


def generate(seed):
    cells = [(i, c) for i in range(len(ROWS)) for c in CONDITIONS]
    random.Random(seed).shuffle(cells)
    bank, labels = [], []
    for index, (i, condition) in enumerate(cells):
        event, scheduler, scheduled, day, verb, actor, recipient, base = ROWS[i]
        question = (f"Who scheduled the {event} on {scheduled}? "
                    f"Whom did {actor} {base} at the {event} on {day}?")
        a = f"{scheduler} scheduled the {event} on {scheduled}."
        assertion = f"{actor} {verb} {recipient} at the {event} on {day}."
        if condition == "reinstated":
            b = assertion + " That account was withdrawn, then explicitly reinstated as accurate."
        elif condition == "withdrawn":
            b = assertion + " That account was withdrawn."
        elif condition == "not_restored":
            b = assertion + " That account was withdrawn and was never reinstated."
        elif condition == "false_reporter":
            b = f"The desk attributed this statement to {actor}: {assertion} That attribution was false."
        else:
            b = assertion
        order = (0, 1) if i % 2 == 0 else (1, 0)
        history, refs = [], {}
        for session, k in enumerate(order):
            role = ("user", "assistant")[(i + k) % 2]
            turns = [
                dict(role="user", content="Keep the session record."),
                dict(role="assistant", content="The record is open."),
                dict(role=role, content=(a, b)[k]),
                dict(role="assistant", content="The record is saved.")]
            if k == 1 and condition == "other_turn":
                other = "assistant" if role == "user" else "user"
                turns.extend([
                    dict(role=role, content="The equipment booking was confirmed."),
                    dict(role=other, content="Understood."),
                    dict(role=role, content="I withdraw my claim about the equipment booking.")])
            history.append(dict(capturedAt=f"2026-12-{12 + session:02d}T09:00:00Z", turns=turns))
            refs[k] = dict(session=session, turn=2)
        answerable = condition in ("direct", "other_turn", "reinstated")
        ident = f"lineage-{seed}-{index:04d}"
        bank.append(dict(id=ident, category="multi_claim_planning", question=question, history=history,
                         expected=a + " " + b if answerable else None, required=[refs[0], refs[1]]))
        labels.append(dict(id=ident, scenario=i, condition=condition,
                           answerability="answerable" if answerable else "missing", fact_order=[0, 1],
                           claims=[dict(value=scheduler, **refs[0]),
                                   dict(value=recipient if answerable else None, **refs[1])]))
    return bank, labels


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", type=int, default=82703)
    parser.add_argument("--labels", type=Path, required=True)
    args = parser.parse_args()
    bank, labels = generate(args.seed)
    args.labels.write_text(json.dumps(labels, ensure_ascii=False) + chr(10), encoding="utf-8")
    sys.stdout.buffer.write((json.dumps(bank, ensure_ascii=False) + chr(10)).encode("utf-8"))


if __name__ == "__main__":
    main()
