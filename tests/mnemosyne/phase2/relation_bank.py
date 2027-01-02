"""Synthetic relation-binding development bank. Labels stay outside route input."""
import argparse
import json
import random
import sys
from pathlib import Path

# Entity, first property, second property, first fact, second fact, first paraphrase,
# and an independently true reverse-direction distractor.
ROWS = (
    ("the Alder relay", "its upstream station", "its activation code",
     "The Beacon station feeds the Alder relay.", "The Alder relay uses code R47.",
     "The Alder relay receives its signal from the Beacon station.",
     "The Alder relay feeds the Finch station."),
    ("the Bracken depot", "its supplying depot", "its loading bay",
     "The Garnet depot supplies the Bracken depot.", "The Bracken depot loads at bay twelve.",
     "The Bracken depot receives supplies from the Garnet depot.",
     "The Bracken depot supplies the Pebble depot."),
    ("the Cedar lab", "its auditing lab", "its permit number",
     "The Heron lab audits the Cedar lab.", "The Cedar lab holds permit P83.",
     "The auditor of the Cedar lab is the Heron lab.",
     "The Cedar lab audits the Linden lab."),
    ("the Dune station", "its maintenance contractor", "its service interval",
     "The Oriole company maintains the Dune station.", "The Dune station has a service interval of six weeks.",
     "Maintenance for the Dune station is handled by the Oriole company.",
     "The Dune station maintains the Reed station."),
    ("the Ember team", "its supervising team", "its budget code",
     "The Flint team supervises the Ember team.", "The Ember team uses budget code B26.",
     "The Ember team is supervised by the Flint team.",
     "The Ember team supervises the Slate team."),
    ("the Fennel pier", "its inspection authority", "its berth count",
     "The Harbor office inspects the Fennel pier.", "The Fennel pier has seven berths.",
     "Inspection of the Fennel pier falls to the Harbor office.",
     "The Fennel pier inspects the Willow pier."),
    ("the Grove sensor", "its calibration device", "its voltage",
     "The Iris device calibrates the Grove sensor.", "The Grove sensor runs at twelve volts.",
     "The Grove sensor is calibrated by the Iris device.",
     "The Grove sensor calibrates the Maple sensor."),
    ("the Hazel registry", "its receiving office", "its retention period",
     "The Kestrel office receives filings from the Hazel registry.", "The Hazel registry retains filings for eight years.",
     "The Hazel registry sends its filings to the Kestrel office.",
     "The Hazel registry receives filings from the Aspen registry."),
)

CONDITIONS = ("shared_two", "separate_two", "shared_duplicate",
              "separate_duplicate", "missing_second", "single")


def generate(seed):
    cells = [(i, condition) for i in range(len(ROWS)) for condition in CONDITIONS]
    random.Random(seed).shuffle(cells)
    bank, labels = [], []
    for index, (scenario, condition) in enumerate(cells):
        entity, first, second, fact_a, fact_b, repeat_a, reverse = ROWS[scenario]
        if scenario % 4 == 0:
            question = f"Give {first} and {second} for {entity}."
            single = f"Give {first} for {entity}."
        elif scenario % 4 == 1:
            question = f"For {entity}, what are {first} and {second}?"
            single = f"For {entity}, what is {first}?"
        elif scenario % 4 == 2:
            question = f"Regarding {entity}, identify {first}; separately, give {second}."
            single = f"Regarding {entity}, identify {first}."
        else:
            question = f"I need {first} as well as {second} for {entity}."
            single = f"I need {first} for {entity}."
        contents = {
            "shared_two": [fact_a + " " + fact_b],
            "separate_two": [fact_a, fact_b],
            "shared_duplicate": [fact_a + " " + repeat_a],
            "separate_duplicate": [fact_a, repeat_a],
            "missing_second": [fact_a],
            "single": [fact_a],
        }[condition]
        history, refs = [], []
        for session, content in enumerate(contents):
            # Reverse relation and an unrelated clause are never answer sources.
            turns = [
                dict(role="user", content=f"{reverse} The courier office closes on Fridays."),
                dict(role="assistant", content="I have noted that detail."),
                dict(role="user" if (scenario + session) % 2 == 0 else "assistant", content=content),
                dict(role="assistant", content="The record is saved."),
            ]
            refs.append(dict(session=session, turn=2))
            history.append(dict(capturedAt=f"2026-11-{10 + session:02d}T09:00:00Z", turns=turns))
        answerable = condition in ("shared_two", "separate_two", "single")
        ident = f"relation-{seed}-{index:04d}"
        bank.append(dict(id=ident, category="multi_claim_planning",
                         question=single if condition == "single" else question,
                         history=history, expected="; ".join(contents) if answerable else None,
                         required=refs))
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
    parser.add_argument("--seed", type=int, default=60219)
    parser.add_argument("--labels", type=Path, required=True)
    args = parser.parse_args()
    bank, labels = generate(args.seed)
    args.labels.write_text(json.dumps(labels, ensure_ascii=False) + "\n", encoding="utf-8")
    sys.stdout.buffer.write((json.dumps(bank, ensure_ascii=False) + "\n").encode("utf-8"))


if __name__ == "__main__":
    main()
