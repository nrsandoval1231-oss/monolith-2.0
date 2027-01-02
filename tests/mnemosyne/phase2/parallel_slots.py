"""Conservative decomposition of parallel noun phrases and commands."""
import re

from role_assignment import requests as _existing_requests

_COMMAND = r"(?:please\s+)?(?:list|describe|identify|explain|tell me|give me|show me)"
_ASK = rf"(?:{_COMMAND}|who|what|when|where|which|why|how)"
_DET = r"(?:the|its|their|his|her|a|an|each|this|that)"
_PREP = r"(?:of|for|in|on|at|from|with|by|about|during|under|over)"
_LEAD_SCOPE = re.compile(
    rf"^(?P<scope>(?:in|on|at|during|for|regarding|concerning|about)\s+.+?,\s*)"
    rf"(?={_ASK}\b)", re.I)
_END_SCOPE = re.compile(
    r"(?P<scope>,\s*(?:as of|in|on|during|for|through|since|before|after)\s+[^;?!]+?)"
    r"(?P<punct>[?.!]?)$", re.I)
_NOUN_LEAD = re.compile(
    rf"^(?P<lead>(?:what|which)\s+(?:are|were|is|was)\s+|{_COMMAND}\s+)"
    rf"(?P<first>.+)$", re.I)
_JOIN = re.compile(r"\s+and\s+", re.I)


def _clean_phrase(s):
    return re.findall(r"[\w'-]+", s)


def _has_prep(s):
    return bool(re.search(rf"\s+{_PREP}\s+", s, re.I))


def _split_nouns(body):
    m = _NOUN_LEAD.match(body.rstrip("?.!"))
    if not m:
        return None
    lead, phrase = m.group("lead", "first")
    joins = list(_JOIN.finditer(phrase))
    if len(joins) != 1:
        return None
    j = joins[0]
    left, right = phrase[:j.start()].strip(), phrase[j.end():].strip()
    if not left or not right:
        return None
    ldet = re.match(rf"^({_DET})\s+", left, re.I)
    rdet = re.match(rf"^({_DET})\s+", right, re.I)
    # A preposition on the right can supply a shared complement when the
    # left side is a simple noun phrase. Nested complements stay intact.
    tail = ""
    prep = re.search(rf"\s+{_PREP}\s+", right, re.I)
    if prep and not _has_prep(left):
        tail, right = right[prep.start():], right[:prep.start()]
    elif _has_prep(left):
        # Both conjuncts need their own complements to be independent.
        if not rdet or not prep:
            return None
    lw = _clean_phrase(left)
    rw = _clean_phrase(right)
    if not lw or not rw:
        return None
    if not rdet:
        # Bare conjuncts require parallel length and plural question syntax.
        # A compound such as "research and development budget" is uneven.
        if not re.match(r"^(?:what|which)\s+(?:are|were)\b", lead, re.I):
            return None
        bare_left = lw[1:] if ldet else lw
        if not bare_left or len(bare_left) != len(rw) or len(rw) > 3:
            return None
        if ldet:
            right = ldet.group(1) + " " + right
    elif not ldet:
        return None
    ending = "?" if re.match(r"^(?:what|which)\b", lead, re.I) else "."
    return [lead + left + tail + ending, lead + right + tail + ending]


def requests(question: str) -> list[str]:
    """Split only explicit parallel requests, retaining shared scope."""
    body = question.strip()
    prefix = suffix = ""
    m = _LEAD_SCOPE.match(body)
    if m:
        prefix, body = m.group("scope"), body[m.end():]
    m = _END_SCOPE.search(body)
    if m:
        suffix, body = m.group("scope"), body[:m.start()]
    # Shared comma scope is restored after each command or question.
    parts = [p.strip() for p in body.split(";")]
    if len(parts) == 2 and all(re.match(rf"^{_ASK}\b", p, re.I) for p in parts):
        return [prefix + p.rstrip("?.!") + suffix + ("?" if re.match(
            r"^(?:who|what|when|where|which|why|how)\b", p, re.I) else ".") for p in parts]
    parts = re.split(rf"\s+and\s+(?={_COMMAND}\b)", body, flags=re.I)
    if len(parts) == 2 and all(re.match(rf"^{_COMMAND}\b", p, re.I) for p in parts):
        return [prefix + p.rstrip("?.!") + suffix + "." for p in parts]
    parts = _split_nouns(body)
    if parts:
        return [prefix + p.rstrip("?.!") + suffix + p[-1] for p in parts]
    # Keep the existing parser's explicit interrogative handling.
    parts = _existing_requests(body)
    if len(parts) == 2:
        return [prefix + p.rstrip("?.!") + suffix + (p[-1] if p[-1] in "?.!" else "")
                for p in parts]
    return [question]
