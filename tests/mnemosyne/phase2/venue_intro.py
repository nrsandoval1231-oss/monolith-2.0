"""Remove narrowly recognized standalone, nonsemantic question preambles."""
import re

_BOUNDARY = re.compile(r"(?<=[.!?])\s+")
_WH = re.compile(r"^(?:who|whom|what|when|where|which|why|how)\b", re.I)
_SCOPED = re.compile(r"^(?:for|in|on|at|during|regarding|about|as of|before|after|"
                     r"under|if|unless|given)\b[^.!?]*?,\s*", re.I)
_COURTESY = re.compile(r"^(?:please|thanks|thank you|i have a question|please answer)[.!]$", re.I)
_REQUEST = re.compile(
    r"^(?:(?:please\s+)?(?:answer|respond to|address)|"
    r"(?:can|could|would) you (?:please )?(?:answer|respond to|address))\s+"
    r"(?:(?:the|this|the following|the next)\s+)?questions?[.!?]$", re.I)
_FORMAT = re.compile(
    r"^(?:please\s+)?(?:answer|respond|reply)\s+"
    r"(?:briefly|concisely|in brief|in (?:json|plain text|bullet points|a list|"
    r"one sentence|a single sentence|one paragraph)|with (?:a brief|a concise) answer)[.!]$|"
    r"^(?:please\s+)?(?:use (?:bullet points|plain text|json)|"
    r"(?:give|provide) (?:a |an )?(?:brief|concise) answer)[.!]$", re.I)


def strip_intro(question: str) -> str:
    """Strip only complete recognized leading sentences before a wh-question.

    Unknown instructions and all text following the first substantive sentence
    are retained verbatim. If no explicit question follows, return the input.
    """
    rest = question.strip()
    removed = False
    while rest:
        pieces = _BOUNDARY.split(rest, maxsplit=1)
        if len(pieces) != 2:
            break
        first, tail = pieces
        if not any(p.fullmatch(first) for p in (_COURTESY, _REQUEST, _FORMAT)):
            break
        removed = True
        rest = tail.lstrip()
    scope = _SCOPED.match(rest)
    interrogative = rest[scope.end():] if scope else rest
    return rest if removed and _WH.match(interrogative) else question
