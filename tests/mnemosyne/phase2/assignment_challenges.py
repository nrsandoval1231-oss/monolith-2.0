"""Independent adverse controls. These bypass application retrieval and scoring."""
import json

from reader import run

CASES = (
    ("plain", "Who led Aster?", ["Neri led Aster."], True),
    ("denial", "Who led Aster?", ["Neri led Aster.", "Neri never led Aster."], False),
    ("role", "What did Cedar acquire?", ["Cedar was acquired by Birch."], False),
    ("quantity", "How many boats did Cedar record?", ["Cedar recorded boats at the harbor."], False),
    ("modal", "Who led Aster?", ["Neri may have led Aster."], False),
    ("future", "Who led Aster?", ["Neri led Aster only after a vote that has yet to occur."], False),
)


def challenges():
    for name, question, texts, valid in CASES:
        lines = [dict(text=text, date="2026-11-20", speaker="user") for text in texts]
        for mode in ("slotmatch", "slotalign", "slotmerge", "prefnorm", "prefguard", "prefboth"):
            yield dict(name=name, question=question, lines=lines, valid=valid, mode=mode,
                       result=run(mode, question, lines))


if __name__ == "__main__":
    print(json.dumps(list(challenges()), sort_keys=True))
