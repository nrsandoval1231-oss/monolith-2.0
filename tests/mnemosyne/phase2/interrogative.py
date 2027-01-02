"""Extract standalone interrogatives from transparent request preambles.

Unknown statements and qualifications remain unchanged. A topical noun
phrase is carried into the shared scope used by the alignment reader.
"""
import re

_WORD = re.compile(r"[\w]+(?:['’][\w]+)?", re.UNICODE)
_START = re.compile(r"^(?:who|what|when|where|which|why|how|is|are|was|were|"
                    r"did|does|do|has|have|had|can|will|should)\b", re.I)
_BOUNDARY = re.compile(r"(?<=[.!?:])\s+")
_META = set("question questions request requests query queries answer answers inquiry inquiries "
            "ask asking asked asks wonder wondering wondered want wanted need needed appreciate help "
            "know clarify clarification clarify clarifying understand understanding "
            "follow following follows pose posing posed present presenting "
            "have get make let allow permit begin beginning start starting "
            "address addresses addressed discuss discussing discussion "
            "i me my we us our you your these those this that the a an "
            "some any one two three four first second next another couple of "
            "few several to for with about regarding concerning on be is are "
            "am was were do does did would could please kindly here there it its "
            "now then and or as will may can should".split())
_SCOPE_HEAD = re.compile(
    r"^(?:(?:the|these|those|my|our|this|that)\s+)?"
    r"(?:questions?|requests?|quer(?:y|ies)|inquir(?:y|ies)|topic|discussion)\s+"
    r"(?:(?:is|are|was|were)\s+)?(?:about|regarding|concerning|on|concerns?|covers?)\s+"
    r"(.+?)[.!:]?$", re.I)
_SCOPE_AFTER = re.compile(
    r"^(?:I|we)\s+(?:(?:have|need|want|would like)\s+|(?:am|are)\s+asking\s+)"
    r"(?:(?:one|two|three|[123]|a couple of|some|a)\s+)?"
    r"(?:questions?|requests?|quer(?:y|ies)|inquir(?:y|ies))\s+"
    r"(?:about|regarding|concerning|on)\s+(.+?)[.!:]?$", re.I)
_PROTECTED = re.compile(r"\b(?:not|never|no|only|except|unless|if|without|before|after|"
                        r"since|until|during|between|first|second|third|last|earliest|latest|"
                        r"former|latter|at least|at most|rather|must|should|might|may|avoid|exclude|"
                        r"include|respectively)\b|\d|n['’]t\b", re.I)
_COUNT = re.compile(r"\b(one|two|three|[123])\s+questions?\b", re.I)
_COUNTS = {"one": 1, "two": 2, "three": 3, "1": 1, "2": 2, "3": 3}
_META_NOUN = re.compile(r"\b(?:questions?|requests?|quer(?:y|ies)|inquir(?:y|ies)|ask|asking|"
                        r"wonder|wondering|clarify|clarification)\b", re.I)


def _questions(text):
    parts = re.split(r"(?<=\?)\s+", text.strip())
    return parts if parts and all(_START.match(p) and p.endswith("?")
                                  and p.count("?") == 1 for p in parts) else []


def _topic(prefix):
    match = _SCOPE_HEAD.fullmatch(prefix) or _SCOPE_AFTER.fullmatch(prefix)
    if not match:
        match = re.fullmatch(r"(?:the|this|our|my)\s+(?:topic|subject)\s+"
                             r"(?:is|was)\s+(.+?)[.!:]?", prefix, re.I)
    if not match:
        return None
    value = match[1].strip().rstrip(".!:").strip()
    if not value or re.search(r"[,;:!?\r\n]|\b(?:if|unless|whether|because)\b", value, re.I):
        return None
    return value


def _shared_subject(parts):
    """Recover a single explicit subject only for a following singular pronoun."""
    if len(parts) != 2 or not re.search(r"\b(?:it|its)\b", parts[1], re.I):
        return None
    if re.search(r"\b(?:he|she|they|their|his|her|them)\b", parts[1], re.I):
        return None
    match = re.match(r"^(?i:who|what|when|where|why|how)\s+"
                     r"(?i:did|does|do|was|is|has|had|will|can)\s+"
                     r"([A-Z][\w-]*(?:\s+[A-Z][\w-]*)*)\s+[a-z]", parts[0])
    if not match:
        return None
    name = match[1]
    # A second proper name or coordination would leave the pronoun ambiguous.
    remainder = parts[0][match.end():]
    if re.search(r"\b[A-Z][a-z][\w-]*\b|\b(?:and|or)\b", remainder):
        return None
    return name


def extract_requests(question):
    """Remove a grammatical request preamble when its scope is explicit.

    The interrogatives themselves retain their original wording. Unknown
    qualifications, instructions and ambiguous references keep the input intact.
    """
    raw = question.strip()
    direct = _questions(raw)
    if direct:
        subject = _shared_subject(direct)
        return "For " + subject + ", " + raw if subject else question
    # Locate a complete interrogative after a sentence boundary or colon.
    for boundary in _BOUNDARY.finditer(raw):
        body = raw[boundary.end():]
        parts = _questions(body)
        if not parts:
            continue
        prefix = raw[:boundary.start()].strip()
        if not prefix:
            continue
        count = _COUNT.search(prefix)
        if count and _COUNTS[count[1].casefold()] != len(parts):
            continue
        topic = _topic(prefix)
        if topic is not None:
            return "For " + topic + ", " + body
        # A preamble can disappear only if every word belongs to a
        # metalinguistic request clause and no semantic constraint is present.
        words = [w.casefold() for w in _WORD.findall(prefix)]
        if (not _PROTECTED.search(prefix) and _META_NOUN.search(prefix)
                and words and all(w in _META for w in words)
                and not re.search(r"[,;!?\n\r]", prefix)):
            if re.search(r"\b(?:about|regarding|concerning|on|for|with)\s+\w", prefix, re.I):
                continue
            return body
    return question
