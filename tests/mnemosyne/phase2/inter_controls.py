"""Component-only regression checks, isolated from app scoring."""
import json

from assignment_challenges import CASES
from reader import run

MODES = ("slotalign", "interspan", "intercheck", "interboth")


def probes():
    examples = list(CASES)
    for name, noun in (("simple", ""), ("shared", " project")):
        topic = "Cedar" + noun
        examples.append((name, f"What was the {topic} budget? What was the {topic} capacity?",
                         [f"The {topic} budget was 42.", f"The {topic} capacity was 80."], True))
    for name, question, texts, valid in examples:
        lines = [dict(text=text, date="2026-11-20", speaker="user") for text in texts]
        yield dict(name=name, question=question, lines=lines, valid=valid,
                   replies={m: run(m, question, lines) for m in MODES})


if __name__ == "__main__":
    print(json.dumps(list(probes()), sort_keys=True))
