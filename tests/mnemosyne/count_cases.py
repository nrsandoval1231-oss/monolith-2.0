"""Synthetic shared-scope count and property crossover."""
import argparse
import json
import random
import sys
from pathlib import Path

# Entity, alternate, event year, introductory scope, two fact frames.
# Each fact has a noun phrase, source template, value and distractor.
ROWS = (
    ("Tamarind loom fair", "Chestnut loom fair", 2021, "For {e} in {y}",
     ("the stall count", "{e} had {v} stalls in {y}.", "forty", "sixty"),
     ("the opening bell keeper", "{v} kept the opening bell for {e} in {y}.", "Rena", "Jori")),
    ("Coral glaze exhibit", "Amber glaze exhibit", 2020, "In {y}, for {e}",
     ("the exhibit curator", "{v} curated {e} in {y}.", "Davi", "Sela"),
     ("the display count", "{e} contained {v} displays in {y}.", "twelve", "eight")),
    ("Sedge basket auction", "Rush basket auction", 2023, "For the {y} edition of {e}",
     ("the auctioneer", "{v} auctioned the baskets at {e} in {y}.", "Ines", "Boris"),
     ("the lot count", "{e} offered {v} lots in {y}.", "twenty", "sixteen")),
    ("Topaz map exchange", "Opal map exchange", 2019, "For {e}, held in {y}",
     ("the exchange host", "{v} hosted {e} in {y}.", "Lio", "Tara"),
     ("the map count", "{e} exchanged {v} maps in {y}.", "fifty", "seventy")),
    ("Bracken ink trial", "Fern ink trial", 2022, "For {e} during {y}",
     ("the pigment tested", "{e} tested {v} in {y}.", "ochre", "umber"),
     ("the trial observer", "{v} observed {e} in {y}.", "Asha", "Milo")),
    ("Garnet drum festival", "Ruby drum festival", 2018, "For {e} as held in {y}",
     ("the performance count", "{e} featured {v} performances in {y}.", "nine", "seven"),
     ("the festival host", "{v} hosted {e} in {y}.", "Elva", "Neri")),
)
STYLES = ("coordinated", "separate")
CONDITIONS = ("present", "year", "entity", "both")


def generate(seed):
    cells = [(i, s, c) for i in range(6) for s in STYLES for c in CONDITIONS]
    random.Random(seed).shuffle(cells)
    bank, labels = [], []
    for index, (scenario, style, condition) in enumerate(cells):
        entity, neighbor, year, intro, *facts = ROWS[scenario]
        order = (0, 1) if scenario % 2 == 0 else (1, 0)
        target = 0
        history, refs, sources = [], [None, None], [None, None]
        for session, k in enumerate((1, 0) if scenario in (0, 3, 4) else (0, 1)):
            _, frame, value, distractor = facts[k]
            role = ("user", "assistant")[scenario % 2] if k == target else ("assistant", "user")[scenario % 2]
            turns = [
                dict(role="user", content=f"Keep the notes for {entity}."),
                dict(role="assistant", content="The notes are open."),
                dict(role=role, content=frame.format(e=neighbor, y=year - 2, v=distractor)),
            ]
            e = neighbor if k == target and condition in ("entity", "both") else entity
            y = year - 1 if k == target and condition in ("year", "both") else year
            source = frame.format(e=e, y=y, v=value)
            turns.append(dict(role=role, content=source))
            refs[k] = dict(session=session, turn=len(turns) - 1)
            sources[k] = source
            turns.append(dict(role="assistant", content="The note is saved."))
            history.append(dict(capturedAt=f"2026-12-{12 + session:02d}T09:00:00Z", turns=turns))
        a, b = order
        scope = intro.format(e=entity, y=year)
        if style == "coordinated":
            question = f"{scope}, provide {facts[a][0]} and {facts[b][0]}."
        else:
            question = f"{scope}, identify {facts[a][0]}; separately, give {facts[b][0]}."
        ident = f"count-{seed}-{index:04d}"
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
    parser.add_argument("--seed", type=int, default=59121)
    parser.add_argument("--labels", type=Path, required=True)
    args = parser.parse_args()
    bank, labels = generate(args.seed)
    args.labels.write_text(json.dumps(labels, ensure_ascii=False) + "\n", encoding="utf-8")
    sys.stdout.buffer.write((json.dumps(bank, ensure_ascii=False) + "\n").encode("utf-8"))


if __name__ == "__main__":
    main()
