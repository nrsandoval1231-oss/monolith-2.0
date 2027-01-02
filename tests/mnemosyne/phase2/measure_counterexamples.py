"""Reproduce development failures independently of the study generators."""
import json

from reader import run


def counterexamples():
    cases = [
        ("event", "Who hired Birch on May 12, 2021?", "Cedar hired Birch on May 12, 2021.", True),
        ("performed scheduling", "Who scheduled the audit on 2024-03-02?",
         "Mira scheduled the audit on 2024-03-02.", True),
        ("forecast", "How many chairs did the team record on 2023-04-18?",
         "The team projected six chairs on 2023-04-18.", False),
    ]
    for name, question, source, known in cases:
        for distractor in (False, True):
            lines = [{"text": source}]
            if distractor:
                lines.append({"text": "Maple worked from 2020-01-01 to 2020-02-01."})
            for mode in ("calboth", "measnarrow", "measbroad", "measguard"):
                result = run(mode, question, lines)
                ok = (result["answer"] == source and result["evidence"] == [0] if known
                      else result["answer"] is None and not result["evidence"])
                yield dict(case=name, distractor=distractor, mode=mode, correct=ok, answer=result["answer"])


if __name__ == "__main__":
    print(json.dumps(list(counterexamples()), indent=2))
