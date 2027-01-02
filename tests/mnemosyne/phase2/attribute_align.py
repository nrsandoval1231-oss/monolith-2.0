"""Align two explicit attribute requests to literal, syntactically anchored clauses."""
import re

from record_reader import _empty
from verb_lex import _BAD, _stem

_WORD = re.compile(r"[A-Za-z]+(?:['’][A-Za-z]+)?|\d+")
_SCOPE = re.compile(r"^(?:for|regarding|about)\s+([^,?]+),\s*", re.I)
_AUX = {"do", "does", "did", "is", "are", "was", "were", "has", "have", "had"}
_IRREGULAR = {"hung": "hang", "hanging": "hang", "made": "make", "wrote": "write",
              "written": "write", "built": "build", "took": "take", "taught": "teach"}


def _tokens(text):
    return [w.casefold() for w in _WORD.findall(text)]


def _verb(word):
    return _IRREGULAR.get(word, _stem(word))


def _entity(text):
    # The named phrase includes its head noun, so a sign stand cannot match a sign.
    for match in re.finditer(r"\b(?:the\s+)?[A-Z][\w-]*(?:\s+[A-Za-z][\w-]*)?", text):
        words = _tokens(match.group())
        words = [w for w in words if w != "the"]
        if words and words[0] not in {"who", "what", "which", "where", "when"}:
            return tuple(words)
    return ()


def _locate(words, entity):
    return [i for i in range(len(words) - len(entity) + 1)
            if tuple(words[i:i + len(entity)]) == entity]


def _request(part, shared):
    words = _tokens(part)
    if not words or words[0] not in {"who", "what", "which", "where", "when"}:
        return None
    wh = words[0]
    entity = _entity(part) or shared
    if not entity:
        return None
    positions = _locate(words, entity)
    if positions:
        i = positions[0]
        before, after = words[1:i], words[i + len(entity):]
        if before and before[-1] == "the":
            before = before[:-1]
    elif shared and "it" in words:
        i = words.index("it")
        before, after = words[1:i], words[i + 1:]
    else:
        return None
    if any(w in _AUX for w in before):
        # Object request: What [attribute] does ENTITY VERB?
        if after and len(after) == 1 and before[-1] in _AUX and len(before) <= 2:
            return entity, "object", _verb(after[0]), wh
        return None
    # Subject request: Who / what [type] VERB ENTITY?
    if after or not 1 <= len(before) <= 2:
        return None
    if len(before) == 2 and wh not in {"what", "which"}:
        return None
    return entity, "subject", _verb(before[-1]), wh


def _matches(request, sentence):
    entity, role, verb, wh = request
    words = _tokens(sentence)
    positions = _locate(words, entity)
    if (len(positions) != 1 or _BAD.search(sentence)
            or re.search(r"\b(?:and|said|says|claimed|claims|reported|reportedly)\b", sentence, re.I)):
        return False
    i = positions[0]
    end = i + len(entity)
    # Match a direct clause only. Extra words after the entity could change its head.
    if role == "subject":
        k = i - 1 if i and words[i - 1] == "the" else i
        if wh == "who" and not re.match(r"^[A-Z][a-z]+(?:\s+[A-Z][a-z]+)*\s+", sentence):
            return False
        return (end == len(words) and 2 <= k <= 5 and _verb(words[k - 1]) == verb
                and all(w not in _AUX for w in words[:k - 1]))
    j = i - 1 if i and words[i - 1] == "the" else i
    if j != 0 or end >= len(words):
        return False
    if words[end] in {"is", "are", "was", "were", "be", "been"}:
        return False
    k = end + (1 if words[end] in _AUX else 0)
    return k + 1 < len(words) and _verb(words[k]) == verb


def read_pair(question, lines):
    """Return two ordered, unique source clauses, or abstain."""
    empty = _empty(question)
    body = question.strip()
    scope = _SCOPE.match(body)
    shared = _entity(scope[1]) if scope else ()
    if scope:
        body = body[scope.end():]
    parts = [p.strip(" .!") for p in re.split(
        r"\?\s*|\s+and\s+(?=(?:who|what|which|where|when)\b)", body, flags=re.I)
             if p.strip(" .!")]
    empty["countTrace"]["count"] = max(1, min(3, len(parts)))
    if len(parts) != 2 or _BAD.search(question):
        return empty
    requests = []
    for part in parts:
        request = _request(part, shared)
        requests.append(request)
        if request and not shared:
            shared = request[0]
    if any(r is None for r in requests):
        return empty
    atoms = []
    for i, line in enumerate(lines):
        text = line.get("text", "")
        if isinstance(text, str):
            atoms.extend((i, s) for s in re.split(r"(?<=[.!?])\s+", text.strip())
                         if s.endswith((".", "!")) and not re.search(r"[,;:?]", s))
    bindings = []
    for request in requests:
        hits = [(i, s) for i, s in atoms if _matches(request, s)]
        if not hits or len({s.casefold() for _, s in hits}) != 1:
            return empty
        i, s = hits[0]
        bindings.append({"text": s, "evidence": [i]})
    if bindings[0]["text"].casefold() == bindings[1]["text"].casefold():
        return empty
    return {"answer": "; ".join(b["text"] for b in bindings),
            "evidence": sorted({b["evidence"][0] for b in bindings}),
            "bindings": bindings, "tokens": 0, "countTrace": empty["countTrace"]}
