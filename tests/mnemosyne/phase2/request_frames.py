"""Conservative question-only decomposition for the isolated research reader."""

import re

_WH = r"who|what|when|where|which|why|how"
_AUX = r"is|are|was|were|do|does|did|can|could|will|would|has|have|had|should"
_START = re.compile(rf"^(?:{_WH}|{_AUX})\b\s+\S", re.I)
_SCOPE = re.compile(r"^((?:for|regarding|concerning|about|in the case of)\s+[^,?.!]+,\s+)", re.I)
_SCOPE_SENT = re.compile(r"^((?:regarding|concerning|about)\s+[^?.!]+)\.\s+", re.I)
_COORD = re.compile(rf"\s+(?:and|also)\s+(?=(?:{_WH})\b|(?:{_AUX})\s+)", re.I)
_DEP = re.compile(rf"^(?:(?:{_WH}|{_AUX})\s+)(?:(?:{_AUX})\s+)?(?:it|they|he|she|this|that|these|those|its|their|his|her)\b", re.I)
_UNSAFE = re.compile(r'["“”\[\]{}()`!;]|\.{2,}|\?\S')
# Only explicitly recognizable attribute names may be expanded from a noun list.
_ATTR = r"cost|price|budget|date|deadline|location|owner|status|size|length|duration|capacity|address|name|purpose|author|director|founder|start date|end date|launch date"
_PROPERTIES = re.compile(
    rf"^(?P<lead>what (?:is|are|was|were) )(?P<det>the )?"
    rf"(?P<a>{_ATTR})\s+and\s+(?P<det2>the )?(?P<b>{_ATTR})"
    r"(?P<tail>\s+(?:of|for|in|on|at)\s+[^?]+)\?$", re.I)
_PAIRED_ADVERBS = re.compile(
    rf"^(when|where)\s+and\s+(when|where)\s+((?:{_AUX})\s+[^?]+)\?$", re.I)


def _explicit(parts):
    return (len(parts) == 2 and all(_START.match(p) and p.endswith("?")
            and p.count("?") == 1 for p in parts)
            and not _DEP.match(parts[1])
            and not re.search(r'\b(?:it|them|him|her|its|their)\b\??$', parts[1], re.I)
            and not any(_COORD.search(p) for p in parts))


def split_requests(question: str) -> list[str]:
    """Split two explicit requests when scope can be retained, else preserve input."""
    body = question.strip()
    if not body or _UNSAFE.search(body):
        return [question]
    scope = ""
    match = _SCOPE.match(body)
    if match:
        scope, body = match.group(1), body[match.end():]
    else:
        match = _SCOPE_SENT.match(body)
        if match:
            scope, body = match.group(1) + ", ", body[match.end():]

    # Two complete sentences, including a shared introductory scope.
    sentences = [p.strip() for p in re.split(r"(?<=\?)\s+", body)]
    if _explicit(sentences):
        return [scope + p for p in sentences]
    if body.count("?") != 1 or not body.endswith("?") or not _START.match(body):
        return [question]

    pair = _PAIRED_ADVERBS.match(body)
    if pair and pair.group(1).casefold() != pair.group(2).casefold():
        return [scope + pair.group(i) + " " + pair.group(3) + "?" for i in (1, 2)]

    cuts = list(_COORD.finditer(body))
    if len(cuts) == 1:
        cut = cuts[0]
        first, second = body[:cut.start()].strip().rstrip(","), body[cut.end():].strip()
        # An embedded interrogative makes the coordination ambiguous.
        if re.search(rf"\b(?:{_WH})\b", first.split(maxsplit=1)[-1], re.I):
            return [question]
        parts = [first + "?", second]
        if _explicit(parts):
            return [scope + p for p in parts]

    prop = _PROPERTIES.match(body)
    if prop:
        lead, det, a, det2, b, tail = (prop.group(k) or "" for k in
            ("lead", "det", "a", "det2", "b", "tail"))
        return [scope + lead + det + a + tail + "?",
                scope + lead + (det2 or det) + b + tail + "?"]
    return [question]
