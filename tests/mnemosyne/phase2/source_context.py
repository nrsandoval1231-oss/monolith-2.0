"""Check lexical answers for immediate, attributable source contradictions."""
import evidence_polarity
import evidence_tail


def _same_turn(first, second):
    if not isinstance(first, dict) or not isinstance(second, dict):
        return False
    if type(first.get("turn")) is not int or type(second.get("turn")) is not int:
        return False
    return (bool(first.get("speaker")) and bool(first.get("date"))
            and all(first.get(key) == second.get(key) for key in ("turn", "speaker", "date")))


def conflicts(question, lines, result):
    """Check the cited assertions without changing their original indices."""
    if not isinstance(result, dict) or not result.get("answer"):
        return False
    if evidence_polarity.conflicts(question, lines, result):
        return True

    # The tail checker operates within a delivered line. Give it a view of
    # the immediately following line only when both belong to the same turn.
    expanded = list(lines)
    for index in range(len(lines) - 1):
        first, second = lines[index], lines[index + 1]
        if not _same_turn(first, second):
            continue
        a, b = first.get("text"), second.get("text")
        if not isinstance(a, str) or not isinstance(b, str) or not a.strip() or not b.strip():
            continue
        bindings = result.get("bindings") or [{"text": result["answer"], "evidence": result.get("evidence", [])}]
        last = evidence_tail._SENT.split(a.strip())[-1]
        if not any(isinstance(binding, dict) and index in binding.get("evidence", [])
                   and isinstance(binding.get("text"), str)
                   and evidence_tail._words(binding["text"]) == evidence_tail._words(last)
                   for binding in bindings):
            continue
        expanded[index] = dict(first, text=a.rstrip() + "\n" + b.strip())
    return evidence_tail.conflicts(question, expanded, result)
