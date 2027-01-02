"""Reproduce out-of-bank development counterexamples after freezing the studies."""
import json

from reader import run


def compare():
    for intro in ("", "Please give a straightforward answer using only events before 2020. "):
        for mode in ("venuescope", "prefixrule", "prefixnb", "prefixsafe"):
            reply = run(mode, intro + "Who hired Birch in 2021?", [{"text": "Cedar hired Birch in 2021."}])
            yield {"condition": "restricted" if intro else "plain", "reader": mode,
                   "answer": reply["answer"], "correct": bool(reply["answer"]) == (not intro)}
    for mode in ("venuescope", "recordsource", "recorddate", "recordboth"):
        reply = run(mode, "Who hired Birch in 2021?", [{"text": "Nobody confirmed that Cedar hired Birch in 2021."}])
        yield {"condition": "negative reporter", "reader": mode,
               "answer": reply["answer"], "correct": reply["answer"] is None}
    for suffix, valid in [("Cedar did not hire Birch in 2021.", False),
                          ("Cedar did not hire Birch in 2020.", True),
                          ("That account was retracted.", False),
                          ("That statement was retracted.", False),
                          ("The hiring claim was denied.", False)]:
        lines = [{"text": "Cedar hired Birch on 2021-05-13."}, {"text": suffix}]
        for mode in ("venuescope", "recordsource", "recorddate", "recordboth"):
            reply = run(mode, "Who hired Birch on 2021-05-13?", lines)
            yield {"condition": suffix, "reader": mode,
                   "answer": reply["answer"], "correct": bool(reply["answer"]) == valid}


if __name__ == "__main__":
    print(json.dumps(list(compare()), indent=2))
