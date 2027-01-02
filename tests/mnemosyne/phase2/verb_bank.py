"""Verb question contrasts over independently recorded event and object facts."""
import argparse
import json
from pathlib import Path
import random
import sys

# Subject, first question, second question, shared question, first fact,
# second fact, first value, second value, unrelated facts.
ROWS = (
    ("Indigo folder", "Who prepared the Indigo folder?", "Where is the Indigo folder stored?",
     "For the Indigo folder, who prepared it and where is it stored?",
     "Mabel prepared the Indigo folder.", "The Indigo folder is stored in the east cabinet.",
     "Mabel", "east cabinet", "Otis prepared the Russet folder. The Russet folder is stored in the west cabinet."),
    ("Quartz seminar", "When does the Quartz seminar begin?", "What does the Quartz seminar cover?",
     "For the Quartz seminar, when does it begin and what does it cover?",
     "The Quartz seminar begins at nine in the morning.", "The Quartz seminar covers glass casting.",
     "nine in the morning", "glass casting", "The Topaz seminar begins at noon. The Topaz seminar covers wood turning."),
    ("Copper ledger", "Who checked the Copper ledger?", "Where was the Copper ledger filed?",
     "For the Copper ledger, who checked it and where was it filed?",
     "Nadia checked the Copper ledger.", "The Copper ledger was filed in the south archive.",
     "Nadia", "south archive", "Ivo checked the Nickel ledger. The Nickel ledger was filed in the north archive."),
    ("Cedar workshop", "When does the Cedar workshop open?", "What does the Cedar workshop teach?",
     "For the Cedar workshop, when does it open and what does it teach?",
     "The Cedar workshop opens at dusk.", "The Cedar workshop teaches basket weaving.",
     "dusk", "basket weaving", "The Elm workshop opens at dawn. The Elm workshop teaches reed weaving."),
    ("Violet parcel", "Who sealed the Violet parcel?", "Where was the Violet parcel delivered?",
     "For the Violet parcel, who sealed it and where was it delivered?",
     "Tessa sealed the Violet parcel.", "The Violet parcel was delivered to the hill depot.",
     "Tessa", "hill depot", "Ruben sealed the Scarlet parcel. The Scarlet parcel was delivered to the river depot."),
    ("Harbor lecture", "When does the Harbor lecture start?", "What does the Harbor lecture examine?",
     "For the Harbor lecture, when does it start and what does it examine?",
     "The Harbor lecture starts at eleven in the morning.", "The Harbor lecture examines tidal maps.",
     "eleven in the morning", "tidal maps", "The Orchard lecture starts at three in the afternoon. The Orchard lecture examines soil maps."),
    ("Maple dossier", "Who indexed the Maple dossier?", "Where is the Maple dossier kept?",
     "For the Maple dossier, who indexed it and where is it kept?",
     "Vera indexed the Maple dossier.", "The Maple dossier is kept in the upper vault.",
     "Vera", "upper vault", "Kiran indexed the Birch dossier. The Birch dossier is kept in the lower vault."),
    ("Willow briefing", "When does the Willow briefing finish?", "What does the Willow briefing discuss?",
     "For the Willow briefing, when does it finish and what does it discuss?",
     "The Willow briefing finishes at sunset.", "The Willow briefing discusses ferry routes.",
     "sunset", "ferry routes", "The Aspen briefing finishes at sunrise. The Aspen briefing discusses tram routes."),
)
ALTERNATIVES = ("west cabinet", "wood turning", "north archive", "reed weaving", "river depot", "soil maps", "lower vault", "tram routes")
CONDITIONS = ("direct", "reversed", "shared", "missing", "conflicting", "denied")


def generate(seed):
    cells = [(i, c) for i in range(len(ROWS)) for c in CONDITIONS]
    random.Random(seed).shuffle(cells)
    bank, labels = [], []
    for index, (i, condition) in enumerate(cells):
        subject, q1, q2, shared, a, b, v1, v2, distractor = ROWS[i]
        question = shared if condition == "shared" else (
            q2 + " " + q1 if condition == "reversed" else q1 + " " + q2)
        if condition == "missing":
            b = f"The register leaves the relevant detail about the {subject} unknown."
        elif condition == "conflicting":
            b += f" A second record gives {ALTERNATIVES[i]} for that same detail."
        elif condition == "denied":
            b += " The author explicitly denied that detail."
        facts = [a, b]
        order = (0, 1) if i % 2 == 0 else (1, 0)
        turns = [dict(role="user", content="Keep the register."),
                 dict(role="assistant", content="The register is open."),
                 dict(role="user", content=distractor)]
        refs = {}
        for k in order:
            refs[k] = dict(session=0, turn=len(turns))
            turns.extend([dict(role="user", content=facts[k]),
                          dict(role="assistant", content="Recorded.")])
        fact_order = [1, 0] if condition == "reversed" else [0, 1]
        answerable = condition in ("direct", "reversed", "shared")
        ident = f"verb-pair-{seed}-{index:04d}"
        bank.append(dict(id=ident, category="multi_claim_planning", question=question,
                         history=[dict(capturedAt="2026-12-12T09:00:00Z", turns=turns)],
                         expected=" ".join(facts[k] for k in fact_order) if answerable else None,
                         required=[refs[k] for k in fact_order]))
        labels.append(dict(id=ident, scenario=i, condition=condition,
                           answerability="answerable" if answerable else "missing",
                           fact_order=fact_order,
                           claims=[dict(value=v1, **refs[0]),
                                   dict(value=v2 if answerable else None, **refs[1])]))
    return bank, labels


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", type=int, default=82703)
    parser.add_argument("--labels", type=Path, required=True)
    args = parser.parse_args()
    bank, labels = generate(args.seed)
    args.labels.write_text(json.dumps(labels, ensure_ascii=False) + chr(10), encoding="utf-8")
    sys.stdout.buffer.write((json.dumps(bank, ensure_ascii=False) + chr(10)).encode("utf-8"))


if __name__ == "__main__":
    main()
