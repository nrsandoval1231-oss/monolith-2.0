"""Conservative normalization of introductory request context.

Only full introductory sentences are recognized. The original question body
is retained verbatim, including its constraints and punctuation.
"""
import re

_QUESTION = re.compile(r"^(?:who|what|when|where|which|why|how|is|are|was|were|"
                       r"did|does|do|has|have|had|can|will|should)\b", re.I)
_COUNT = re.compile(r"^(?:I have|there are|here are|the following are)\s+"
                    r"(one|two|three|[123])\s+questions?[.]\s+(.+)$", re.I | re.S)
_FOLLOW = re.compile(r"^(one|two|three|[123])\s+questions?\s+follow[.]\s+(.+)$",
                     re.I | re.S)
_TOPIC = re.compile(
    r"^(?:the topic is|the discussion concerns|this discussion concerns|"
    r"the questions concern|these questions concern|the questions are about|"
    r"these questions are about|this discussion is about|the topic concerns)\s+"
    r"([^.!?;:\r\n]+)[.]\s+(.+)$", re.I | re.S)
_ABOUT = re.compile(r"^I have\s+(one|two|three|[123])\s+questions?\s+about\s+"
                    r"([^.!?;:\r\n]+)[.]\s+(.+)$", re.I | re.S)
_COUNT_VALUES = {"one": 1, "two": 2, "three": 3, "1": 1, "2": 2, "3": 3}


def _independent(body):
    """Recognize only complete standalone questions without list markers."""
    parts = re.split(r"(?<=\?)\s+", body.strip())
    return parts if parts and all(p.endswith("?") and p.count("?") == 1
                                  and _QUESTION.match(p) for p in parts) else []


def normalize_requests(question):
    """Move an explicit topic into the scope form accepted by the reader.

    Unknown introductions, numbered lists, count mismatches and ambiguous
    multi-sentence topics are left unchanged.
    """
    raw = question.strip()
    match = _COUNT.fullmatch(raw) or _FOLLOW.fullmatch(raw)
    if match:
        count, body = match.groups()
        parts = _independent(body)
        return body if len(parts) == _COUNT_VALUES[count.casefold()] else question

    match = _ABOUT.fullmatch(raw)
    if match:
        count, topic, body = match.groups()
        if len(_independent(body)) != _COUNT_VALUES[count.casefold()]:
            return question
    else:
        match = _TOPIC.fullmatch(raw)
        if not match:
            return question
        topic, body = match.groups()
        if not _independent(body):
            return question

    topic = topic.strip()
    # A comma or conjunction here may delimit a separate qualification.
    # Leave it intact in the original question until scope is unambiguous.
    if not topic or re.search(r"[,\n\r]|\b(?:because|although|unless|if)\b", topic, re.I):
        return question
    return "For " + topic + ", " + body