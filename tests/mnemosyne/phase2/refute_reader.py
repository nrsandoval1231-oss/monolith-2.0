"""Post-answer consistency experiment on unchanged verb reader output."""
from refute_check import accepts as consistent
from refute_scope import accepts as attached
from verb_reader import read_fallback


def verify_answer(mode, question, lines):
    checks = {"refutescope": (attached,), "refutecheck": (consistent,),
              "refuteboth": (attached, consistent)}[mode]
    result = read_fallback("verblex", question, lines)
    if result.get("answer") and not all(check(question, lines, result) for check in checks):
        return dict(answer=None, evidence=[], tokens=result["tokens"], countTrace=result["countTrace"])
    if not result.get("answer"):
        result.pop("bindings", None)
    return result
