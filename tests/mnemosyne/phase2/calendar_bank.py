"""Calendar representation and position factorial for exposed development."""
import argparse
from datetime import date
import json
from pathlib import Path
import random
import sys

# Event, first action, actor, requested date, second action, object, answer.
ROWS = (
    ("Topaz orchard survey", "opened", "Avel", "2022-03-17", "counted", "trees", "forty"),
    ("Cobalt lock inspection", "led", "Bira", "2021-04-13", "measured", "gates", "six"),
    ("Juniper ferry census", "chaired", "Cato", "2020-05-21", "registered", "passengers", "thirty"),
    ("Ochre seed trial", "supervised", "Demi", "2023-06-11", "catalogued", "plots", "eighteen"),
    ("Pearl kiln briefing", "moderated", "Enzo", "2021-07-19", "briefed", "Fia", "Galen"),
    ("Slate harbor forum", "organized", "Hana", "2022-08-24", "advised", "Ivo", "Jessa"),
    ("Ivory bridge hearing", "convened", "Kian", "2019-09-16", "interviewed", "Lena", "Marek"),
    ("Silver loom session", "scheduled", "Nola", "2024-10-28", "consulted", "Olin", "Pera"),
)
BASE = {"briefed": "brief", "advised": "advise", "interviewed": "interview", "consulted": "consult"}
MONTHS = ("January", "February", "March", "April", "May", "June", "July", "August",
          "September", "October", "November", "December")
FORMATS = ("named", "iso")
POSITIONS = ("leading", "trailing")
CONDITIONS = ("direct", "missing", "stale")
OLD = ("sixty", "nine", "fifty", "twelve", "Rolf", "Sara", "Timo", "Ula")


def render_day(day, fmt):
    d = date.fromisoformat(day)
    return day if fmt == "iso" else f"{MONTHS[d.month - 1]} {d.day}, {d.year}"


def place(clause, day, position):
    initial = "the" + clause[3:] if clause.startswith("The ") else clause
    return f"On {day}, {initial}." if position == "leading" else f"{clause} on {day}."


def generate(seed):
    cells = [(i, c, q, s, p) for i in range(len(ROWS)) for c in CONDITIONS
             for q in FORMATS for s in FORMATS for p in POSITIONS]
    random.Random(seed).shuffle(cells)
    bank, labels = [], []
    for index, (i, condition, qfmt, sfmt, position) in enumerate(cells):
        event, first_verb, person, day, verb, arg, value = ROWS[i]
        qday, sday = render_day(day, qfmt), render_day(day, sfmt)
        quantity = i < 4
        q1 = f"Who {first_verb} the {event} on {qday}?"
        q2 = (f"How many {arg} did the {event} record on {qday}?" if quantity else
              f"Whom did {arg} {BASE[verb]} at the {event} on {qday}?")
        first = f"{person} {first_verb} the {event}"
        second = (f"The {event} {verb} {value} {arg}" if quantity else
                  f"{arg} {verb} {value} at the {event}")
        if condition == "missing":
            second = (f"The {event} published its venue" if quantity else
                      f"{value} {verb} {arg} at the {event}")
        texts = [place(first, sday, position), place(second, sday, position)]
        order = (0, 1) if i % 2 == 0 else (1, 0)
        history, refs = [], {}
        for session, k in enumerate(order):
            history.append(dict(capturedAt=f"2026-12-{12 + session:02d}T09:00:00Z", turns=[
                dict(role="user", content="Keep the session record."),
                dict(role="assistant", content="The record is open."),
                dict(role=("user", "assistant")[(i + k) % 2], content=texts[k]),
                dict(role="assistant", content="The record is saved.")]))
            refs[k] = dict(session=session, turn=2)
        if condition == "stale":
            old = (f"The {event} {verb} {OLD[i]} {arg}" if quantity else
                   f"{arg} {verb} {OLD[i]} at the {event}")
            old_day = render_day("2017-01-02", sfmt)
            history.append(dict(capturedAt="2026-12-14T09:00:00Z", turns=[
                dict(role="user", content="Keep the additional record."),
                dict(role="assistant", content="The record is open."),
                dict(role="user", content=place(old, old_day, position)),
                dict(role="assistant", content="The record is saved.")]))
        ident = f"calendar-{seed}-{index:04d}"
        answerable = condition != "missing"
        bank.append(dict(id=ident, category="multi_claim_planning", question=q1 + " " + q2,
                         history=history, expected=" ".join(texts) if answerable else None,
                         required=[refs[0], refs[1]]))
        labels.append(dict(id=ident, scenario=i, condition=condition, family=f"{i}-{condition}",
                           question_format=qfmt, source_format=sfmt, position=position,
                           answerability="answerable" if answerable else "missing", fact_order=[0, 1],
                           claims=[dict(value=person, **refs[0]),
                                   dict(value=value if answerable else None, **refs[1])]))
    return bank, labels


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", type=int, default=78241)
    parser.add_argument("--labels", type=Path, required=True)
    args = parser.parse_args()
    bank, labels = generate(args.seed)
    args.labels.write_text(json.dumps(labels, ensure_ascii=False) + chr(10), encoding="utf-8")
    sys.stdout.buffer.write((json.dumps(bank, ensure_ascii=False) + chr(10)).encode("utf-8"))


if __name__ == "__main__":
    main()
