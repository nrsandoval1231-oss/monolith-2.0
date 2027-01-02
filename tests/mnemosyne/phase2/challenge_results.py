"""Score-free offline execution of identity challenges."""
import json
from challenge_state import cases
from reader import run


def evaluate(modes=("parsedpath", "idstate", "idveto", "idrelation")):
    for case in cases():
        for mode in modes:
            reply = run(mode, case["question"], [dict(line) for line in case["lines"]])
            yield dict(case=case, mode=mode, reply=reply)


if __name__ == "__main__":
    import sys
    output = evaluate(sys.argv[1:]) if len(sys.argv) > 1 else evaluate()
    print(json.dumps(list(output), sort_keys=True))
