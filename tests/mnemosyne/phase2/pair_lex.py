"""Conservative lexical extraction of named-object property requests."""
import re

from record_reader import _empty
from slot_align import _requests

_NAME = r"[A-Z][\w-]*(?:\s+[A-Z][\w-]*)*"
_PROP = r"[a-z][a-z-]*(?:\s+[a-z][a-z-]*){0,2}"
_BAD = re.compile(
    r"\b(?:not|never|no|if|unless|only|might|may|could|would|should|will|"
    r"perhaps|possibly|probably|allegedly|reportedly|approximately|about|"
    r"estimated|estimate|proposed|planned|forecast|expected|conditional|"
    r"pending|provisional|uncertain|unknown|unconfirmed|disputed|false|"
    r"withdrawn|retracted|revoked|incorrect|former|formerly|either|or|but|"
    r"subject to|according to)\b|n['’]t\b", re.I)
_SENT = re.compile(r"(?<=[.!?])\s+")
_SCOPE = re.compile(r"^(?:for|regarding|about|concerning)\s+([^,?]+),\s*", re.I)


def _norm(s):
    return " ".join(s.casefold().split())


def _subject(s):
    return re.sub(r"^the\s+", "", _norm(s))


def _request(part, context):
    s = part.strip(" ?.!")
    s = re.sub(r"^(?:what|which)\s+(?:(?:is|was|are|were)\s+)?", "", s, flags=re.I)
    m = re.fullmatch(r"(.+?)['’]s\s+(" + _PROP + r")", s, re.I)
    if m:
        return _subject(m[1]), _norm(m[2])
    m = re.fullmatch(r"(?:its|their|the)\s+(" + _PROP + r")", s, re.I)
    if m and context:
        return _subject(context), _norm(m[1])
    m = re.fullmatch(r"(?:the\s+)?(" + _PROP + r")\s+of\s+(.+)", s, re.I)
    if m:
        return _subject(m[2]), _norm(m[1])
    m = re.fullmatch(r"(" + _PROP + r")\s+(?:does|did|do)\s+(.+?)\s+have", s, re.I)
    if m:
        return _subject(m[2]), _norm(m[1])
    if context:
        m = re.fullmatch(r"(?:the\s+)?(" + _PROP + r")", s, re.I)
        if m:
            return _subject(context), _norm(m[1])
    return None


def _subject_forms(subject):
    # A named object's class remains part of its identity.
    return {subject, "the " + subject}


def _value(sentence, subject, prop):
    # Match complete grammatical frames, keeping the whole original sentence.
    subj = "(?:" + "|".join(re.escape(s) for s in sorted(_subject_forms(subject), key=len, reverse=True)) + ")"
    p = re.escape(prop)
    patterns = (
        rf"{subj}(?:['’]s)?\s+{p}\s+(?:is|was|equals)\s+(.+)",
        rf"{subj}\s+(?:has|had)\s+(?:a|an|the)\s+{p}\s+of\s+(.+)",
        rf"(?:the\s+)?{p}\s+of\s+{subj}\s+(?:is|was|equals)\s+(.+)",
    )
    body = sentence.rstrip(".!")
    for pattern in patterns:
        m = re.fullmatch(pattern, body, re.I)
        if m:
            return m[1]
    return None


def read_pair(question, lines):
    """Return ordered literal sentence bindings or abstain on uncertain matches."""
    empty = _empty(question)
    context, parts = _requests(question)
    parts = [piece for part in parts for piece in
             re.split(r"\s+and\s+(?=(?:its|their)\s+)", part, flags=re.I)]
    empty["countTrace"]["count"] = max(1, min(3, len(parts)))
    if not 1 <= len(parts) <= 2 or _BAD.search(question):
        return empty
    requests = []
    shared = context
    if not shared and len(parts) == 2:
        later = _request(parts[1], "")
        if later and re.search(r"\s+of\s+", parts[1], re.I):
            shared = later[0]
    for part in parts:
        request = _request(part, shared)
        requests.append(request)
        if request:
            shared = request[0]
    if not all(requests) or len(set(requests)) != len(requests):
        return empty
    if any(not re.fullmatch(r"[\w-]+(?:\s+[\w-]+){0,3}", s) for s, _ in requests):
        return empty
    found = [[] for _ in requests]
    for i, line in enumerate(lines):
        text = line.get("text", "")
        if not isinstance(text, str):
            continue
        for sentence in _SENT.split(text.strip()):
            if (_BAD.search(sentence) and re.search(
                    r"\b(?:that|this|the preceding|the earlier|the figure|the value|the claim|the statement)\b", sentence, re.I)
                    and re.search(r"\b(?:withdrawn|retracted|revoked|incorrect|false|provisional|unconfirmed|disputed)\b", sentence, re.I)):
                return empty
            for j, (subject, prop) in enumerate(requests):
                value = _value(sentence, subject, prop)
                if value is None:
                    # An explicit related denial or correction can invalidate a
                    # separate affirmative sentence even when it uses other syntax.
                    if (_BAD.search(sentence) and re.search(r"\b" + re.escape(subject) + r"\b", sentence, re.I)
                            and re.search(r"\b" + re.escape(prop) + r"\b", sentence, re.I)):
                        return empty
                    continue
                if (not sentence.endswith((".", "!")) or _BAD.search(sentence)
                        or re.search(r"[,;:?\n]|\b(?:and|that|which|who)\b", value, re.I)
                        or re.search(r"\b\d{4}(?:-\d\d(?:-\d\d)?)?\b", value)):
                    return empty
                found[j].append((i, sentence, _norm(value)))
    if any(not rows or len({v for _, _, v in rows}) != 1 for rows in found):
        return empty
    bindings = [{"text": rows[0][1], "evidence": [rows[0][0]]} for rows in found]
    if len({b["text"] for b in bindings}) != len(bindings):
        return empty
    return {"answer": "; ".join(b["text"] for b in bindings),
            "evidence": sorted({b["evidence"][0] for b in bindings}),
            "bindings": bindings, "tokens": 0, "countTrace": empty["countTrace"]}
