"""Conservative syntax diagnostic for coordinated fact requests."""
import re

# Common fact heads, grouped by meaning to avoid treating synonyms as two facts.
_HEAD_GROUPS = (
    "owner author lead manager contact approver sponsor responsible",
    "deadline due",
    "date day",
    "time timing",
    "schedule timetable",
    "location venue site address place",
    "cost budget price amount funding fee",
    "status state stage progress",
    "reason rationale cause explanation",
    "quantity count number size total",
    "duration length period",
    "name title label",
    "decision outcome result",
    "priority severity",
    "risk impact",
    "version revision",
)
_HEAD = {word: i for i, group in enumerate(_HEAD_GROUPS) for word in group.split()}
_START = re.compile(r"^\s*(?:what (?:are|is|were|was)|tell me|give me|list|provide|"
                    r"identify|show me)\s+(.+?)[?.!]?\s*$", re.I)
_SCOPE = re.compile(r"\s+(?:for|of|on|in|regarding|about|with|at|from)\s+", re.I)
_DETERMINER = re.compile(r"^(?:(?:the|its|their|a|an|current|original|latest)\s+)+", re.I)


def predicts_pair(question: str) -> bool:
    """Detect two distinct requested fact heads under a shared question scope."""
    if not isinstance(question, str) or re.search(r"[\n,;:()\[\]]", question):
        return False
    match = _START.match(question)
    if not match:
        return False
    body = match.group(1).rstrip("?.! ")
    if re.search(r"[?.!]", body):
        return False
    # Scope after the coordinated heads belongs to both requests.
    head_region = _SCOPE.split(body, maxsplit=1)[0]
    parts = re.split(r"\s+and\s+", head_region, flags=re.I)
    if len(parts) != 2:
        return False
    heads = []
    for part in parts:
        phrase = _DETERMINER.sub("", part.strip())
        words = re.findall(r"[A-Za-z]+", phrase.casefold())
        if not words or len(words) > 3 or words[-1] not in _HEAD:
            return False
        heads.append(_HEAD[words[-1]])
    return heads[0] != heads[1]
