"""Deterministic routing and optional scoped verification for recall readers."""
import re

from measure_reader import read_measure
from slot_align import _requests

_SENTENCE = re.compile(r"(?<=[.!?])\s+")
_COUNT_RECORD = re.compile(r"^how\s+many\b.+\bdid\b.+\brecord\b", re.I)
_REFERENCE = re.compile(
    r"^(?:this|that|the (?:earlier|previous|original|above))\s+"
    r"(?P<kind>claim|statement|report|assertion|figure|estimate|forecast|plan|schedule)\b",
    re.I)
_WITHDRAWN = re.compile(r"\b(?:withdrawn|retracted|rescinded|unconfirmed|false|incorrect|"
                        r"invalid|superseded|disputed)\b", re.I)
_CONDITIONAL = re.compile(r"\b(?:conditional|contingent|hypothetical|subject to|"
                          r"depends on|only if|might|could|may|not confirmed)\b", re.I)
_FORECAST = re.compile(r"\b(?:will|forecast|predict(?:ed|ion)?|expected)\b", re.I)
_SCHEDULE_QUESTION = re.compile(r"\b(?:schedul(?:e|ed|ing)|reschedul(?:e|ed|ing)|"
                                r"book(?:ed|ing)?)\b", re.I)
_FORECAST_ONLY = re.compile(r"\b(?:forecast(?:ed)?|predict(?:ed)?|expect(?:ed)?|"
                            r"planned|scheduled|proposed|projected|due to|set to)\b", re.I)
_SCHEDULE_ACTION = re.compile(r"\b(?:scheduled|rescheduled|booked|arranged|"
                              r"confirmed the booking)\b", re.I)


def _control(question, lines):
    # Lazy import permits independent testing of the router.
    from switch_control import read_control
    return read_control(question, lines)


def _empty(trace, tokens=0):
    return {"answer": None, "evidence": [], "tokens": tokens, "countTrace": trace}


def _refused(question, lines, result):
    _, parts = _requests(question)
    bindings = result.get("bindings", [])
    if not bindings:
        return False
    for pos, binding in enumerate(bindings):
        if pos >= len(parts):
            return True
        refs = binding.get("evidence", [])
        if len(refs) != 1 or not 0 <= refs[0] < len(lines):
            return True
        text = binding.get("text", "")
        question_part = parts[pos]
        if _FORECAST_ONLY.search(text):
            asks_schedule = bool(_SCHEDULE_QUESTION.search(question_part))
            asks_prediction = bool(re.search(r"\b(?:forecast|prediction|predicted|expected)\b",
                                             question_part, re.I))
            if not (asks_schedule and _SCHEDULE_ACTION.search(text)) and not asks_prediction:
                return True
        # A later demonstrative reference can qualify the selected assertion.
        # Limit the scope to the immediately following sentence or excerpt.
        index = refs[0]
        source = lines[index].get("text", "")
        if not isinstance(source, str):
            return True
        sentences = _SENTENCE.split(source.strip())
        matches = [j for j, sentence in enumerate(sentences) if sentence == text]
        if len(matches) == 1:
            j = matches[0]
        elif text == source.strip() and sentences:
            # Some readers return a complete excerpt as a single binding.
            j = 0
        else:
            return True
        next_sentence = sentences[j + 1] if j + 1 < len(sentences) else ""
        if not next_sentence and index + 1 < len(lines):
            following = lines[index + 1].get("text", "")
            if isinstance(following, str):
                next_sentence = _SENTENCE.split(following.strip())[0]
        ref = _REFERENCE.match(next_sentence)
        if not ref:
            continue
        kind = ref["kind"].casefold()
        # A changed schedule does not undo the historical act of scheduling.
        if kind in {"plan", "schedule"} and _SCHEDULE_QUESTION.search(question_part):
            if _SCHEDULE_ACTION.search(text):
                continue
        if _WITHDRAWN.search(next_sentence) or _CONDITIONAL.search(next_sentence):
            return True
    return False


def read_switch(question, lines, *, verify=False):
    _, parts = _requests(question)
    trace = {"count": max(1, min(3, len(parts))), "tokens": 0, "invalid": False}
    # A mixed request still uses the count reader, which delegates other
    # requested slots to its frozen calendar reader.
    if any(_COUNT_RECORD.match(part) for part in parts):
        result = read_measure(question, lines)
    else:
        result = _control(question, lines)
    result = dict(result)
    result.setdefault("countTrace", trace)
    if result.get("answer") and not result.get("bindings"):
        refs = result.get("evidence", [])
        if len(refs) == 1 and 0 <= refs[0] < len(lines):
            result["bindings"] = [{"text": result["answer"], "evidence": list(refs)}]
        elif verify:
            return _empty(result["countTrace"], result.get("tokens", 0))
    if verify and result.get("answer") and _refused(question, lines, result):
        return _empty(result["countTrace"], result.get("tokens", 0))
    return result
