"""Run single-question reader checks after route study completion on synthetic lines."""
import json
from pathlib import Path

from index_reader import read_index
from joint_plan import joint_plan


def main():
    controls = json.loads(Path(__file__).with_name("index-singles.json").read_bytes())
    if len(controls) != 16 or len({c["question"] for c in controls}) != 16:
        raise ValueError("Unexpected control cohort")
    for case in controls:
        question, lines = case["question"], case["lines"]
        target = case["expectedIndex"]
        if type(target) is not int or not 0 <= target < len(lines):
            raise ValueError("Invalid reference")
        for mode in ("joint", "indexed", "indexedgate"):
            result = (joint_plan(question, lines) if mode == "joint"
                      else read_index(mode, question, lines))
            print(json.dumps(dict(case=case, mode=mode, response=result)), flush=True)


if __name__ == "__main__":
    main()
