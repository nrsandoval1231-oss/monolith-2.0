"""Offline ordered-anchor alignment for isolated request-frame experiments."""
import re

from fact_reader import _atomic_lines, _claim_key
from request_frames import split_requests

_WORD = re.compile(r"[\w]+(?:['’][\w]+)?", re.UNICODE)
_SKIP = set("a an the is are was were be been do does did has have had will would can could of to for in on at from by with".split())
_NEG = re.compile(r"\b(?:not|never|no|neither|nor|without|cannot|can't|didn't|isn't|wasn't|won't|doesn't)\b", re.I)
_WH = re.compile(r"^(who|what|when|where|which|how)\b\s*(.*)", re.I)
_SCOPE = re.compile(r"^((?:for|regarding|about|concerning)\s+([^,?]+)),\s*(.*)", re.I)
_PROMPT = re.compile(r"^(?:provide|identify|give|name|list|tell me)\s+", re.I)
_TEMP = re.compile(r"\b(?:\d{1,2}:\d{2}|\d{4}|monday|tuesday|wednesday|thursday|friday|saturday|sunday|january|february|march|april|may|june|july|august|september|october|november|december|yesterday|today|tomorrow|morning|afternoon|evening|noon|midnight)\b", re.I)
_PLACE = re.compile(r"\b(?:in|at|from|to|near|inside|outside|on)\s+(.+?)(?:[.!?]|$)", re.I)
_CONJ = re.compile(r",?\s+and\s+(?=(?:[A-Z][\w'-]*|The\s+\w+|A\s+\w+)\s+\w+(?:ed|s|was|is)\s+\w)")


def _open_atoms(lines):
    atoms, origins = _atomic_lines(lines)
    result, mapping = [], []
    for atom, origin in zip(atoms, origins):
        start = 0
        for match in _CONJ.finditer(atom["text"]):
            left = atom["text"][start:match.start()].strip()
            if len(_WORD.findall(left)) >= 3:
                result.append({**atom, "text": left})
                mapping.append(origin)
                start = match.end()
        result.append({**atom, "text": atom["text"][start:].strip()})
        mapping.append(origin)
    return result, mapping


def _stem(word):
    if len(word) > 5 and word.endswith("ies"):
        word = word[:-3] + "y"
    elif len(word) > 5 and word.endswith("ing"):
        word = word[:-3]
    elif len(word) > 4 and word.endswith("ed"):
        word = word[:-2]
    elif len(word) > 3 and word.endswith("s") and not word.endswith("ss"):
        word = word[:-1]
    return word[:-1] if len(word) > 3 and word.endswith("e") else word


def _tokens(text):
    return [_stem(re.sub(r"['’]s$", "", w.casefold())) for w in _WORD.findall(text)
            if w.casefold() not in _SKIP]


def _expand(question):
    scope = _SCOPE.match(question.strip())
    if scope:
        body = re.sub(r"\b(?:it|its)\b", lambda m: scope[2] + ("'s" if m[0].lower() == "its" else ""),
                      scope[3], flags=re.I)
        expanded = split_requests(scope[1] + ", " + body)
        if len(expanded) == 2:
            return expanded
    fixed = split_requests(question)
    if len(fixed) == 2:
        # Resolve a shared pronoun only when an explicit scope names its referent.
        scope = _SCOPE.match(question.strip())
        if scope:
            return [re.sub(r"\b(?:it|its)\b", lambda m: scope[2] + ("'s" if m[0].lower() == "its" else ""),
                           p, flags=re.I) for p in fixed]
        return fixed
    scope = _SCOPE.match(question.strip())
    if not scope:
        return fixed
    body = _PROMPT.sub("", scope[3].strip().rstrip("?."))
    parts = re.split(r"\s*;\s*(?:separately,?\s*)?|\s+and\s+", body, flags=re.I)
    if len(parts) != 2 or not all(parts):
        return fixed
    # Expand named properties under an explicit shared scope.
    if all(not _WH.match(p) and not _PROMPT.match(p) for p in parts):
        return [f"What is {p} for {scope[2]}?" for p in parts]
    return fixed


def _frame(question):
    scope = _SCOPE.match(question.strip())
    prefix = _tokens(scope[2]) if scope else []
    body = scope[3] if scope else question.strip()
    match = _WH.match(body.rstrip("?."))
    if not match:
        return None
    kind, rest = match[1].lower(), match[2]
    anchors = _tokens(rest)
    # "which X" retains the requested noun as an anchor.
    if not anchors:
        return None
    inverted = bool(re.match(r"^(?:do|does|did|is|are|was|were|has|have|had|will|can)\b", rest, re.I))
    # Copular property questions can be expressed as either "color of X"
    # or "X's color" in the source.
    prop = re.match(r"^(?:is|are|was|were)\s+(.+?)\s+(?:of|for)\s+(.+)$", rest, re.I)
    alternate = _tokens(prop[2]) + _tokens(prop[1]) if prop else []
    return kind, anchors, prefix, inverted, alternate


def _positions(need, source):
    out = []
    cursor = 0
    for word in need:
        try:
            pos = source.index(word, cursor)
        except ValueError:
            return None
        out.append(pos)
        cursor = pos + 1
    return out


def _matches(frame, text):
    if not frame or _NEG.search(text):
        return False
    kind, anchors, scope, inverted, alternate = frame
    source = _tokens(text)
    if scope and _positions(scope, source) is None:
        return False
    positions = _positions(anchors, source)
    if positions is None and alternate:
        positions = _positions(alternate, source)
    if positions is None:
        return False
    first, last = positions[0], positions[-1]
    if kind == "when":
        return bool(_TEMP.search(text)) and len(source) > len(anchors)
    if kind == "where":
        return any(not _TEMP.search(m[1]) for m in _PLACE.finditer(text)) and len(source) > len(anchors)
    if kind == "who":
        # Subject gap for "who approved X"; object gap for "who did X appoint".
        return (first > 0 if not inverted else last < len(source) - 1)
    if kind in ("what", "which", "how"):
        # An answer must add material outside the ordered question anchors.
        if inverted and alternate == []:
            return last < len(source) - 1
        return len(source) > len(set(anchors) | set(scope)) and (
            last < len(source) - 1 or first > 0)
    return False


def read_open(mode, question, lines):
    if mode not in ("openfixed", "openframe"):
        raise ValueError("unknown open reader mode")
    parts = split_requests(question) if mode == "openfixed" else _expand(question)
    count = len(parts)
    trace = {"count": count, "tokens": 0, "invalid": False}
    empty = {"answer": None, "evidence": [], "tokens": 0, "countTrace": trace}
    atoms, origins = _open_atoms(lines)
    chosen = []
    for part in parts:
        frame = _frame(part)
        matches = [i for i, atom in enumerate(atoms) if _matches(frame, atom["text"])]
        # Repeated literal copies are one claim, while distinct alternatives are ambiguous.
        distinct = {}
        for i in matches:
            distinct.setdefault(_claim_key(atoms[i]["text"]), i)
        if len(distinct) != 1:
            return empty
        chosen.append(next(iter(distinct.values())))
    texts = [atoms[i]["text"] for i in chosen]
    if len({_claim_key(t) for t in texts}) != count:
        return empty
    bindings = [{"text": text, "evidence": [origins[i]]} for text, i in zip(texts, chosen)]
    return {**empty, "answer": "; ".join(texts), "evidence": sorted({origins[i] for i in chosen}),
            "bindings": bindings}
