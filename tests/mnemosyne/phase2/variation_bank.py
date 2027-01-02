"""Fresh synthetic transfer bank for event and report date separation."""
import argparse
import json
import random
import sys
from pathlib import Path

# Subject, alternate, year, two attributes, and a scoped question template.
# Each template requests both attributes for exactly one event and year.
ROWS = (
    ("Juniper transit audit", "Cypress transit audit", 2020,
     ("the audit chair", "{v} chaired the {e} in {y}.", "Edda"),
     ("the depot count", "The {e} covered {v} depots in {y}.", "fourteen"),
     "In {y}, who chaired the {e}? How many depots did it cover?"),
    ("Basalt bridge inspection", "Granite bridge inspection", 2023,
     ("the inspection engineer", "{v} served as engineer for the {e} in {y}.", "Orin"),
     ("the span count", "The {e} examined {v} spans in {y}.", "seven"),
     "For the {e} in {y}, identify {a}. Separately identify {b}."),
    ("Marigold seed census", "Primrose seed census", 2018,
     ("the census coordinator", "{v} coordinated the {e} in {y}.", "Leena"),
     ("the sample count", "The {e} gathered {v} samples in {y}.", "forty"),
     "What were {a} and {b} for the {y} {e}?"),
    ("Linden ferry review", "Birch ferry review", 2021,
     ("the review captain", "{v} served as captain for the {e} in {y}.", "Pavel"),
     ("the crossing count", "The {e} recorded {v} crossings in {y}.", "twenty"),
     "Give the {e}'s results for {y}: {a} and {b}."),
    ("Indigo ceramic exchange", "Cerulean ceramic exchange", 2024,
     ("the exchange organizer", "{v} organized the {e} in {y}.", "Mara"),
     ("the vessel count", "The {e} exchanged {v} vessels in {y}.", "thirty"),
     "Identify {a} and {b} for the {e} held in {y}."),
    ("Silt river survey", "Sand river survey", 2019,
     ("the survey pilot", "{v} piloted the {e} in {y}.", "Keon"),
     ("the station count", "The {e} visited {v} stations in {y}.", "eleven"),
     "For the {y} {e}, provide the following items. First, {a}. Second, {b}."),
    ("Velvet stage festival", "Velour stage festival", 2017,
     ("the festival director", "{v} directed the {e} in {y}.", "Nadia"),
     ("the troupe count", "The {e} hosted {v} troupes in {y}.", "sixteen"),
     "Provide {a} and {b}. The event is the {e} in {y}."),
    ("Nickel pump certification", "Zinc pump certification", 2022,
     ("the certifying inspector", "{v} served as inspector for the {e} in {y}.", "Tarek"),
     ("the unit count", "The {e} covered {v} units in {y}.", "twenty-four"),
     "For the {e}, give {a}, followed by {b}, for the assessment in {y}."),
)

CONDITIONS = ("direct", "reversed", "report_distraction", "wrong_year",
              "wrong_year_matching_report", "wrong_subject")


def generate(seed):
    cells = [(i, condition) for i in range(len(ROWS)) for condition in CONDITIONS]
    random.Random(seed).shuffle(cells)
    bank, labels = [], []
    for index, (scenario, condition) in enumerate(cells):
        entity, neighbor, year, first, second, template = ROWS[scenario]
        facts = (first, second)
        order = (0, 1) if scenario % 2 == 0 else (1, 0)
        target = scenario % 2
        source_order = tuple(reversed(order)) if condition == "reversed" else order
        history, refs, sources = [], [None, None], [None, None]
        for session, k in enumerate(source_order):
            _, frame, value = facts[k]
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
        question = template.format(e=entity, y=year, a=facts[a][0], b=facts[b][0])
        answerable = condition in ("direct", "reversed", "report_distraction")
        ident = f"variation-{seed}-{index:04d}"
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
    parser.add_argument("--seed", type=int, default=61717)
    parser.add_argument("--labels", type=Path, required=True)
    args = parser.parse_args()
    bank, labels = generate(args.seed)
    args.labels.write_text(json.dumps(labels, ensure_ascii=False) + "\n", encoding="utf-8")
    sys.stdout.buffer.write((json.dumps(bank, ensure_ascii=False) + "\n").encode("utf-8"))


if __name__ == "__main__":
    main()
