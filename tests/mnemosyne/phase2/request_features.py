"""Question-only heuristic for detecting two independently requested facts."""
import re

_WH = r"who|what|when|where|which|why|how"
_AUX = r"is|are|was|were|do|does|did|can|could|will|would|has|have|had|should"
_START = re.compile(rf"^(?:{_WH}|{_AUX})\s+\S", re.I)
_COORD = re.compile(rf"\s+(?:and|also)\s+(?=(?:{_WH})\s+|(?:{_AUX})\s+)", re.I)
_SCOPE = re.compile(r"^(?:for|regarding|concerning|about|in the case of)\s+[^,?]+,\s*", re.I)
# Attribute heads are deliberately limited to recognizable properties. An
# arbitrary coordinated noun can instead name a person, organization or object.
_HEAD = frozenset("""
address age amount author benefit budget capacity color colour cost date deadline
director duration email founder height length location name owner price purpose
place size status time title total type venue weight width year
""".split())
_RELATIONAL = re.compile(r"\b(?:between|among|versus|vs|with)\b", re.I)
_COPULA = re.compile(r"^what\s+(?:is|are|was|were)\s+(?:the\s+)?(.+?)\s+and\s+"
                      r"(?:the\s+)?(.+?)(?:\s+(?:of|for|in|on|at)\s+[^?]+)?\?$", re.I)
_PROMPT = re.compile(r"^(?:tell me|give me|provide|identify)\s+(?:the\s+)?"
                     r"(.+?)\s+and\s+(?:the\s+)?(.+?)"
                     r"(?:\s+(?:of|for|in|on|at)\s+[^?.]+)?[?.]?$", re.I)


def _head(phrase):
    words = phrase.split()
    if not words:
        return ""
    word = words[-1].casefold()
    return word[:-1] if word.endswith("s") and word[:-1] in _HEAD else word


def _attribute(phrase):
    words = phrase.split()
    # Modifiers can be multiword, but proper names and embedded clauses
    # are ambiguous. Keep them intact.
    return (1 <= len(words) <= 3 and all(w.islower() for w in words)
            and _head(phrase) in _HEAD
            and not _RELATIONAL.search(phrase))


def predict_pair(question: str) -> bool:
    """Return true for clear parallel requests, leaving ambiguous lists whole."""
    if not isinstance(question, str):
        return False
    body = question.strip()
    if re.search(r'["“”\[\]{}()`!;]|\?\S', body):
        return False
    body = _SCOPE.sub("", body, count=1)
    sentences = [s.strip() for s in re.split(r"(?<=\?)\s+", body)]
    if len(sentences) == 2 and all(_START.match(s) and s.endswith("?") for s in sentences):
        return True
    prompt = _PROMPT.match(body)
    if prompt:
        left, right = prompt.groups()
        return _attribute(left) and _attribute(right) and _head(left) != _head(right)
    if body.count("?") != 1 or not body.endswith("?") or not _START.match(body):
        return False
    cuts = list(_COORD.finditer(body))
    if len(cuts) == 1:
        first = body[:cuts[0].start()]
        second = body[cuts[0].end():]
        # Embedded questions and dependent pronouns cannot be safely separated.
        rest = first.split(maxsplit=1)[-1]
        dependent = re.match(rf"^(?:{_WH}|{_AUX})\s+(?:(?:{_AUX})\s+)?"
                             r"(?:it|they|he|she|this|that|these|those)\b", second, re.I)
        if not dependent and not re.search(rf"\b(?:{_WH})\s+", rest, re.I):
            return True
    # Shared subject and complement, e.g. "What are the cost and duration
    # of the repair?" Both coordinated heads must denote attributes.
    match = _COPULA.match(body)
    if match:
        left, right = match.groups()
        return (_attribute(left) and _attribute(right)
                and _head(left) != _head(right))
    return False
