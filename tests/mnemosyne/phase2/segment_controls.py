"""Disjoint single-question diagnostic. No answers or reference values are supplied."""
import json
from pathlib import Path

from segment import segment
from segment_model import model_parts
from slot_split import slots


def main():
    questions = json.loads(Path(__file__).with_name("single-questions.json").read_bytes())
    assert len(questions) == len(set(questions)) == 16
    for question in questions:
        direct = segment(question)
        parts, tokens, invalid = model_parts(question)
        print(json.dumps(dict(question=question, control=slots(question), deterministic=direct,
                              model=parts, tokens=tokens, invalid=invalid)), flush=True)


if __name__ == "__main__":
    main()
