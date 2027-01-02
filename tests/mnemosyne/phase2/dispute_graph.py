"""Status graph veto around the deterministic record extractor.

Edges express explicit local reference or shared claim content. Recording
dates, never retrieval positions, establish cross-record chronology.
"""
from datetime import date
import re

from record_reader import read_record

_SPLIT = re.compile(r"(?<=[.!?])\s+")
_NAME = r"[A-Z][a-z]+(?:\s+[A-Z][a-z]+)*"
_REPORTER = re.compile(
    rf"^(?P<name>{_NAME})\s+(?:reported|said|confirmed|verified|claimed|alleged)\b")
_ASK_REPORTER = re.compile(
    rf"\b(?:did|does|has|had)\s+(?P<name>{_NAME})\s+"
    r"(?:report|say|confirm|verify|claim|allege)\b|\b(?i:according to)\s+(?P<by>" + _NAME + r")\b")
_ADVERSE = re.compile(
    r"\b(?:if|unless|might|could|would|unconfirmed|unverified|uncertain|"
    r"alleged|allegedly|claimed|withdrawn|withdrew|retracted|revoked|rescinded|"
    r"superseded|false|incorrect|denied|denies|not|never|hypothetical)\b|n['’]t\b", re.I)
_RESTORED = re.compile(r"\b(?:reaffirmed|reinstated|restored|confirmed again)\b", re.I)
_REF = re.compile(
    r"^(?:(?:this|that|the (?:earlier|previous|original|prior))\s+"
    r"(?:claim|statement|figure|estimate|date|report|assertion|identification)|"
    r"(?:it|this|that)\s+(?:was|is|has|had|remains))\b", re.I)
_STOP = set("a an the is are was were be been has have had on in at of for to by from "
            "and or this that it its as after before during under with later earlier "
            "recorded said report reported claim statement figure estimate value date "
            "confirmed verified retracted withdrawn superseded false incorrect not never "
            "if unless might could would unconfirmed unverified uncertain".split())
_CAL = set("january february march april may june july august september october november december "
           "monday tuesday wednesday thursday friday saturday sunday".split())


def _key(text):
    report = _REPORTER.match(text)
    if report:
        text = text[report.end():]
    words = re.findall(r"[a-z]+", text.casefold())
    out = set()
    for w in words:
        if w in _STOP | _CAL:
            continue
        if len(w) > 5 and w.endswith("ed"):
            w = w[:-2]
        elif len(w) > 4 and w.endswith("s"):
            w = w[:-1]
        out.add(w)
    return out


def _day(line):
    try:
        return date.fromisoformat(line.get("date", "")[:10])
    except (TypeError, ValueError):
        return None


def _reporter(text):
    m = _REPORTER.match(text)
    return m["name"].casefold() if m else None


def _asked_reporter(question):
    m = _ASK_REPORTER.search(question)
    return (m["name"] or m["by"]).casefold() if m else None


def _graph(lines):
    nodes = []
    for i, line in enumerate(lines):
        text = line.get("text", "")
        if not isinstance(text, str):
            continue
        previous = None
        for sentence in _SPLIT.split(text.strip()):
            if not sentence:
                continue
            reference = bool(_REF.match(sentence))
            node = {"index": i, "text": sentence, "key": _key(sentence),
                    "speaker": line.get("speaker"),
                    "reporter": _reporter(sentence), "day": _day(line),
                    "adverse": bool(_ADVERSE.search(sentence)),
                    "restored": bool(_RESTORED.search(sentence)), "ref": previous if reference else None}
            nodes.append(node)
            if not reference:
                previous = len(nodes) - 1
    return nodes


def _same_claim(a, b):
    # A shared name or date alone cannot establish a claim relationship.
    return len(a["key"] & b["key"]) >= 2


def read_graph(question, lines):
    """Extract only after constructing the claim-status graph."""
    from slot_align import _requests

    _, parts = _requests(question)
    trace = {"count": max(1, min(3, len(parts))), "tokens": 0, "invalid": False}

    def empty():
        return {"answer": None, "evidence": [], "tokens": 0, "countTrace": trace}

    nodes = _graph(lines)
    result = read_record(question, lines)
    if not result.get("answer"):
        return result
    requested = _asked_reporter(question)
    bindings = result.get("bindings", [])
    if not bindings or "; ".join(b.get("text", "") for b in bindings) != result["answer"]:
        return empty()
    used = set()
    for binding in bindings:
        refs = binding.get("evidence", [])
        text = binding.get("text", "")
        if len(refs) != 1 or type(refs[0]) is not int:
            return empty()
        candidates = [j for j, n in enumerate(nodes) if n["index"] == refs[0]
                      and n["text"] == text]
        if len(candidates) != 1:
            return empty()
        j = candidates[0]
        claim = nodes[j]
        used.add(refs[0])
        if claim["adverse"] or (requested and claim["reporter"] != requested):
            return empty()
        for k, other in enumerate(nodes):
            if k == j or not other["adverse"]:
                continue
            linked = other["ref"] == j if other["ref"] is not None else _same_claim(claim, other)
            if not linked:
                continue
            # An explicit restoration must be strictly later across records.
            if (claim["restored"] and claim["day"] and other["day"]
                    and claim["day"] > other["day"]):
                continue
            return empty()
    return result if used == set(result.get("evidence", [])) else empty()
