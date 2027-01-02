"""Synthetic fact binding crossover. Labels never enter the route input."""
import argparse
import json
import random
import sys
from pathlib import Path

# Question scope, first/second requested properties and independently stated facts.
# Each paraphrase repeats only the first fact.
ROWS = (
    ("the Larch ferry", "the departure pier", "the ticket price",
     "The Larch ferry departs from Pier Six.", "A Larch ferry ticket costs nine credits.",
     "Pier Six is the departure pier for the Larch ferry."),
    ("the Saffron kiln", "the firing temperature", "the clay supplier",
     "The Saffron kiln fires at 870 degrees.", "Morrow Clay supplies clay to the Saffron kiln.",
     "The firing temperature of the Saffron kiln is 870 degrees."),
    ("the Wren survey", "the lead mapper", "the sample count",
     "Inez led the mapping for the Wren survey.", "The Wren survey collected 36 samples.",
     "The lead mapper for the Wren survey was Inez."),
    ("the Cobalt archive", "the closing hour", "the storage location",
     "The Cobalt archive closes at 17:00.", "The Cobalt archive stores records in the west vault.",
     "The Cobalt archive's closing hour is 17:00."),
    ("the Juniper regatta", "the winning boat", "the course length",
     "The boat Kite won the Juniper regatta.", "The Juniper regatta course is four kilometers long.",
     "Kite was the winning boat at the Juniper regatta."),
    ("the Moss workshop", "the instructor", "the seat limit",
     "Tavi teaches the Moss workshop.", "The Moss workshop has a seat limit of eighteen.",
     "The instructor for the Moss workshop is Tavi."),
    ("the Quartz beacon", "the battery type", "the inspection month",
     "The Quartz beacon uses lithium batteries.", "The Quartz beacon is inspected in April.",
     "Lithium batteries power the Quartz beacon."),
    ("the Maple exhibit", "the opening date", "the sponsor",
     "The Maple exhibit opens on June 12.", "Vale Arts sponsors the Maple exhibit.",
     "June 12 is the opening date of the Maple exhibit."),
)

CONDITIONS = ("shared_two", "separate_two", "shared_duplicate",
              "separate_duplicate", "missing_second", "single")


def generate(seed):
    cells = [(i, condition) for i in range(len(ROWS)) for condition in CONDITIONS]
    random.Random(seed).shuffle(cells)
    bank, labels = [], []
    for index, (scenario, condition) in enumerate(cells):
        entity, first, second, fact_a, fact_b, repeat_a = ROWS[scenario]
        # The first fact is the property named first in the question.
        if scenario % 3 == 0:
            question = f"For {entity}, provide {first} and {second}."
            single = f"For {entity}, provide {first}."
        elif scenario % 3 == 1:
            question = f"Regarding {entity}, identify {first}; separately, give {second}."
            single = f"Regarding {entity}, identify {first}."
        else:
            question = f"What are {first} and {second} for {entity}?"
            single = f"What is {first} for {entity}?"
        if condition == "shared_two":
            contents = [fact_a + " " + fact_b]
        elif condition == "separate_two":
            contents = [fact_a, fact_b]
        elif condition == "shared_duplicate":
            contents = [fact_a + " " + repeat_a]
        elif condition == "separate_duplicate":
            contents = [fact_a, repeat_a]
        else:
            contents = [fact_a]
        history, refs = [], []
        for session, content in enumerate(contents):
            turns = [
                dict(role="user", content=f"Keep a record for {entity}."),
                dict(role="assistant", content="The record is open."),
                dict(role="user" if (scenario + session) % 2 == 0 else "assistant", content=content),
                dict(role="assistant", content="The record is saved."),
            ]
            refs.append(dict(session=session, turn=2))
            history.append(dict(capturedAt=f"2026-11-{10 + session:02d}T09:00:00Z", turns=turns))
        answerable = condition in ("shared_two", "separate_two", "single")
        expected = ("; ".join(contents) if answerable else None)
        ident = f"fact-{seed}-{index:04d}"
        bank.append(dict(id=ident, category="multi_claim_planning",
                         question=single if condition == "single" else question,
                         history=history, expected=expected, required=refs))
        labels.append(dict(id=ident, scenario=scenario, condition=condition,
                           count=1 if condition == "single" else 2,
                           answerability="answerable" if answerable else "missing",
                           claims=[
                               dict(property=first, sources=refs if condition in
                                    ("shared_duplicate", "separate_duplicate") else [refs[0]]),
                           ] + ([] if condition == "single" else [
                               dict(property=second, sources=(
                                   [refs[0]] if condition == "shared_two" else
                                   [refs[1]] if condition == "separate_two" else [])),
                           ])))
    return bank, labels


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", type=int, default=59631)
    parser.add_argument("--labels", type=Path, required=True)
    args = parser.parse_args()
    bank, labels = generate(args.seed)
    args.labels.write_text(json.dumps(labels, ensure_ascii=False) + "\n", encoding="utf-8")
    sys.stdout.buffer.write((json.dumps(bank, ensure_ascii=False) + "\n").encode("utf-8"))


if __name__ == "__main__":
    main()
