"""Compare calendar variants on synthetic role probes without label access in readers."""
import json

from calendar_probes import cases
from reader import run


if __name__ == "__main__":
    modes = ("adjunctgap", "calposition", "calformat", "calboth")
    print(json.dumps([dict(case, replies={mode: run(mode, case["question"], case["lines"])
                                         for mode in modes}) for case in cases()], sort_keys=True))
