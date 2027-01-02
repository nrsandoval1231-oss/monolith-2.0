"""Run single-question reader checks after route study completion on synthetic lines."""
import json
from pathlib import Path

from bound_reader import read_bound
from joint_plan import joint_plan


def main(modes=("joint", "yearcheck", "bound")):
    controls = json.loads(Path(__file__).with_name("index-singles.json").read_bytes())
    if len(controls) != 16 or len({c["question"] for c in controls}) != 16:
        raise ValueError("Unexpected control cohort")
    for case in controls:
        question, lines = case["question"], case["lines"]
        target = case["expectedIndex"]
        if type(target) is not int or not 0 <= target < len(lines):
            raise ValueError("Invalid reference")
        for mode in modes:
            if mode in ("countsyntax", "countmodel"):
                from count_reader import read_count
                result = read_count(mode, question, lines)
            elif mode == "rolebind":
                from rolebind_reader import read_rolebind
                result = read_rolebind(question, lines)
            else:
                result = (joint_plan(question, lines) if mode == "joint"
                          else read_bound(mode, question, lines))
            print(json.dumps(dict(case=case, mode=mode, response=result)), flush=True)


if __name__ == "__main__":
    main()
