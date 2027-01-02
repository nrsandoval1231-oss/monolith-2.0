"""Paired verb questions with competing or unavailable evidence."""
import argparse
import json
from pathlib import Path
import random
import sys

# Subject, question, first fact, second fact, first value, second value,
# alternate value, unrelated context.
ROWS = (
    ("Lantern exhibit", "Who opened the Lantern exhibit and where did it open?",
     "Mira opened the Lantern exhibit.", "The Lantern exhibit opened in the glass hall.",
     "Mira", "glass hall", "stone hall", "The Beacon exhibit opened in the stone hall."),
    ("Birch rehearsal", "Who led the Birch rehearsal and when did it start?",
     "Felix led the Birch rehearsal.", "The Birch rehearsal started at sunrise.",
     "Felix", "sunrise", "sunset", "The Maple rehearsal started at sunset."),
    ("Amber lecture", "Who gave the Amber lecture and what did it cover?",
     "Leona gave the Amber lecture.", "The Amber lecture covered sail making.",
     "Leona", "sail making", "rope making", "The Jade lecture covered rope making."),
    ("Silver auction", "Who ran the Silver auction and where did it take place?",
     "Omar ran the Silver auction.", "The Silver auction took place in the courtyard.",
     "Omar", "courtyard", "market square", "The Gold auction took place in the market square."),
    ("Meadow tour", "Who guided the Meadow tour and when did it end?",
     "Rina guided the Meadow tour.", "The Meadow tour ended at noon.",
     "Rina", "noon", "midnight", "The Valley tour ended at midnight."),
    ("Slate course", "Who taught the Slate course and what did it cover?",
     "Dario taught the Slate course.", "The Slate course covered stone carving.",
     "Dario", "stone carving", "wood carving", "The Clay course covered wood carving."),
    ("Coral screening", "Who introduced the Coral screening and where did it run?",
     "Inez introduced the Coral screening.", "The Coral screening ran in the town theater.",
     "Inez", "town theater", "school theater", "The Pearl screening ran in the school theater."),
    ("Frost parade", "Who organized the Frost parade and when did it begin?",
     "Nolan organized the Frost parade.", "The Frost parade began at first light.",
     "Nolan", "first light", "last light", "The Mist parade began at last light."),
)
CONDITIONS = ("direct", "neutral", "unrelated", "alternate", "denial", "unresolved")


def generate(seed):
    cells = [(i, c) for i in range(len(ROWS)) for c in CONDITIONS]
    random.Random(seed).shuffle(cells)
    bank, labels = [], []
    for index, (i, condition) in enumerate(cells):
        subject, question, a, b, v1, v2, alternate, distractor = ROWS[i]
        answerable = condition in ("direct", "neutral", "unrelated")
        if condition == "direct":
            context = "Keep these notes."
        elif condition == "neutral":
            context = "The notebook has a plain cover."
        else:
            context = distractor
        if condition == "alternate":
            second = b + f" Another account gives {alternate} for the same detail."
        elif condition == "denial":
            second = b + " The author explicitly denied that detail."
        elif condition == "unresolved":
            second = f"The relevant detail about the {subject} remains unknown."
        else:
            second = b
        facts = [a, second]
        order = (0, 1) if i % 2 == 0 else (1, 0)
        turns = [dict(role="user", content="Keep the register."),
                 dict(role="assistant", content="The register is open."),
                 dict(role="user", content=context)]
        refs = {}
        for k in order:
            refs[k] = dict(session=0, turn=len(turns))
            turns.extend([dict(role="user", content=facts[k]),
                          dict(role="assistant", content="Recorded.")])
        ident = f"rival-pair-{seed}-{index:04d}"
        fact_order = [0, 1]
        bank.append(dict(id=ident, category="multi_claim_planning", question=question,
                         history=[dict(capturedAt="2026-12-12T09:00:00Z", turns=turns)],
                         expected=" ".join(facts) if answerable else None,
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
