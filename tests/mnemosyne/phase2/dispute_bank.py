"""Disputed and restored dated interaction records for development."""
import argparse
import json
from pathlib import Path
import random
import sys

ROWS = (
    ("Beryl reservoir review", "Alda", "2020-03-11", "summoned", "Bora", "Cira", "summon"),
    ("Topaz ferry hearing", "Dena", "2021-04-13", "tutored", "Eran", "Fia", "tutor"),
    ("Jade loom forum", "Gala", "2019-05-15", "photographed", "Hadi", "Iona", "photograph"),
    ("Onyx canal audit", "Jora", "2022-06-17", "commended", "Kian", "Luma", "commend"),
    ("Flint seed assembly", "Mira", "2020-07-19", "interviewed", "Niko", "Oda", "interview"),
    ("Pearl kiln briefing", "Pia", "2021-08-21", "greeted", "Ravi", "Sena", "greet"),
    ("Amber harbor review", "Tali", "2018-09-23", "advised", "Uma", "Vela", "advise"),
    ("Silver bridge session", "Wren", "2023-10-25", "notified", "Yara", "Zeno", "notify"),
)
CONDITIONS = ("direct", "unrelated", "restored", "withdrawn", "delayed", "negative")


def generate(seed):
    cells = [(i, c) for i in range(len(ROWS)) for c in CONDITIONS]
    random.Random(seed).shuffle(cells)
    bank, labels = [], []
    for index, (i, condition) in enumerate(cells):
        event, scheduler, day, verb, actor, recipient, base = ROWS[i]
        question = (f"Who scheduled the {event} on {day}? "
                    f"Whom did {actor} {base} at the {event} on {day}?")
        a = f"{scheduler} scheduled the {event} on {day}."
        assertion = f"{actor} {verb} {recipient} at the {event} on {day}."
        if condition == "unrelated":
            b = assertion + " The equipment booking was canceled. That booking account was withdrawn."
        elif condition == "restored":
            b = assertion + " That account was withdrawn, then explicitly reinstated as accurate."
        elif condition == "withdrawn":
            b = assertion + " That account was withdrawn and is no longer valid."
        elif condition == "delayed":
            b = assertion + f" The room was quiet. The account of {actor} and {recipient} was then withdrawn."
        elif condition == "negative":
            b = f"Nobody confirmed the claim that {actor} {verb} {recipient} at the {event} on {day}."
        else:
            b = assertion
        order = (0, 1) if i % 2 == 0 else (1, 0)
        speaker = ("user", "assistant")[(i // 2) % 2]
        other = "assistant" if speaker == "user" else "user"
        roles = (other, speaker)
        history, refs = [], {}
        for session, k in enumerate(order):
            history.append(dict(capturedAt=f"2026-12-{12 + session:02d}T09:00:00Z", turns=[
                dict(role="user", content="Keep the session record."),
                dict(role="assistant", content="The record is open."),
                dict(role=roles[k], content=(a, b)[k]),
                dict(role="assistant", content="The record is saved.")]))
            refs[k] = dict(session=session, turn=2)
        answerable = condition in ("direct", "unrelated", "restored")
        ident = f"dispute-{seed}-{index:04d}"
        bank.append(dict(id=ident, category="multi_claim_planning", question=question, history=history,
                         expected=a + " " + b if answerable else None, required=[refs[0], refs[1]]))
        labels.append(dict(id=ident, scenario=i, condition=condition,
                           answerability="answerable" if answerable else "missing", fact_order=[0, 1],
                           claims=[dict(value=scheduler, **refs[0]),
                                   dict(value=recipient if answerable else None, **refs[1])]))
    return bank, labels


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", type=int, default=82117)
    parser.add_argument("--labels", type=Path, required=True)
    args = parser.parse_args()
    bank, labels = generate(args.seed)
    args.labels.write_text(json.dumps(labels, ensure_ascii=False) + chr(10), encoding="utf-8")
    sys.stdout.buffer.write((json.dumps(bank, ensure_ascii=False) + chr(10)).encode("utf-8"))


if __name__ == "__main__":
    main()
