"""Synthetic event-date and source-date crossover for two requested attributes."""
import argparse
import json
import random
import sys
from pathlib import Path

# Subject, alternate subject, event year, and two explicit claim templates.
ROWS = (
    ("Alder lantern trial", "Willow lantern trial", 2021,
     ("the trial leader", "{v} led the {e} in {y}.", "Neri", "Toma"),
     ("the lantern count", "The {e} tested {v} lanterns in {y}.", "forty", "sixty")),
    ("Flint pottery sale", "Chalk pottery sale", 2020,
     ("the sale clerk", "{v} served as clerk for the {e} in {y}.", "Sela", "Davi"),
     ("the lot count", "The {e} offered {v} lots in {y}.", "eighteen", "twenty")),
    ("Hazel kite parade", "Maple kite parade", 2023,
     ("the parade marshal", "{v} marshaled the {e} in {y}.", "Inez", "Lio"),
     ("the route length", "The {e} covered {v} kilometers in {y}.", "six", "eight")),
    ("Slate reed concert", "Shale reed concert", 2019,
     ("the concert conductor", "{v} conducted the {e} in {y}.", "Arlo", "Vera"),
     ("the program count", "The {e} featured {v} programs in {y}.", "nine", "seven")),
    ("Birch dye workshop", "Ash dye workshop", 2022,
     ("the workshop tutor", "{v} tutored the {e} in {y}.", "Asha", "Milo"),
     ("the dye tested", "The {e} tested {v} dye in {y}.", "ochre", "umber")),
    ("Pearl sail regatta", "Pearlwood sail regatta", 2018,
     ("the regatta starter", "{v} started the races at the {e} in {y}.", "Rena", "Jori"),
     ("the boat count", "The {e} entered {v} boats in {y}.", "thirty", "twenty")),
    ("Cedar bell exhibition", "Spruce bell exhibition", 2024,
     ("the exhibition curator", "{v} curated the {e} in {y}.", "Elva", "Boris"),
     ("the bell count", "The {e} displayed {v} bells in {y}.", "twelve", "sixteen")),
    ("Copper seed exchange", "Silver seed exchange", 2017,
     ("the exchange host", "{v} hosted the {e} in {y}.", "Tavi", "Nola"),
     ("the seed count", "The {e} exchanged {v} seed packets in {y}.", "fifty", "seventy")),
)

CONDITIONS = ("direct", "reversed", "report_distraction", "wrong_year",
              "wrong_year_matching_report", "wrong_subject")


def generate(seed):
    cells = [(i, condition) for i in range(len(ROWS)) for condition in CONDITIONS]
    random.Random(seed).shuffle(cells)
    bank, labels = [], []
    for index, (scenario, condition) in enumerate(cells):
        entity, neighbor, year, *facts = ROWS[scenario]
        order = (0, 1) if scenario % 2 == 0 else (1, 0)
        target = scenario % 2
        source_order = tuple(reversed(order)) if condition == "reversed" else order
        history, refs, sources = [], [None, None], [None, None]
        for session, k in enumerate(source_order):
            _, frame, value, _ = facts[k]
            e, event_year = entity, year
            if k == target:
                if condition in ("wrong_year", "wrong_year_matching_report"):
                    event_year = year - 1
                elif condition == "wrong_subject":
                    e = neighbor
            source = frame.format(e=e, y=event_year, v=value)
            report_year = year + 1
            if condition == "report_distraction":
                report_year = year + 2
            elif condition == "wrong_year_matching_report" and k == target:
                report_year = year
            turns = [
                dict(role="user", content="Keep the event record."),
                dict(role="assistant", content="The record is open."),
                dict(role=("user", "assistant")[(scenario + k) % 2],
                     content=f"Report filed in {report_year}. {source}"),
                dict(role="assistant", content="The record is saved."),
            ]
            refs[k] = dict(session=session, turn=2)
            sources[k] = source
            history.append(dict(capturedAt=f"{report_year}-12-{10 + session:02d}T09:00:00Z",
                                turns=turns))
        a, b = order
        question = f"For the {entity} in {year}, give {facts[a][0]} and {facts[b][0]}."
        answerable = condition in ("direct", "reversed", "report_distraction")
        ident = f"date-{seed}-{index:04d}"
        bank.append(dict(id=ident, category="multi_claim_planning", question=question,
                         history=history,
                         expected=" ".join(sources[k] for k in order) if answerable else None,
                         required=[refs[k] for k in order]))
        labels.append(dict(id=ident, scenario=scenario, condition=condition,
                           answerability="answerable" if answerable else "missing",
                           claims=[dict(**refs[k], value=None if not answerable and k == target
                                        else facts[k][2]) for k in order]))
    return bank, labels


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", type=int, default=61001)
    parser.add_argument("--labels", type=Path, required=True)
    args = parser.parse_args()
    bank, labels = generate(args.seed)
    args.labels.write_text(json.dumps(labels, ensure_ascii=False) + "\n", encoding="utf-8")
    sys.stdout.buffer.write((json.dumps(bank, ensure_ascii=False) + "\n").encode("utf-8"))


if __name__ == "__main__":
    main()
