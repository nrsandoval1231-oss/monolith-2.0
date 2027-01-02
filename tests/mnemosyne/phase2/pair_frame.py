"""Conservative grammatical frames for named-object property requests.

Frames bind an owner and a property to a literal source sentence. No fuzzy
matching or inferred values are used.
"""
import re

from record_reader import _empty

_NAME = r"[A-Z][a-zA-Z0-9-]*(?:\s+[A-Z][a-zA-Z0-9-]*){0,3}"
_PROP = r"[a-z][a-z-]*(?:\s+[a-z][a-z-]*){0,2}"
_INITIAL_PROP = r"(?i:[a-z][a-z-]*(?:\s+[a-z][a-z-]*){0,2})"
_BAD = re.compile(
    r"\b(?:not|no|never|if|unless|may|might|could|would|should|will|can|possibly|perhaps|"
    r"allegedly|apparently|uncertain|unknown|unconfirmed|unspecified|unavailable|"
    r"pending|conditional|withdrawn|retracted|false|estimated|expected|planned|"
    r"projected|approximately|about|around|either|or|and|but|although|formerly|"
    r"provisional|tentative|draft|revised|proposed|reportedly|supposedly|subject|"
    r"unless|between|under|over|nearly|roughly|forecast|discussed|according|"
    r"reportedly|subject|unverified|provisional|about|respectively|initially|previously)\b|n['’]t\b", re.I)
_DATE = re.compile(r"\b(?:\d{4}(?:-\d\d(?:-\d\d)?)?|January|February|March|April|May|June|July|August|September|October|November|December)\b", re.I)
_SCOPE = re.compile(r"^(?:For|Regarding|Concerning|About)\s+(" + _NAME + r"),\s*", re.I)
_AUX = r"(?i:(?:may|might|could|would|should|will|can)\s+(?:not\s+)?be|is|was|are|were)"


def _norm(s):
    return " ".join(s.casefold().split())


def _question(q):
    """Return ordered (owner, property) frames, or None."""
    q = q.strip()
    scope = ""
    m = _SCOPE.match(q)
    if m:
        scope = m[1]
        q = q[m.end():]
    parts = re.findall(r"[^?]+\?", q)
    if not 1 <= len(parts) <= 2 or "".join(parts).strip() != q:
        return None
    frames = []
    for p in parts:
        p = p.strip()
        m = re.fullmatch(r"(?i:what (?:is|was|were|are) (?:the )?)(?P<owner>" + _NAME +
                         r")[’']s\s+(?P<prop>" + _PROP + r")\?", p)
        if not m:
            m = re.fullmatch(r"(?i:what (?:is|was|were|are) the )(?P<prop>" + _PROP +
                             r")\s+(?i:of)\s+(?P<owner>" + _NAME + r")\?", p)
        if m:
            owner, prop = m["owner"], m["prop"]
            if scope and _norm(owner) != _norm(scope):
                return None
        else:
            m = re.fullmatch(r"(?i:what (?:is|was|were|are) (?:its|the) )(?P<prop>" +
                             _PROP + r")\?", p)
            if not m or not (scope or frames):
                return None
            owner, prop = scope or frames[-1][0], m["prop"]
        if _BAD.search(prop) or _DATE.search(prop):
            return None
        frames.append((_norm(owner), _norm(prop)))
    return frames


def _source(s):
    """Extract a frame before checking assertion safety, so conflicts veto."""
    body = s[:-1] if s.endswith((".", "!", "?")) else ""
    if not body:
        return None
    patterns = (
        r"(?P<owner>" + _NAME + r")[’']s\s+(?P<prop>" + _PROP + r")\s+" + _AUX + r"\s+(?P<value>.+)",
        r"(?P<prop>" + _INITIAL_PROP + r")\s+(?i:of)\s+(?P<owner>" + _NAME + r")\s+" + _AUX + r"\s+(?P<value>.+)",
        r"(?P<owner>" + _NAME + r")\s+(?i:has|had|might have|may have|does not have|did not have)\s+(?i:a|an|the|no)\s+(?P<prop>" + _PROP + r")\s+(?i:of|at)\s+(?P<value>.+)",
        r"(?P<owner>" + _NAME + r")\s+(?P<prop>" + _PROP + r")\s+" + _AUX + r"\s+(?P<value>.+)",
    )
    for pattern in patterns:
        m = re.fullmatch(pattern, body)
        if m:
            return (_norm(m["owner"]), _norm(m["prop"])), m["value"]
    return None


def read_pair(question, lines):
    """Return literal supporting sentences in request order, or abstain."""
    empty = _empty(question)
    frames = _question(question)
    if not frames or len(set(frames)) != len(frames):
        return empty
    hits = {frame: {} for frame in frames}
    unsafe = set()
    for i, line in enumerate(lines):
        text = line.get("text", "")
        if not isinstance(text, str):
            continue
        for sentence in re.split(r"(?<=[.!?])\s+", text.strip()):
            parsed = _source(sentence)
            if not parsed:
                continue
            frame, value = parsed
            if frame not in hits:
                continue
            if (not sentence.endswith(".") or _BAD.search(sentence) or _DATE.search(sentence)
                    or re.search(r"[,;:?()\[\]{}\"“”]|\b(?:if|unless)\b", value, re.I)):
                unsafe.add(frame)
                continue
            hits[frame].setdefault(_norm(value), (i, sentence))
    if unsafe or any(len(hits[f]) != 1 for f in frames):
        return empty
    chosen = [next(iter(hits[f].values())) for f in frames]
    bindings = [{"text": s, "evidence": [i]} for i, s in chosen]
    return {"answer": "; ".join(b["text"] for b in bindings),
            "evidence": sorted({i for i, _ in chosen}), "bindings": bindings,
            "tokens": 0, "countTrace": {"count": len(frames), "tokens": 0, "invalid": False}}
