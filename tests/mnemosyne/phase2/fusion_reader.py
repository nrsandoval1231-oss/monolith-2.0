"""Deterministic measure-first fusion with optional independent verification."""
from measure_reader import read_measure
from switch_control import read_control
from event_boundary import read_boundary
from switch_reader import _refused
from slot_align import _requests


def _trace(question):
    _, parts = _requests(question)
    return {"count": max(1, min(3, len(parts))), "tokens": 0, "invalid": False}


def _empty(trace, tokens=0):
    return {"answer": None, "evidence": [], "tokens": tokens, "countTrace": trace}


def _bindings(result, lines):
    bindings = result.get("bindings")
    if bindings:
        return bindings
    refs = result.get("evidence", [])
    if result.get("answer") and len(refs) == 1 and 0 <= refs[0] < len(lines):
        return [{"text": result["answer"], "evidence": list(refs)}]
    return []


def _independent_check(question, lines, bindings):
    # Directed event alignment checks predicate, actor, object, date and
    # numeric quantity independently of the lexical selector. Its restricted
    # grammar deliberately abstains when it cannot validate the selection.
    check = read_boundary(question, lines)
    confirmed = check.get("bindings", [])
    if not check.get("answer") or len(confirmed) != len(bindings):
        return False
    return all(a.get("evidence") == b.get("evidence") and
               a.get("text", "").strip() == b.get("text", "").strip()
               for a, b in zip(bindings, confirmed))


def read_fusion(question, lines, *, guard=False):
    trace = _trace(question)
    result = read_measure(question, lines)
    fallback = not result.get("answer")
    if fallback:
        result = read_control(question, lines)
    result = dict(result)
    result.setdefault("countTrace", trace)
    result.setdefault("tokens", 0)
    if not result.get("answer"):
        return result
    bindings = _bindings(result, lines)
    if bindings:
        result["bindings"] = bindings
    if guard:
        if not bindings or (fallback and not _independent_check(question, lines, bindings)):
            return _empty(result["countTrace"], result["tokens"])
        if _refused(question, lines, result):
            return _empty(result["countTrace"], result["tokens"])
    return result
