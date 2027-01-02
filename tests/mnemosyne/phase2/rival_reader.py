"""Post-answer consistency experiment on unchanged verb reader output."""
from rival_value import conflicts as competing
from rival_anchor import conflicts as referenced
from verb_reader import read_fallback


def verify_answer(mode, question, lines):
    checks = {"rivalanchor": (referenced,), "rivalvalue": (competing,),
              "rivalboth": (referenced, competing)}[mode]
    result = read_fallback("verblex", question, lines)
    if result.get("answer") and any(check(question, lines, result) for check in checks):
        return dict(answer=None, evidence=[], tokens=result["tokens"], countTrace=result["countTrace"])
    if not result.get("answer"):
        result.pop("bindings", None)
    return result
