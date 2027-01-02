"""Independent provenance veto for calendar-reader extractive claims."""
import re

from calendar_projection import read_calendar

_SPLIT = re.compile(r"(?<=[.!?])\s+")
_WORD = re.compile(r"[\w]+(?:['’][\w]+)?")
_QUALIFIED = re.compile(
    r"\b(?:if|unless|assuming|suppose|hypothetical(?:ly)?|conditional(?:ly)?|"
    r"contingent|subject to|might|could|would|will|planned|proposed|expected|scheduled|"
    r"cancelled|canceled|may(?=\s+(?:be|have|start|change))|"
    r"perhaps|possibly|allegedly|uncertain|unconfirmed|unverified|unknown|"
    r"withdrawn|withdrew|retracted|revoked|rescinded|superseded|invalid|"
    r"incorrect|false|disputed|tentative|provisional|not|never)\b|n['’]t\b", re.I)
_REFERENCE = re.compile(
    r"^(?:(?:this|that|the (?:earlier|previous|original|prior))\s+"
    r"(?:claim|statement|figure|estimate|value|report|assertion|assignment|date|identification)"
    r"|(?:this|that|it)\s+(?:was|is|has|had|remains|became))\b", re.I)
_STOP = set("a an the is are was were be been has have had on in at of for to by from "
            "and or this that it its as of after before during under with later earlier "
            "recorded said report claim statement figure estimate value date".split())
_MONTH = set("january february march april may june july august september october november december "
             "monday tuesday wednesday thursday friday saturday sunday".split())


def _content(text):
    return {re.sub(r"['’]s$", "", w.casefold()) for w in _WORD.findall(text)
            if not w.isdigit() and w.casefold() not in _STOP | _MONTH}


def _sentences(text):
    return [s.strip() for s in _SPLIT.split(text.strip()) if s.strip()]


def _canonical(text):
    return " ".join(text.casefold().split()).rstrip(".!?")


def _related(a, b):
    # Require multiple content terms for cross-record attachment. A single
    # shared name cannot establish that two statements concern the same claim.
    return len(_content(a) & _content(b)) >= 2


def read_guard(question, lines):
    """Retain a calendar proposal only if its cited claims survive the veto."""
    reply = read_calendar(question, lines)
    if not reply.get("answer"):
        return reply

    def abstain():
        return {"answer": None, "evidence": [], "tokens": reply.get("tokens", 0),
                "countTrace": reply["countTrace"]}

    bindings, evidence = reply.get("bindings", []), reply.get("evidence", [])
    if (not bindings or not evidence
            or any(type(i) is not int or not 0 <= i < len(lines) for i in evidence)
            or "; ".join(b.get("text", "") for b in bindings) != reply["answer"]):
        return abstain()
    used = set()
    for binding in bindings:
        text, cited = binding.get("text", ""), binding.get("evidence", [])
        if (len(cited) != 1 or type(cited[0]) is not int or cited[0] not in evidence
                or not isinstance(text, str) or not text or _QUALIFIED.search(text)):
            return abstain()
        used.add(cited[0])
        if not any(_canonical(s) == _canonical(text)
                   for s in _sentences(lines[cited[0]].get("text", ""))):
            return abstain()
        for line in lines:
            source = line.get("text", "")
            if not isinstance(source, str):
                continue
            attached = False
            for sentence in _sentences(source):
                same = _canonical(sentence) == _canonical(text)
                if same:
                    attached = True
                    continue
                if _REFERENCE.match(sentence):
                    if attached and _QUALIFIED.search(sentence):
                        return abstain()
                    continue
                related = _related(text, sentence)
                if related and _QUALIFIED.search(sentence):
                    return abstain()
                attached = related
    return reply if used == set(evidence) else abstain()
