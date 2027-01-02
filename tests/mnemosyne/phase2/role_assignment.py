"""Conservative lexical alignment of two requested roles with supplied claims."""
import re

from request_frames import split_requests

_COMMAND = r"(?:please\s+)?(?:tell me|give me|show me|list|describe|identify|explain)"
_SCOPE = re.compile(r"^((?:for|regarding|concerning|about|in the case of)\s+[^,?.;!]+,\s*)", re.I)
_PROPERTIES = (r"start date|end date|launch date|opening date|closing date|"
               r"cost|price|budget|date|deadline|location|address|owner|status|"
               r"size|duration|capacity|name|purpose|author|director|founder|count")
_COORD = re.compile(
    rf"^(?P<head>.*?)(?P<a>\b(?:{_PROPERTIES})\b)\s+and\s+"
    rf"(?P<det>the\s+)?(?P<b>\b(?:{_PROPERTIES})\b)(?P<tail>.*)$", re.I)


def requests(question: str) -> list[str]:
    """Return at most two requests, retaining shared introductory scope."""
    body = question.strip()
    scope = ""
    match = _SCOPE.match(body)
    if match:
        scope, body = match.group(1), body[match.end():]
    # Semicolons separate commands only when both sides independently ask.
    parts = [p.strip() for p in body.split(";")]
    start = rf"(?:{_COMMAND}|who|what|when|where|which|why|how)\b"
    if len(parts) == 2 and all(re.match(start, p, re.I) for p in parts):
        return [scope + p for p in parts]
    parts = re.split(rf"\s+and\s+(?={_COMMAND}\b)", body, flags=re.I)
    if len(parts) == 2 and all(re.match(_COMMAND + r"\b", p, re.I) for p in parts):
        return [scope + p for p in parts]
    # The shared tail belongs to each property, even when the first property
    # has its own determiner.
    m = _COORD.match(body)
    if m and re.match(rf"(?:what|which|{_COMMAND})\b", body, re.I):
        head, a, det, b, tail = (m.group(k) or "" for k in ("head", "a", "det", "b", "tail"))
        return [scope + head + a + tail, scope + head + det + b + tail]
    sentences = [p.strip() for p in re.split(r"(?<=\?)\s+", body)]
    if len(sentences) == 2 and all(re.match(start, p, re.I) and p.endswith("?") for p in sentences):
        return [scope + p for p in sentences]
    # Shared predicate with two explicitly named subjects.
    entity = re.fullmatch(r"(?P<verb>(?i:who (?:owns|founded|leads|directs|manages)))\s+"
                          r"(?P<a>[A-Z][\w-]*)\s+and\s+(?P<b>[A-Z][\w-]*)\??", body)
    if entity:
        return [scope + entity["verb"] + " " + entity[k] + "?" for k in ("a", "b")]
    parts = split_requests(body)
    if len(parts) == 2:
        return [scope + p for p in parts]
    return [question]


_GROUPS = (
    "time date year day when deadline due scheduled",
    "location where address located based site venue situated",
    "owner owns owned ownership proprietor",
    "count many number total quantity",
    "cost price budget expense funding costs priced",
    "size capacity volume amount",
    "start started begin began launch launched open opened",
    "end ended finish finished close closed",
    "author wrote written writer authorship",
    "director directs directed",
    "founder founded founds",
    "purpose reason why",
    "status state phase",
    "lead leader leads led",
    "manage manager manages managed",
)
_ALIAS = {w: "role" + str(i) for i, group in enumerate(_GROUPS) for w in group.split()}
_STOP = set("who what when where which why how is are was were do does did can could will would has have had should the a an its their his her it they of for in on at to from with by about and also please tell me give list describe identify explain show name names respective respectively s".split())
_MONTH = r"january|february|march|april|may|june|july|august|september|october|november|december"


def _stem(w):
    if len(w) > 5 and w.endswith("ies"):
        return w[:-3] + "y"
    if len(w) > 5 and w.endswith("ing"):
        base = w[:-3]
        return base[:-1] if len(base) > 2 and base[-1] == base[-2] else base
    if len(w) > 4 and w.endswith("ed"):
        base = w[:-2]
        return base[:-1] if len(base) > 2 and base[-1] == base[-2] else base
    if len(w) > 3 and w.endswith("s") and not w.endswith("ss"):
        return w[:-1]
    return w


def _features(text):
    words = re.findall(r"[a-z]+|\d+", text.casefold())
    out = set()
    for word in words:
        if word in _ALIAS:
            out.add(_ALIAS[word])
        elif word not in _STOP:
            stem = _stem(word)
            out.add(_ALIAS.get(stem, stem))
    if re.search(rf"\b(?:19|20)\d{{2}}\b|\b(?:{_MONTH})\s+\d", text, re.I):
        out.add("role0")
    if re.search(r"\b\d+\s+(?:people|members|staff|employees|items|units|teams)\b", text, re.I):
        out.add("role3")
    if re.search(r"[$€£]\s*\d", text):
        out.add("role4")
    if re.search(r"\b(?:located|based|situated)\s+(?:in|at|near)\b", text, re.I):
        out.add("role1")
    return out


def affinity(request: str, claim: str) -> float:
    """Score lexical and role agreement in [0, 1], with zero for no evidence."""
    a, b = _features(request), _features(claim)
    if not a or not b:
        return 0.0
    weights = lambda x: 3 if re.fullmatch(r"role\d+", x) else 1
    overlap = sum(weights(x) for x in a & b)
    total = sum(weights(x) for x in a)
    score = overlap / total
    phrase = " ".join(re.findall(r"[a-z0-9]+", request.casefold()))
    claim_phrase = " " + " ".join(re.findall(r"[a-z0-9]+", claim.casefold())) + " "
    if phrase and " " + phrase + " " in claim_phrase:
        score = min(1.0, score + 0.15)
    return score


def should_reverse(question: str, claims: list[str]) -> bool:
    """Swap only if each crossed claim supplies distinctive positive evidence."""
    if len(claims) != 2 or claims[0] == claims[1]:
        return False
    slots = requests(question)
    if len(slots) != 2:
        return False
    features = [_features(s) for s in slots]
    distinctive = [features[i] - features[1-i] for i in range(2)]
    if not all(distinctive[i] & _features(claims[1-i]) for i in range(2)):
        return False
    direct = [affinity(slots[i], claims[i]) for i in range(2)]
    crossed = [affinity(slots[i], claims[1-i]) for i in range(2)]
    return all(crossed[i] > direct[i] for i in range(2)) and sum(crossed) > sum(direct) + 0.1
