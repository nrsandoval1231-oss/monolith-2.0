"""Component-only regression checks, isolated from app scoring."""
import json

from assignment_challenges import CASES
from reader import run

MODES = ("slotalign", "interspan", "intercheck", "interboth")


def probes(modes=MODES):
    examples = list(CASES)
    for name, noun in (("simple", ""), ("shared", " project")):
        topic = "Cedar" + noun
        examples.append((name, f"What was the {topic} budget? What was the {topic} capacity?",
                         [f"The {topic} budget was 42.", f"The {topic} capacity was 80."], True))
    if "eventframe" in modes:
        examples.append(("ambiguous", "What did Cedar replace? What was its capacity?",
                         ["Cedar replaced the pump.", "Cedar capacity was 42.", "The pump capacity was 80."],
                         False))
    for name, question, texts, valid in examples:
        lines = [dict(text=text, date="2026-11-20", speaker="user") for text in texts]
        yield dict(name=name, question=question, lines=lines, valid=valid,
                   replies={m: run(m, question, lines) for m in modes})


if __name__ == "__main__":
    import sys
    modes = ("interspan", "eventframe", "answergap", "eventagree") if "--events" in sys.argv else MODES
    if "--adjunct" in sys.argv:
        modes = ("answergap", "eventframe", "adjunctgap", "eventbound")
    print(json.dumps(list(probes(modes)), sort_keys=True))
