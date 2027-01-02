"""Check delivered continuations for competing assertions about proposed answers."""
import re

from slot_align import _requests
from verb_lex import _anchor, _mentions, _score, _terms

_SENT = re.compile(r"(?<=[.!?])\s+")
_REPORT = re.compile(
    r"\b(?:mentions?|mentioned|names?|named|refers?\s+to|referred\s+to|lists?|listed|"
    r"indicates?|indicated|marks?|marked|says?|said|gives?|gave|states?|stated|"
    r"records?|recorded|reports?|reported|identifies|identified|shows?|showed)\b", re.I)
_REFERENCE = re.compile(
    r"\b(?:same\s+(?:detail|value|figure|claim|answer|person|name|place|time)|"
    r"(?:that|this|the\s+relevant|the\s+same)\s+(?:detail|value|figure|claim|answer|"
    r"person|name|place|time|identification)|it|its)\b", re.I)
_ALTERNATIVE = re.compile(
    r"\b(?:either|or|alternatively|alternative|conflicting|uncertain|unclear|unknown|"
    r"possibly|perhaps|might|may|could|unconfirmed|unresolved|disputed|instead|"
    r"not\s+settled|cannot\s+confirm)\b", re.I)
_OTHER = re.compile(r"^(?:the\s+)?([A-Z][a-z]+(?:\s+[A-Z][a-z]+)*)\s+"
                    r"(?:is|was|were|are|has|had|[a-z]+ed|[a-z]+s)\b")
_FILL = set("same detail value figure claim answer person name place time identification "
            "record report register ledger source entry account another second also "
            "according instead alternatively both either listed list marks marked names "
            "named mentions mentioned refers referred indicates indicated says said "
            "gives gave states stated identifies identified shows showed records recorded "
            "reports reported relevant".split())


def _same_turn(a, b):
    return (type(a.get("turn")) is int and type(b.get("turn")) is int
            and a["turn"] == b["turn"]
            and isinstance(a.get("date"), str) and bool(a["date"])
            and a["date"] == b.get("date")
            and a.get("speaker") in ("user", "assistant")
            and a["speaker"] == b.get("speaker"))


def conflicts(question, lines, result):
    """Return true for a competing continuation of an affirmative lexical proposal."""
    if not isinstance(result, dict) or not result.get("answer"):
        return False
    bindings = result.get("bindings")
    if not isinstance(bindings, list) or not bindings:
        return False
    context, parts = _requests(question)
    parts = [piece for part in parts for piece in
             re.split(r"\s+and\s+(?=(?:who|what|where|when|which|how)\b)", part, flags=re.I)]
    if len(parts) != len(bindings):
        return False
    shared = _anchor(context, "") if context else ""
    for part, binding in zip(parts, bindings):
        name = _anchor(part, shared)
        shared = name
        if not name or not isinstance(binding, dict):
            continue
        evidence = binding.get("evidence")
        if not isinstance(evidence, list) or len(evidence) != 1:
            continue
        i = evidence[0]
        if type(i) is not int or not 0 <= i < len(lines):
            continue
        text = lines[i].get("text", "")
        sentence = binding.get("text")
        if not isinstance(text, str) or not isinstance(sentence, str):
            continue
        sentences = _SENT.split(text.strip())
        if sentence not in sentences:
            continue
        continuation = sentences[sentences.index(sentence) + 1:]
        j = i + 1
        while j < len(lines) and _same_turn(lines[j - 1], lines[j]):
            more = lines[j].get("text", "")
            if isinstance(more, str):
                continuation.extend(_SENT.split(more.strip()))
            j += 1
        value = _terms(sentence) - _terms(part) - _terms(name)
        for candidate in continuation:
            if not candidate or candidate.casefold() == sentence.casefold():
                continue
            named = _mentions(candidate, name)
            reference = bool(_REFERENCE.search(candidate))
            report = _REPORT.search(candidate)
            alternative = bool(_ALTERNATIVE.search(candidate))
            other = _OTHER.match(candidate)
            # An explicit different subject does not inherit the cited subject.
            direct = bool(_score(part, name, candidate))
            if (other and not direct and not _mentions(other[1], name) and not reference
                    and not (_terms(other[1]) & value)):
                continue
            # A named source for a different object cannot inherit this claim.
            source_name = re.match(
                r"^The\s+([A-Z][a-z]+)\s+(?:register|ledger|record|report|account|entry|source)\b",
                candidate)
            if source_name and not _mentions(name, source_name[1]) and not _mentions(source_name[1], name):
                continue
            if not (direct or named or reference or report):
                continue
            if not (direct or named or reference or report):
                continue
            if report:
                tail = candidate[report.end():]
                # Attribute only a value or an explicit unresolved alternative.
                words = _terms(tail) - _terms(name) - _terms(part) - _FILL
            else:
                words = _terms(candidate) - _terms(name) - _terms(part) - _FILL
            if words == value and not re.search(
                    r"\b(?:either|or|uncertain|unclear|unknown|might|may|could|unconfirmed|unresolved|disputed|perhaps|possibly)\b",
                    candidate, re.I):
                continue
            if alternative and (named or reference or report):
                return True
            if (direct or report or (reference and re.search(r"\b(?:is|was|were|are)\b", candidate, re.I))) and words and words != value:
                return True
    return False
