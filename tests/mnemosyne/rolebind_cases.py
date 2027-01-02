"""Synthetic event-year and entity binding crossover."""
import argparse
import json
import random
import sys
from pathlib import Path

# Entity, alternate, event year, report year, independent facts.
# Fact fields are noun phrase, source template, value, distractor.
ROWS = (
    ("Lantern glass audit", "Beacon glass audit", 2022, 2023,
     ("the lead auditor", "The {r} ledger names {v} as lead auditor for {e} in {y}.", "Mara", "Elio"),
     ("the sample count", "{e} recorded {v} samples in {y}.", "forty", "sixty")),
    ("Clover dye survey", "Poppy dye survey", 2021, 2023,
     ("the field coordinator", "The {r} register lists {v} as field coordinator for {e} in {y}.", "Dara", "Hugo"),
     ("the testing site", "{e} used {v} as its testing site in {y}.", "North shed", "South shed")),
    ("Flint rope trial", "Slate rope trial", 2023, 2025,
     ("the test material", "The {r} digest identifies {v} as the test material for {e} in {y}.", "hemp", "jute"),
     ("the trial leader", "{v} led {e} in {y}.", "Vera", "Iris")),
    ("Orchid seed census", "Violet seed census", 2020, 2022,
     ("the census recorder", "The {r} index names {v} as recorder for {e} in {y}.", "Niko", "Tariq"),
     ("the plot total", "{e} counted {v} plots in {y}.", "thirty", "twenty")),
    ("Quartz kiln survey", "Mica kiln survey", 2019, 2017,
     ("the survey guide", "{v} guided {e} in {y}.", "Lena", "Amir"),
     ("the meeting place", "{e} met at {v} in {y}.", "Ash hall", "Elm hall")),
    ("Juniper sail inspection", "Willow sail inspection", 2024, 2021,
     ("the inspector", "{v} performed {e} in {y}.", "Ola", "Ben"),
     ("the inspection dock", "{e} took place at {v} in {y}.", "Reed dock", "Stone dock")),
)
STYLES = ("upper", "lower")
CONDITIONS = ("present", "year", "entity", "both")


def generate(seed):
    cells = [(i, s, c) for i in range(6) for s in STYLES for c in CONDITIONS]
    random.Random(seed).shuffle(cells)
    bank, labels = [], []
    for index, (scenario, style, condition) in enumerate(cells):
        entity, neighbor, year, report, *facts = ROWS[scenario]
        order = (0, 1) if scenario % 2 == 0 else (1, 0)
        target = 0
        history, refs, sources = [], [None, None], [None, None]
        for session, k in enumerate((1, 0) if scenario in (0, 3, 4) else (0, 1)):
            _, frame, value, distractor = facts[k]
            role = ("user", "assistant")[scenario % 2] if k == target else ("assistant", "user")[scenario % 2]
            turns = [
                dict(role="user", content=f"Keep the record for {entity}."),
                dict(role="assistant", content="The record is open."),
                dict(role=role, content=frame.format(e=neighbor, y=year - 2, r=report, v=distractor)),
            ]
            e = neighbor if k == target and condition in ("entity", "both") else entity
            y = year - 1 if k == target and condition in ("year", "both") else year
            source = frame.format(e=e, y=y, r=report, v=value)
            turns.append(dict(role=role, content=source))
            refs[k] = dict(session=session, turn=len(turns) - 1)
            sources[k] = source
            turns.append(dict(role="assistant", content="The entry is saved."))
            history.append(dict(capturedAt=f"2026-12-{10 + session:02d}T09:00:00Z", turns=turns))
        a, b = order
        question = f"For {entity} in {year}, give {facts[a][0]} and {facts[b][0]}."
        if style == "lower":
            question = "f" + question[1:]
        ident = f"rolebind-{seed}-{index:04d}"
        bank.append(dict(id=ident, category="multi_claim_planning", question=question, history=history,
                         expected=" ".join(sources[k] for k in order) if condition == "present" else None,
                         required=[refs[k] for k in order]))
        labels.append(dict(id=ident, scenario=scenario, style=style, condition=condition,
                           answerability="answerable" if condition == "present" else "missing",
                           fact_order=list(order), claims=[
                               dict(value=None if condition != "present" and k == target else facts[k][2], **refs[k])
                               for k in order]))
    return bank, labels


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", type=int, default=59573)
    parser.add_argument("--labels", type=Path, required=True)
    args = parser.parse_args()
    bank, labels = generate(args.seed)
    args.labels.write_text(json.dumps(labels, ensure_ascii=False) + "\n", encoding="utf-8")
    sys.stdout.buffer.write((json.dumps(bank, ensure_ascii=False) + "\n").encode("utf-8"))


if __name__ == "__main__":
    main()
