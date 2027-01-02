"""Project explicit affirmed reports while retaining their literal attribution.

Calendar overlap checks are independent of report projection. A year and a
date within that year are not disjoint evidence scopes.
"""
import re

from answer_gap import _MODAL
from calendar_projection import _project_sentence
from event_boundary import _variants
from event_slots import _matches, _tokens
from focus_reader import _clean
from slot_align import _requests
from switch_reader import _refused
from venue_reader import _unrelated, read_venue

_NAME = r"[A-Z][a-z]+(?:\s+[A-Z][a-z]+)*"
_DOCUMENT = r"The (?:(?:[A-Z][a-z]+|official|event|desk|public|meeting|project|audit|office) ){0,3}(?:account|report|record|minutes|register|ledger)"
_REPORT = re.compile(
    r"^(?P<name>" + _NAME + "|" + _DOCUMENT + r")\s+(?P<verb>confirmed|confirms|verified|verifies)"
    r"(?::\s*|\s+that\s+)(?P<body>.+[.!])$")
_REPORT_CUE = re.compile(
    r"^(?:" + _NAME + r")\s+(?:(?:did|does|do|has|have|had|might|may|could|would|not|never)\s+)*"
    r"(?:confirm(?:ed|s)?|verif(?:ied|ies|y)|den(?:ied|ies)|claim(?:ed|s)?|"
    r"report(?:ed|s)?|alleg(?:ed|es)|retract(?:ed|s)?|withdraw|withdrew)\b(?::|\s+that\b)", re.I)
_REPORT_REQUEST = re.compile(r"\b(?:confirm(?:ed|s)?|verif(?:ied|ies|y)|den(?:ied|ies)|"
                             r"claim(?:ed|s)?|report(?:ed|s)?|retract(?:ed|s)?)\b", re.I)
_DATE = re.compile(r"\b\d{4}(?:-\d{2}-\d{2})?\b")
_SENTENCES = re.compile(r"(?<=[.!?])\s+")


def _report_body(text):
    match = _REPORT.fullmatch(text.strip())
    if not match:
        return None
    body = match["body"]
    if len(_SENTENCES.split(body)) != 1:
        return None
    if re.search(r'[,;:"\u201c\u201d?]', body):
        # Commas inside complete named calendar dates are allowed.
        try:
            plain = _project_sentence(body, False, True)
        except ValueError:
            return None
        if re.search(r'[,;:"\u201c\u201d?]', plain):
            return None
    try:
        safe = _project_sentence(body, False, True)
    except ValueError:
        return None
    if _MODAL.search(safe) or re.search(r"\b(?:if|unless|and|or|either|whether|but|although|allegedly|supposedly)\b", safe, re.I):
        return None
    return body


def _year_overlap(left, right):
    for a in _DATE.findall(left):
        for b in _DATE.findall(right):
            if len(a) != len(b) and a[:4] == b[:4]:
                return True
    return False


def _canonical(text):
    return " ".join(_project_sentence(s, False, True) for s in _SENTENCES.split(text.strip()))


def _annual(text):
    return _DATE.sub(lambda m: m.group()[:4], _canonical(text))


def _trace(question):
    _, parts = _requests(question)
    return {"count": max(1, min(3, len(parts))), "tokens": 0, "invalid": False}


def _empty(question):
    return {"answer": None, "evidence": [], "tokens": 0, "countTrace": _trace(question)}


def read_record(question, lines, *, reports=True, calendar=True):
    query = _clean(question)
    _, parts = _requests(query)
    try:
        variants = [_variants(_project_sentence(p, False, True)) for p in parts]
        projected, originals = [], {}
        for i, line in enumerate(lines):
            text = line.get("text", "")
            if not isinstance(text, str):
                projected.append(dict(line))
                continue
            stripped = text.strip()
            body = _report_body(stripped) if reports and not _REPORT_REQUEST.search(query) else None
            if body is not None:
                projected.append(dict(line, text=body))
                originals[i] = stripped
            else:
                # Ambiguous reports cannot be used as direct assertions.
                if reports and not _REPORT_REQUEST.search(query) and _REPORT_CUE.match(stripped):
                    words = _tokens(stripped)
                    verbs = {v[2] for group in variants for v in group}
                    if any(_matches(verb, word) for verb in verbs for word in words):
                        return _empty(question)
                projected.append(dict(line))
        if calendar and variants and all(variants):
            annual_query = _annual(query)
            annual_variants = [_variants(p) for p in _requests(annual_query)[1]]
            for line in projected:
                text = line.get("text", "")
                if not isinstance(text, str):
                    continue
                for sentence in _SENTENCES.split(text.strip()):
                    if not _year_overlap(_canonical(query), _canonical(sentence)):
                        continue
                    # Compare year-level event frames before the venue reader
                    # can discard the negative as an apparently different day.
                    if (_unrelated(sentence, query, variants)
                            and not _unrelated(_annual(sentence), annual_query, annual_variants)):
                        return _empty(question)
    except (ValueError, TypeError):
        return _empty(question)
    result = read_venue(question, projected)
    if not result.get("answer"):
        return result
    bindings = []
    for binding in result.get("bindings", []):
        refs = binding.get("evidence", [])
        if len(refs) != 1:
            return _empty(question)
        i = refs[0]
        if (i not in originals and not _REPORT_REQUEST.search(query)
                and _REPORT_CUE.match(lines[i].get("text", "").strip())):
            return _empty(question)
        if i in originals:
            if binding.get("text") != projected[i]["text"]:
                return _empty(question)
            bindings.append(dict(binding, text=originals[i]))
        else:
            bindings.append(binding)
    if not bindings:
        return _empty(question)
    result = dict(result, bindings=bindings, answer="; ".join(b["text"] for b in bindings))
    if _refused(query, lines, result):
        return _empty(question)
    return result
