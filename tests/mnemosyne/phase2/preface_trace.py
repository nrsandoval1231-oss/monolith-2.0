"""Replay both wordings on each identical order of synthetic source sessions."""
from itertools import permutations
import json

from preface_bank import generate
from request_context import normalize_requests
from slot_align import _requests, _subjects, read_align


def trace():
    cases, labels = generate(75629)
    for case, label in zip(cases, labels, strict=True):
        question = case["question"]
        context, parts = _requests(question)
        groups = [[dict(text=t["content"], speaker=t["role"], date=session["capturedAt"][:10])
                   for t in session["turns"]] for session in case["history"]]
        for order in permutations(range(len(groups))):
            lines = [line for i in order for line in groups[i]]
            reply = read_align(question, lines)
            yield dict(id=case["id"], pair=label["pair_id"], style=label["style"],
                       order=order, normalized=normalize_requests(question),
                       subjects=[sorted(_subjects(context, part)) for part in parts],
                       reply=reply)


if __name__ == "__main__":
    print(json.dumps(list(trace()), sort_keys=True))
