"""Exposed single-request checks, including actual semantic planning invocations."""
import json
from pathlib import Path

from plan_reader import partition
from request_plan import request_plan
from segment import segment


def main():
    questions = json.loads(Path(__file__).with_name("single-questions.json").read_bytes())
    if len(set(questions)) != len(questions) or len(questions) != 16:
        raise ValueError("Control cohort changed")
    for question in questions:
        parts, usage, invalid = request_plan(question)
        direct = segment(question)
        print(json.dumps(dict(question=question, partition=partition(question),
                              planner=parts, cascade=direct if len(direct) == 2 else parts,
                              tokens=usage, invalid=invalid)), flush=True)


if __name__ == "__main__":
    main()
