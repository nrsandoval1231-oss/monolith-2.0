"""Conservative alignment of two already-supported literal claims."""
import re

from request_frames import split_requests

_STOP = frozenset("""who what when where which why how is are was were do does did
can could will would has have had should the a an its their his her it they
of for in on at to from with by about and also please tell me give list describe
identify explain show name names respective respectively s""".split())
_GROUPS = (
    ("time", "date", "year", "day", "when", "deadline", "due"),
    ("location", "where", "address", "located", "based", "site"),
    ("owner", "owns", "owned", "ownership", "responsible"),
    ("cost", "price", "budget", "expense", "funding"),
    ("size", "capacity", "volume", "amount"),
    ("start", "began", "begin", "launch", "launched", "opened", "open"),
    ("end", "finish", "finished", "closed", "close"),
    ("author", "wrote", "written", "writer"),
    ("director", "directs", "directed"),
    ("founder", "founded", "founds"),
    ("purpose", "reason", "why"),
    ("status", "state", "phase"),
)
_ALIASES = {word: "role" + str(i) for i, group in enumerate(_GROUPS) for word in group}
_PROPERTIES = ("start date|end date|launch date|deadline|date|time|location|address|"
               "owner|budget|cost|price|capacity|size|purpose|author|director|"
               "founder|status|duration|name")
_COORD = re.compile(
    rf"^(?P<head>.*?)(?P<a>\b(?:{_PROPERTIES})\b)\s+and\s+"
    rf"(?P<det>the\s+)?(?P<b>\b(?:{_PROPERTIES})\b)(?P<tail>.*)$", re.I)
_COMMAND = re.compile(r"^(?:please\s+)?(?:tell me|give me|list|describe|identify|explain|show me)\b", re.I)


def _halves(question):
    parts = split_requests(question)
    if len(parts) == 2:
        return parts
    # Parallel property heads can share a possessive subject or a trailing
    # prepositional phrase. Preserve the context on both sides.
    m = _COORD.match(question.strip())
    if m:
        head, a, det, b, tail = (m.group(k) or "" for k in ("head", "a", "det", "b", "tail"))
        if re.match(r"^(?:what|which|who|please|tell|give|list|describe|identify|explain|show)\b", head, re.I):
            return [head + a + tail, head + det + b + tail]
    # An omitted repeated predicate with two distinct named objects.
    ellipsis = re.match(r"^(?P<verb>(?i:who (?:owns|founded|leads|directs)))\s+"
                        r"(?P<a>[A-Z][\w-]*)\s+and\s+(?P<b>[A-Z][\w-]*)\??$",
                        question.strip())
    if ellipsis:
        return [ellipsis["verb"] + " " + ellipsis[k] + "?" for k in ("a", "b")]
    # Explicit commands may be coordinated without interrogative punctuation.
    parts = re.split(r"\s+and\s+(?=(?:please\s+)?(?:tell me|give me|list|describe|identify|explain|show me)\b)",
                     question.strip(), flags=re.I)
    if len(parts) == 2 and all(_COMMAND.match(p) for p in parts):
        return parts
    return None


def _terms(text):
    words = re.findall(r"[a-z]+|\d+", text.casefold())
    result = set()
    for word in words:
        if word in _ALIASES:
            result.add(_ALIASES[word])
        if word in _STOP or word in _ALIASES:
            continue
        if len(word) > 4 and word.endswith("s") and not word.endswith("ss"):
            word = word[:-1]
        result.add(word)
    # Literal value shapes supplement explicit role words in claims.
    if re.search(r"\b(?:19|20)\d{2}\b|\b(?:january|february|march|april|may|june|july|august|september|october|november|december)\b", text, re.I):
        result.add("role0")
    if re.search(r"[$€£]\s*\d", text):
        result.add("role3")
    if re.search(r"\b(?:located|based)\s+(?:in|at|near)\b", text, re.I):
        result.add("role1")
    return result


def _score(request, claim):
    # Shared words and role labels provide independent alignment signals.
    a, b = _terms(request), _terms(claim)
    shared = a & b
    return sum(3 if t.startswith("role") else 1 for t in shared)


def should_reverse(question, claims: list[str]) -> bool:
    """Reverse only when both claims support a better crossed assignment."""
    if len(claims) != 2 or claims[0] == claims[1]:
        return False
    requests = _halves(question)
    if not requests:
        return False
    distinctive = [_terms(requests[i]) - _terms(requests[1-i]) for i in range(2)]
    if not all(distinctive):
        return False
    if not all(distinctive[i] & _terms(claims[1-i]) for i in range(2)):
        return False
    direct = [_score(requests[i], claims[i]) for i in range(2)]
    crossed = [_score(requests[i], claims[1-i]) for i in range(2)]
    return all(c > 0 for c in crossed) and sum(crossed) > sum(direct) + 1
