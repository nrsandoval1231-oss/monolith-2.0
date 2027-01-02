"""Conservative grammatical decomposition of coordinated requests."""
import re

_WH = r"who|what|when|where|which|why|how"
_COMMAND = r"give|list|name|identify|provide|describe|explain|compare|show|tell|report"
_DET = r"the|a|an|its|their|his|her|each"
_AUX = r"is|are|was|were|did|do|does|has|have|had"
_JOIN = re.compile(r"\s+(?:and|or)\s+|\s*;\s*", re.I)


def _clean(s):
    return s.strip(" \t\r\n?.!,")


def _start(s):
    return re.match(rf"^(?:please\s+)?(?:{_WH}|{_COMMAND})\b", s, re.I)


def _trim_context(s):
    # A comma-delimited introductory adjunct applies to the whole request.
    m = re.match(r"^(?:for|in|on|at|during|regarding|about|as of)\s+[^,]+,\s*(.+)$", s, re.I)
    if m and _start(m.group(1)):
        s = m.group(1)
    return re.sub(r",\s*(?:for|in|on|at|during|regarding|as of)\s+[^,]+$", "", s, flags=re.I)


def _nominal_pair(left, right, whole):
    # Explicit determiners or possessives identify parallel noun phrases.
    if re.match(rf"^(?:{_DET})\s+[\w-]+", right, re.I):
        return bool(re.search(rf"\b(?:{_DET})\s+[\w-]+", left, re.I))
    # A possessive frame permits coordinated attribute nouns.
    if re.search(r"\b[\w-]+['’]s\s+[\w-]+", left, re.I):
        return bool(re.fullmatch(r"[\w-]+(?:\s+(?:of|for|in|on|at|with|during)\s+.+)?", right, re.I))
    # Plural copular frames permit bare coordinated noun heads.
    if re.match(rf"^(?:what|which)\s+(?:{_AUX})\s+", whole, re.I):
        a = re.findall(r"[\w-]+", left)
        b = re.findall(r"[\w-]+", right)
        return len(a) <= 5 and len(b) <= 4 and bool(b) and not re.search(
            r"\b(?:and|or|who|that|which|to)\b", right, re.I)
    return False


def parse_scopes(question):
    """Return requested phrases, retaining predicates and omitting shared adjuncts.

    Ambiguous coordination stays together. The result is a proposal for a reader
    and does not establish the number of facts in the evidence.
    """
    body = _trim_context(_clean(question))
    if not body:
        return []
    parts = []
    start = 0
    for join in _JOIN.finditer(body):
        left = _clean(body[start:join.start()])
        right = _clean(body[join.end():])
        next_clause = re.match(rf"^(?:please\s+)?(?:{_WH}|{_COMMAND})\b", right, re.I)
        if not left or not right:
            continue
        # A verb inside a noun complement is not necessarily a new request.
        split = bool(next_clause and (_start(right) or ";" in join.group()))
        if not split:
            split = _nominal_pair(left, right, body)
        if split:
            parts.append(left)
            start = join.end()
    if not parts:
        return [body]
    parts.append(_clean(body[start:]))
    return [p for p in parts if p]
