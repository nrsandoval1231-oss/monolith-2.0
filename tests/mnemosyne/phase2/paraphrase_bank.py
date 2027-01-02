"""Synthetic two-request open predicates with paraphrased evidence."""
import argparse
import json
from pathlib import Path
import random
import sys

# Event, neighbor, year, two (question, literal fact, paraphrase, value), spare.
ROWS = (
    ("Ochre signal review", "Umber signal review", 2021,
     ("Who chaired it?", "{v} chaired the {e} in {y}.", "The chair of the {e} in {y} was {v}.", "Nadia"),
     ("How many stations did it cover?", "The {e} covered {v} stations in {y}.",
      "In {y}, {v} stations fell within the {e}.", "forty"), "The venue was the east hall."),
    ("Quartz ferry survey", "Slate ferry survey", 2022,
     ("Who piloted it?", "{v} piloted the {e} in {y}.", "The pilot for the {e} in {y} was {v}.", "Tarek"),
     ("How many crossings did it record?", "The {e} recorded {v} crossings in {y}.",
      "In {y}, the {e} logged {v} crossings.", "seventeen"), "The schedule was published."),
    ("Pine pottery auction", "Ash pottery auction", 2019,
     ("Who auctioned the lots?", "{v} auctioned the lots at the {e} in {y}.",
      "The auctioneer for the {e} in {y} was {v}.", "Iona"),
     ("How many lots were offered?", "The {e} offered {v} lots in {y}.",
      "In {y}, {v} lots were offered at the {e}.", "thirty"), "The venue was the west hall."),
    ("Flint map exchange", "Chalk map exchange", 2023,
     ("Who organized it?", "{v} organized the {e} in {y}.", "The organizer of the {e} in {y} was {v}.", "Elin"),
     ("How many maps did it exchange?", "The {e} exchanged {v} maps in {y}.",
      "In {y}, {v} maps changed hands at the {e}.", "twelve"), "The program was printed."),
    ("Willow reed census", "Aspen reed census", 2020,
     ("Who coordinated it?", "{v} coordinated the {e} in {y}.",
      "The coordinator of the {e} in {y} was {v}.", "Soren"),
     ("How many samples did it gather?", "The {e} gathered {v} samples in {y}.",
      "In {y}, {v} samples were gathered during the {e}.", "six"), "The notices were mailed."),
    ("Copper stage inspection", "Bronze stage inspection", 2024,
     ("Who directed it?", "{v} directed the {e} in {y}.", "The director of the {e} in {y} was {v}.", "Vera"),
     ("How many troupes did it host?", "The {e} hosted {v} troupes in {y}.",
      "In {y}, {v} troupes took part in the {e}.", "nine"), "The venue was the upper hall."),
    ("Maple pump assessment", "Birch pump assessment", 2018,
     ("Who inspected it?", "{v} inspected the {e} in {y}.", "The inspector for the {e} in {y} was {v}.", "Keon"),
     ("How many units did it cover?", "The {e} covered {v} units in {y}.",
      "In {y}, the {e} encompassed {v} units.", "twenty"), "The timetable was approved."),
    ("Linen drum festival", "Cotton drum festival", 2017,
     ("Who hosted it?", "{v} hosted the {e} in {y}.", "The host of the {e} in {y} was {v}.", "Rena"),
     ("How many performances did it feature?", "The {e} featured {v} performances in {y}.",
      "In {y}, the {e} included {v} performances.", "sixteen"), "The tickets were printed."),
)
CONDITIONS = ("direct", "reversed", "paraphrase", "absent_first", "absent_second", "wrong_subject")


def generate(seed):
    cells = [(i, c) for i in range(len(ROWS)) for c in CONDITIONS]
    random.Random(seed).shuffle(cells)
    bank, labels = [], []
    for index, (scenario, condition) in enumerate(cells):
        entity, neighbor, year, first, second, spare = ROWS[scenario]
        facts = (first, second)
        order = (0, 1) if scenario % 2 == 0 else (1, 0)
        source_order = order[::-1] if condition == "reversed" else order
        missing = (0 if condition == "absent_first" else
                   1 if condition == "absent_second" else
                   scenario % 2 if condition == "wrong_subject" else None)
        history, refs, sources = [], {}, {}
        for session, k in enumerate(source_order):
            _, literal, alternate, value = facts[k]
            if k == missing and condition.startswith("absent"):
                text = f"For the {entity} in {year}, {spare}"
            else:
                subject = neighbor if k == missing and condition == "wrong_subject" else entity
                frame = alternate if condition == "paraphrase" or scenario % 3 == 1 else literal
                text = frame.format(e=subject, y=year, v=value)
            turns = [dict(role="user", content="Keep the event record."),
                     dict(role="assistant", content="The record is open."),
                     dict(role=("user", "assistant")[(scenario + k) % 2], content=text),
                     dict(role="assistant", content="The record is saved.")]
            history.append(dict(capturedAt=f"2026-12-{12 + session:02d}T09:00:00Z", turns=turns))
            refs[k] = dict(session=session, turn=2)
            sources[k] = text
        a, b = order
        lead = (f"For the {entity} in {year},", f"Regarding the {year} {entity},",
                f"Consider the {entity} held in {year}.", f"During the {year} {entity},")[scenario % 4]
        question = f"{lead} {facts[a][0]} {facts[b][0]}"
        ident = f"paraphrase-{seed}-{index:04d}"
        answerable = missing is None
        bank.append(dict(id=ident, category="multi_claim_planning", question=question, history=history,
                         expected=" ".join(sources[k] for k in order) if answerable else None,
                         required=[refs[k] for k in order]))
        labels.append(dict(id=ident, scenario=scenario, condition=condition,
                           answerability="answerable" if answerable else "missing",
                           fact_order=list(order), claims=[
                               dict(value=None if k == missing else facts[k][3], **refs[k]) for k in order]))
    return bank, labels


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", type=int, default=75431)
    parser.add_argument("--labels", type=Path, required=True)
    args = parser.parse_args()
    bank, labels = generate(args.seed)
    args.labels.write_text(json.dumps(labels, ensure_ascii=False) + chr(10), encoding="utf-8")
    sys.stdout.buffer.write((json.dumps(bank, ensure_ascii=False) + chr(10)).encode("utf-8"))


if __name__ == "__main__":
    main()
