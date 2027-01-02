"""Score-free offline execution of identity challenges."""
import json
from challenge_state import cases
from reader import run


def evaluate():
    for case in cases():
        for mode in ("parsedpath", "idstate", "idveto", "idrelation"):
            reply = run(mode, case["question"], [dict(line) for line in case["lines"]])
            yield dict(case=case, mode=mode, reply=reply)


if __name__ == "__main__":
    print(json.dumps(list(evaluate()), sort_keys=True))
