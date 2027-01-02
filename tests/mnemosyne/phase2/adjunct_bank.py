"""Matched placement of date adjuncts in two-question development histories."""
import argparse
import json
from pathlib import Path
import random
import sys

# Event, first predicate and person, date, second predicate, requested value.
ROWS = (
    ("Birch lantern audit", "opened", "Ada", "2021-05-12", "counted", "lanterns", "twenty"),
    ("Quartz ferry survey", "chaired", "Belen", "2022-06-14", "registered", "passengers", "forty"),
    ("Maple seed inspection", "led", "Ciro", "2020-07-16", "catalogued", "seeds", "thirty"),
    ("Amber canal review", "opened", "Dena", "2023-08-18", "measured", "gates", "seven"),
    ("Indigo glass forum", "moderated", "Edda", "2021-09-20", "briefed", "Faron", "Gita"),
    ("Silver reef hearing", "organized", "Hadi", "2022-10-22", "advised", "Iris", "Juno"),
    ("Ochre bridge assembly", "convened", "Kira", "2019-11-24", "interviewed", "Leda", "Miro"),
    ("Ivory loom session", "scheduled", "Niko", "2024-12-26", "consulted", "Orla", "Pavel"),
)
BASE = {"briefed": "brief", "advised": "advise", "interviewed": "interview", "consulted": "consult"}
CONDITIONS = ("direct", "missing", "other_relation")
STYLES = ("leading", "trailing")


def place(clause, day, style):
    initial = "the" + clause[3:] if clause.startswith("The ") else clause
    return f"On {day}, {initial}." if style == "leading" else f"{clause} on {day}."


def generate(seed):
    cells = [(i, c, s) for i in range(len(ROWS)) for c in CONDITIONS for s in STYLES]
    random.Random(seed).shuffle(cells)
    bank, labels = [], []
    for index, (i, condition, style) in enumerate(cells):
        event, first_verb, person, day, verb, arg, value = ROWS[i]
        quantity = i < 4
        q1 = f"Who {first_verb} the {event} on {day}?"
        q2 = (f"How many {arg} did the {event} record on {day}?" if quantity else
              f"Whom did {arg} {BASE[verb]} at the {event} on {day}?")
        first = f"{person} {first_verb} the {event}"
        if quantity:
            second = f"The {event} {verb} {value} {arg}"
            missing = f"The {event} published its venue"
            distractor = f"The {event} estimated ninety {arg}"
        else:
            second = f"{arg} {verb} {value} at the {event}"
            missing = f"{value} {verb} {arg} at the {event}"
            distractor = f"{arg} photographed {value} at the {event}"
        if condition == "missing":
            second = missing
        texts = [place(first, day, style), place(second, day, style)]
        order = (0, 1) if i % 2 == 0 else (1, 0)
        history, refs = [], {}
        for session, k in enumerate(order):
            history.append(dict(capturedAt=f"2026-12-{12 + session:02d}T09:00:00Z", turns=[
                dict(role="user", content="Keep the session record."),
                dict(role="assistant", content="The record is open."),
                dict(role=("user", "assistant")[(i + k) % 2], content=texts[k]),
                dict(role="assistant", content="The record is saved.")]))
            refs[k] = dict(session=session, turn=2)
        if condition == "other_relation":
            history.append(dict(capturedAt="2026-12-14T09:00:00Z", turns=[
                dict(role="user", content="Keep the additional record."),
                dict(role="assistant", content="The record is open."),
                dict(role="user", content=place(distractor, day, style)),
                dict(role="assistant", content="The record is saved.")]))
        ident = f"adjunct-{seed}-{index:04d}"
        answerable = condition != "missing"
        bank.append(dict(id=ident, category="multi_claim_planning", question=q1 + " " + q2,
                         history=history, expected=" ".join(texts) if answerable else None,
                         required=[refs[0], refs[1]]))
        labels.append(dict(id=ident, scenario=i, condition=condition, style=style,
                           pair_id=f"{i}-{condition}", answerability="answerable" if answerable else "missing",
                           fact_order=[0, 1], claims=[dict(value=person, **refs[0]),
                               dict(value=value if answerable else None, **refs[1])]))
    return bank, labels


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", type=int, default=77113)
    parser.add_argument("--labels", type=Path, required=True)
    args = parser.parse_args()
    bank, labels = generate(args.seed)
    args.labels.write_text(json.dumps(labels, ensure_ascii=False) + chr(10), encoding="utf-8")
    sys.stdout.buffer.write((json.dumps(bank, ensure_ascii=False) + chr(10)).encode("utf-8"))


if __name__ == "__main__":
    main()
