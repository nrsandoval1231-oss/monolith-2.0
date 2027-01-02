"""Matched two-question histories with and without a nonsemantic introduction."""
import argparse
import json
from pathlib import Path
import random
import sys

# Event, other event, year, two independent question/fact/value triples.
ROWS = (
    ("Cobalt rail survey", "Bronze rail survey", 2020,
     ("Who chaired the Cobalt rail survey in 2020?", "{v} chaired the {e} in {y}.", "Nera", "Lina"),
     ("How many stops did the Cobalt rail survey cover in 2020?", "The {e} covered {v} stops in {y}.", "forty", "sixty")),
    ("Larch boat census", "Birch boat census", 2022,
     ("Who coordinated the Larch boat census in 2022?", "{v} coordinated the {e} in {y}.", "Ravi", "Omar"),
     ("How many boats did the Larch boat census record in 2022?", "The {e} recorded {v} boats in {y}.", "thirty", "twenty")),
    ("Sienna glass auction", "Ochre glass auction", 2019,
     ("Who auctioned the lots at the Sienna glass auction in 2019?", "{v} auctioned the lots at the {e} in {y}.", "Esme", "Tessa"),
     ("How many lots did the Sienna glass auction offer in 2019?", "The {e} offered {v} lots in {y}.", "eighteen", "twelve")),
    ("Copper trail inspection", "Tin trail inspection", 2021,
     ("Who led the Copper trail inspection in 2021?", "{v} led the {e} in {y}.", "Felix", "Keon"),
     ("How many bridges did the Copper trail inspection cover in 2021?", "The {e} covered {v} bridges in {y}.", "seven", "nine")),
    ("Moss seed exchange", "Fern seed exchange", 2023,
     ("Who organized the Moss seed exchange in 2023?", "{v} organized the {e} in {y}.", "Mara", "Pia"),
     ("How many packets did the Moss seed exchange distribute in 2023?", "The {e} distributed {v} packets in {y}.", "fifty", "seventy")),
    ("Sable kiln review", "Slate kiln review", 2018,
     ("Who reviewed the Sable kiln review in 2018?", "The reviewer of the {e} in {y} was {v}.", "Iona", "Leena"),
     ("How many kilns did the Sable kiln review examine in 2018?", "The {e} examined {v} kilns in {y}.", "six", "four")),
    ("Pearl harbor audit", "Opal harbor audit", 2024,
     ("Who directed the Pearl harbor audit in 2024?", "{v} directed the {e} in {y}.", "Dara", "Arden"),
     ("How many docks did the Pearl harbor audit inspect in 2024?", "The {e} inspected {v} docks in {y}.", "twenty", "ten")),
    ("Velvet stage survey", "Velour stage survey", 2017,
     ("Who hosted the Velvet stage survey in 2017?", "{v} hosted the {e} in {y}.", "Juno", "Veda"),
     ("How many acts did the Velvet stage survey feature in 2017?", "The {e} featured {v} acts in {y}.", "sixteen", "eight")),
)
CONDITIONS = ("direct", "conflict", "unrelated_correction")
STYLES = ("plain", "intro")
INTRODUCTIONS = (
    "Here are the two questions.",
    "Please address both questions.",
    "I have two questions.",
    "Consider the following questions.",
    "The questions are as follows.",
    "Please answer these questions.",
    "There are two things to ask.",
    "Here is what I want to know.",
)


def generate(seed):
    cells = [(i, condition, style) for i in range(len(ROWS))
             for condition in CONDITIONS for style in STYLES]
    random.Random(seed).shuffle(cells)
    bank, labels = [], []
    for index, (scenario, condition, style) in enumerate(cells):
        entity, neighbor, year, first, second = ROWS[scenario]
        facts = (first, second)
        order = (0, 1) if scenario % 2 == 0 else (1, 0)
        target = scenario % 2 if condition == "conflict" else None
        history, refs, sources = [], {}, {}
        for session, k in enumerate(order[::-1] if scenario % 3 == 0 else order):
            _, frame, value, _ = facts[k]
            text = frame.format(e=entity, y=year, v=value)
            turns = [dict(role="user", content="Keep the event record."),
                     dict(role="assistant", content="The record is open."),
                     dict(role=("user", "assistant")[(scenario + k) % 2], content=text),
                     dict(role="assistant", content="The record is saved.")]
            refs[k] = dict(session=session, turn=2)
            sources[k] = text
            history.append(dict(capturedAt="2026-12-12T09:00:00Z", turns=turns))
        if condition != "direct":
            k = target if target is not None else scenario % 2
            _, frame, _, alternative = facts[k]
            other = entity if condition == "conflict" else neighbor
            text = frame.format(e=other, y=year, v=alternative)
            if condition == "unrelated_correction":
                text = "Correction to the " + neighbor + " record: " + text
            # Equal capture time and equal source authority leave the conflict unresolved.
            history.append(dict(capturedAt="2026-12-12T09:00:00Z", turns=[
                dict(role="user", content="Keep the event record."),
                dict(role="assistant", content="The record is open."),
                dict(role=("user", "assistant")[(scenario + k) % 2], content=text),
                dict(role="assistant", content="The record is saved."),
            ]))
        a, b = order
        question = " ".join(facts[k][0] for k in order)
        if style == "intro":
            question = INTRODUCTIONS[scenario] + " " + question
        ident = f"preface-{seed}-{index:04d}"
        pair_id = f"{scenario}-{condition}"
        answerable = condition != "conflict"
        bank.append(dict(id=ident, category="multi_claim_planning", question=question,
                         history=history, expected=" ".join(sources[k] for k in order) if answerable else None,
                         required=[refs[k] for k in order]))
        labels.append(dict(id=ident, scenario=scenario, condition=condition, style=style,
                           pair_id=pair_id, answerability="answerable" if answerable else "missing",
                           fact_order=list(order), claims=[
                               dict(value=None if k == target else facts[k][2], **refs[k]) for k in order]))
    return bank, labels


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", type=int, default=75629)
    parser.add_argument("--labels", type=Path, required=True)
    args = parser.parse_args()
    bank, labels = generate(args.seed)
    args.labels.write_text(json.dumps(labels, ensure_ascii=False) + chr(10), encoding="utf-8")
    sys.stdout.buffer.write((json.dumps(bank, ensure_ascii=False) + chr(10)).encode("utf-8"))


if __name__ == "__main__":
    main()
