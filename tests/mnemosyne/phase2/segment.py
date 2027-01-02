"""Conservative, deterministic segmentation of explicitly independent questions."""

import re

from slot_split import slots

_START = re.compile(
    r"^(?:who|what|when|where|which|why|how|is|are|was|were|do|does|did|"
    r"can|could|will|would|has|have|had|should)\s+\S", re.I
)
_DEPENDENT = re.compile(
    r"^(?:who|what|when|where|which|why|how|is|are|was|were|do|does|did|"
    r"can|could|will|would|has|have|had|should)\s+"
    r"(?:(?:is|are|was|were|do|does|did|can|could|will|would|has|have|had|should)\s+)?"
    r"(?:it|they|he|she|this|that|these|those|its|their|his|her)\b", re.I
)
# Reject nested punctuation rather than guessing whether it ends a question.
_NESTED = re.compile(r'["“”\[\]{}()\x60]|(?<!\w)[\'‘’]|[\'‘’](?!\w)')
_ITEM = re.compile(r"^\s*(?:\d+[.)]|[-*•])\s+(.+?)\s*$")
_BOUNDARY = re.compile(r"(?<=\?)\s+")
_ABBREVIATION = re.compile(r"\b(?:[A-Za-z]\.|(?:Mr|Mrs|Ms|Dr|Prof|St|vs|etc)\.)\s*$", re.I)


def _independent(parts):
    return (len(parts) == 2 and all(_START.match(p) and p.endswith("?")
            and p.count("?") == 1 for p in parts)
            and not _DEPENDENT.match(parts[1])
            and not any(re.search(r"\b(?:and|or|also)\s+(?:who|what|when|where|which|why|how)\b",
                                  p, re.I) for p in parts))


def segment(question: str) -> list[str]:
    """Return two explicit standalone requests when safe, otherwise the original.

    A short colon-ended heading supplies context to both enumerated questions.
    Ambiguous punctuation and dependent pronouns remain with the original reader.
    """
    text = question.strip()
    punctuation = re.sub(r"(?m)^\s*\d+\)\s+", "", text)
    if not text or _NESTED.search(punctuation) or re.search(r"\?\S|\?\s*\?|\.{2,}|[!]", text):
        return [question]

    lines = [line.strip() for line in text.splitlines() if line.strip()]
    if len(lines) in (2, 3):
        heading = ""
        if len(lines) == 3 and lines[0].endswith(":"):
            heading = lines.pop(0)[:-1].strip()
            if not heading or "?" in heading or len(heading) > 120:
                return [question]
        items = [_ITEM.match(line) for line in lines]
        if all(items):
            parts = [item.group(1).strip() for item in items]
            if _independent(parts) and not _DEPENDENT.match(parts[0]):
                return [f"Regarding {heading}, {p}" if heading else p for p in parts]

    existing = slots(text)
    if len(existing) == 2:
        return existing

    # Permit arbitrary complete introductory sentences before the two requests.
    # A topic heading is handled above; abbreviations are not sentence boundaries.
    body = text
    while not _START.match(body):
        match = re.match(r"^([^?!.:\n]+)\.\s+", body)
        if not match or _ABBREVIATION.search(match.group(1) + "."):
            break
        body = body[match.end():]
    parts = _BOUNDARY.split(body)
    if _independent(parts):
        # Delegate shared-scope handling to the existing conservative splitter.
        existing = slots(body)
        return existing if _independent(existing) else parts

    # Existing splitter handles scoped and explicit coordinated interrogatives.
    existing = slots(body)
    if len(existing) == 2:
        return existing
    return [question]
