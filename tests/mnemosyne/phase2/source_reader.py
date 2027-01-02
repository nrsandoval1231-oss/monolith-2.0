"""Post-answer consistency experiment on unchanged verb reader output."""
from source_guard import conflicts as competing
from source_context import conflicts as referenced
from verb_reader import read_fallback


def verify_answer(mode, question, lines):
    checks = {"sourcebase": (), "sourcecontext": (referenced,), "sourceguard": (competing,),
              "sourceboth": (referenced, competing)}[mode]
    plain = [{k: v for k, v in line.items() if k != "turn"} for line in lines]
    result = read_fallback("verblex", question, plain)
    if result.get("answer") and any(check(question, lines, result) for check in checks):
        return dict(answer=None, evidence=[], tokens=result["tokens"], countTrace=result["countTrace"])
    if not result.get("answer"):
        result.pop("bindings", None)
    return result
