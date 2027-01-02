"""Compare affirmative property extraction only after an unanswered proposal."""
from attribute_align import read_pair as align
from attribute_slots import read_pair as slots
from source_reader import verify_answer, referenced, competing
from verb_reader import _DISPUTE, _TEMPORAL


def answer(mode, question, lines):
    # Distinguish an empty proposal from a proposal the conflict checks vetoed.
    control = verify_answer("sourcebase", question, lines)
    if control.get("answer"):
        if referenced(question, lines, control) or competing(question, lines, control):
            return dict(answer=None, evidence=[], tokens=control["tokens"], countTrace=control["countTrace"])
        return control
    if _TEMPORAL.search(question) or any(_DISPUTE.search(line["text"]) for line in lines):
        return control
    if mode == "attrslots":
        candidate = slots(question, lines)
    elif mode == "attralign":
        candidate = align(question, lines)
    elif mode == "attragree":
        candidate = slots(question, lines)
        if candidate.get("bindings") != align(question, lines).get("bindings"):
            return control
    else:
        raise ValueError("Unknown attribute mode")
    bindings = candidate.get("bindings") or []
    if len(bindings) != 2 or not candidate.get("answer"):
        return control
    if referenced(question, lines, candidate) or competing(question, lines, candidate):
        return control
    return candidate
