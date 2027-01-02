"""Inspect only the sentence following each extracted claim in its delivered line."""
import re

_SENT = re.compile(r"(?<=[.!?])\s+|[\r\n]+")
_WORD = re.compile(r"\w+(?:['’]\w+)?", re.UNICODE)
_STOP = set("who what where when which how is are was were do does did has have had "
            "the a an for of in on at to from by its it and or please tell me that "
            "their his her name identify give list".split())
_SOURCE = re.compile(r"^(?:(?:another|a different|a second|a separate|the other|one|a|the|an alternative)\s+)"
                     r"(?:account|record|report|source|ledger|register|reading|version|log|"
                     r"survey|document|estimate|entry)\s+", re.I)
_ATTR = re.compile(r"\b(?:gives?|gave|lists?|listed|records?|recorded|puts?|placed|"
                   r"reports?|reported|shows?|showed|states?|stated|has|had|says|said|"
                   r"reads?|read|indicates?|indicated|notes?|noted)\s+(.+)", re.I)
_UNCERTAIN = re.compile(r"\b(?:might|may|could|perhaps|possibly|proposed|forecast|"
                        r"expected|planned|if|whether)\b", re.I)
_ALT = re.compile(r"^(?:alternatively|another reading|an alternative reading|"
                  r"the alternative reading)\b\s*[:,]?\s*(.*)", re.I)
_ACCORDING = re.compile(r"^according to (?:another|a different|a second|the other|the) "
                        r"(?:account|record|report|source|ledger|register|reading|version|log)"
                        r"\s*,\s*(.+)", re.I)


def _words(s):
    return tuple(w.casefold() for w in _WORD.findall(s))


def _stem(w):
    w = {"weight": "weigh", "location": "locat", "length": "long",
         "price": "cost", "owner": "own"}.get(w, w)
    if len(w) > 4 and w.endswith("ies"):
        return w[:-3] + "y"
    if len(w) > 4 and w.endswith("ed"):
        return w[:-2].rstrip("e")
    if len(w) > 3 and w.endswith("s") and not w.endswith("ss"):
        w = w[:-1]
    return w[:-1] if len(w) > 3 and w.endswith("e") else w


def _terms(words):
    return {_stem(w) for w in words if w not in _STOP}


def _value(claim, question):
    """Locate a unique answer span by removing words supplied by the request."""
    words = _words(claim)
    query = _terms(_words(question))
    indexes = [i for i, w in enumerate(words) if w not in _STOP and _stem(w) not in query]
    if not indexes:
        return None
    # A contiguous residual span is required to identify the requested value.
    if indexes != list(range(indexes[0], indexes[-1] + 1)):
        return None
    a, b = indexes[0], indexes[-1] + 1
    return words[:a], words[a:b], words[b:]


def _competing(question, claim, tail):
    if _UNCERTAIN.search(tail):
        return False
    parts = _value(claim, question)
    if not parts:
        return False
    before, value, after = parts
    body = tail.strip(" .!\t")
    according = _ACCORDING.match(body)
    if according:
        body = according[1]
    # The same sentence template can express a competing direct assertion.
    words = _words(body)
    if before and after and words[:len(before)] == before and words[-len(after):] == after:
        rival = words[len(before):len(words)-len(after)]
        return bool(rival and rival != value)
    if not before and after and words[-len(after):] == after:
        rival = words[:-len(after)]
        return bool(rival and rival != value)
    if before and not after and words[:len(before)] == before:
        rival = words[len(before):]
        return bool(rival and rival != value and rival[:len(value)] != value
                    and value[:len(rival)] != rival)
    source = _SOURCE.match(body)
    alternate = _ALT.match(body)
    if not source and not alternate:
        return False
    remainder = body[source.end():] if source else alternate[1]
    attr = _ATTR.search(remainder)
    if attr:
        remainder = attr[1]
    elif source:
        return False
    remainder = re.sub(r"^(?:is|was|equals)\s+", "", remainder, flags=re.I)
    remainder = remainder.strip(" :,.")
    # Explicit role suffix or prefix binds a value to the requested detail.
    split = re.split(r"\s+(?:for|as|at|of)\s+", remainder, maxsplit=1, flags=re.I)
    if len(split) == 2:
        left, right = split
        query_role = _terms(before + after) | _terms(_words(question))
        left_terms, right_terms = _terms(_words(left)), _terms(_words(right))
        if _words(right) in {("that", "detail"), ("the", "same", "detail"),
                             ("the", "same", "value")} or (right_terms and right_terms <= query_role):
            candidate = _words(left)
        elif left_terms and left_terms <= query_role:
            candidate = _words(right)
        else:
            return False
    else:
        # A source giving a bare value immediately after the claim refers to
        # the same detail. Limit this to short values without a new assertion.
        candidate = _words(remainder)
        if len(candidate) > max(3, len(value) + 1):
            return False
        if candidate and (candidate[0] in _STOP or
                          any(w.isdigit() for w in candidate) != any(w.isdigit() for w in value)):
            return False
    if not candidate:
        return False
    if candidate == value:
        return False
    # Lists containing the original value and a distinct value are unresolved.
    if candidate[:len(value)] == value:
        return len(candidate) > len(value) and candidate[len(value)] in {"or", "and"}
    return True


def conflicts(question, lines, result):
    """Check the immediately following sentence within each cited delivered line."""
    if not result.get("answer"):
        return False
    bindings = result.get("bindings") or [{"text": result["answer"],
                                          "evidence": result.get("evidence", [])}]
    for binding in bindings:
        claim = binding.get("text", "")
        target = _words(claim)
        if not target:
            continue
        for index in binding.get("evidence", []):
            if not isinstance(index, int) or not 0 <= index < len(lines):
                continue
            text = lines[index].get("text", "")
            if not isinstance(text, str):
                continue
            sentences = _SENT.split(text.strip())
            for pos, sentence in enumerate(sentences[:-1]):
                if _words(sentence) == target and _competing(question, claim, sentences[pos + 1]):
                    return True
    return False
