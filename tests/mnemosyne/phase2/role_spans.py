"""Extract short attribute spans from grammatically parallel requests."""
import re

_DET = r"the|a|an|its|their|his|her|this|that|each|our|your"
_AUX = r"is|are|was|were|do|does|did|can|could|will|would|has|have|had|should|must"
_WH = r"who|what|when|where|which|why|how"
_ORD = r"first|second|third|fourth|\d+(?:st|nd|rd|th)"
_PREP = r"of|for|in|on|at|from|with|during|under|by|about|within"
_WORD = r"[\w]+(?:[-'’][\w]+)*"
_JOIN = re.compile(r"\s+(?:and|or)\s+|\s*,\s*(?:and\s+)?|\s*;\s*|\s*\n\s*", re.I)


def _strip_lead(s):
    """Remove grammatical framing while retaining interrogative actions."""
    s = s.strip(" \t\r\n?.!:")
    s = re.sub(r"^(?:please\s+)", "", s, flags=re.I)
    # A command followed by a determiner has a separable imperative head.
    s = re.sub(rf"^{_WORD}\s+(?=(?:{_DET})\s+)", "", s, count=1, flags=re.I)
    s = re.sub(rf"^(?:what|which)\s+(?:{_AUX})\s+", "", s, flags=re.I)
    s = re.sub(rf"^(?:{_DET})\s+", "", s, flags=re.I)
    return s.strip()


def _span(s):
    s = _strip_lead(s)
    # A postnominal preposition introduces the subject or context.
    s = re.split(rf"\s+(?:{_PREP})\s+", s, maxsplit=1, flags=re.I)[0]
    # In a subject question retain the action and drop its named object.
    m = re.match(rf"^((?i:who))\s+({_WORD})(?:\s+(?:{_DET})\s+.+|\s+[A-Z][\w-]*(?:\s+[A-Z][\w-]*)*)$", s)
    if m:
        return m.group(1) + " " + m.group(2)
    # In an adverbial question a named subject can precede the action.
    m = re.match(rf"^(when|where|why|how)\s+(?:{_AUX})\s+(?:[A-Z][\w-]*|it|they|he|she)\s+({_WORD})(.*)$", s)
    if m:
        return (m.group(1) + " " + m.group(2) + m.group(3)).strip()
    return s.strip()


def _parallel(left, right, separator, whole):
    l = _strip_lead(left)
    r = _strip_lead(right)
    if not l or not r:
        return False
    # Repeated imperative frames can use different action words.
    if (re.match(rf"^(?:please\s+)?{_WORD}\s+(?:{_DET})\s+", left.strip(), re.I)
            and re.match(rf"^(?:please\s+)?{_WORD}\s+(?:{_DET})\s+", right.strip(), re.I)):
        return True
    # A conjunction inside a prepositional complement is not a new role.
    if (re.search(rf"\s(?:{_PREP})\s", l, re.I)
            and not re.search(rf"\s(?:{_PREP})\s", r, re.I)):
        return False
    # Repeated determiners or interrogatives mark independent phrases.
    if re.match(rf"^(?:{_DET}|{_WH}|{_ORD})\s+", right, re.I):
        return True
    if re.match(rf"^(?:{_WH})\b", l, re.I) and re.match(rf"^(?:{_WH})\b", r, re.I):
        return True
    if ";" in separator or "\n" in separator:
        return bool(re.search(rf"\s", right.strip()))
    # Bare parallel modifiers need a common syntactic frame and equal length.
    # A trailing prepositional complement is excluded from the comparison.
    lw = re.findall(_WORD, _span(left))
    rw = re.findall(_WORD, _span(right))
    if not lw or not rw:
        return False
    if re.search(rf"\s(?:{_PREP})\s", l, re.I):
        return False
    plural_frame = bool(re.match(r"^(?:what|which)\s+(?:are|were)\b", whole, re.I))
    # Parallel plural heads with an explicit shared context can stand alone.
    # Common fixed binomials remain a single phrase.
    pair = (lw[0].casefold(), rw[0].casefold())
    binomials = {("terms", "conditions"), ("checks", "balances"), ("odds", "ends")}
    if (plural_frame and len(lw) == len(rw) == 1 and pair not in binomials
            and all(w.casefold().endswith("s") for w in (lw[0], rw[0]))
            and re.search(rf"\s(?:{_PREP})\s", r, re.I)):
        return True
    if plural_frame and len(lw) == len(rw) and len(lw) > 1:
        return True
    return False


def roles(question: str) -> list[str]:
    """Return minimal requested spans, or no spans for empty input.

    Coordinated phrases are split only when grammatical evidence supports it.
    Shared subjects and trailing context are omitted from the spans.
    """
    body = question.strip().strip("?.!")
    if not body:
        return []
    # A leading contextual phrase ends before the request itself.
    scope = re.match(rf"^(?:{_PREP})\s+.+?,\s*(?=(?:{_WH})\b|{_WORD}\s+(?:{_DET})\b)", body, re.I)
    if scope:
        body = body[scope.end():]
    # A comma-delimited trailing context is not a requested attribute.
    body = re.sub(rf",\s*(?:{_PREP}|as of)\s+[^;]+$", "", body, flags=re.I)
    # Numbered or bulleted requests have explicit typography.
    markers = list(re.finditer(r"(?:^|\s)(?:\([1-9]\)|[1-9][.)]|[•▪])\s+", body))
    if len(markers) >= 2:
        chunks = [body[m.end():markers[i+1].start() if i+1 < len(markers) else len(body)]
                  for i, m in enumerate(markers)]
        return [span for span in (_span(c) for c in chunks) if span]
    # Shared ordinal head, e.g. "the first and second readings".
    ordinal = re.search(rf"\b({_ORD})\s+and\s+({_ORD})\s+({_WORD}(?:\s+{_WORD})*)", body, re.I)
    if ordinal:
        tail = re.split(rf"\s+(?:{_PREP})\s+", ordinal.group(3), maxsplit=1, flags=re.I)[0]
        return [ordinal.group(1) + " " + tail, ordinal.group(2) + " " + tail]
    joins = list(_JOIN.finditer(body))
    if len(joins) > 1:
        chunks = []
        start = 0
        for j in joins:
            chunks.append(body[start:j.start()])
            start = j.end()
        chunks.append(body[start:])
        if all(re.match(rf"^(?:{_DET}|{_WH})\s+", c.strip(), re.I) for c in chunks[1:]):
            return [span for span in (_span(c) for c in chunks) if span]
    if len(joins) == 1:
        j = joins[0]
        left, right = body[:j.start()], body[j.end():]
        if _parallel(left, right, j.group(), body):
            return [span for span in (_span(left), _span(right)) if span]
    span = _span(body)
    return [span] if span else []
