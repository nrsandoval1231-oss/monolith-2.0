"""Conservative splitting of independently stated question sentences."""

import re

from decompose import clauses


_START = re.compile(r"^(?:who|what|when|where|which|why|how|is|are|was|were|"
                    r"do|does|did|can|could|will|would|has|have|had|should)\b\s+\S", re.I)
_SCOPE = re.compile(r"^((?:for|regarding|concerning|about|in the case of)\s+[^,?.!]+,\s+)", re.I)
_SCOPE_SENTENCE = re.compile(r"^((?:regarding|concerning|about)\s+[^?.!]+)\.\s+", re.I)
_PREAMBLE = re.compile(r"^(?:please answer (?:these|the following) questions|"
                       r"i have (?:two|a couple of) questions|"
                       r"please help me with (?:these|the following) questions)\.\s+", re.I)
_DEPENDENT = re.compile(r"^(?:who|what|when|where|which|why|how|is|are|was|were|"
                        r"do|does|did|can|could|will|would|has|have|had|should)\s+"
                        r"(?:(?:is|are|was|were|do|does|did|can|could|will|would|has|have|had|should)\s+)?"
                        r"(?:it|they|he|she|this|that|these|those|its|their|his|her)\b", re.I)


def slots(question):
    """Return two scoped independent sentences, or the unchanged question.

    Coordinated clauses and uncertain syntax are left for the existing clause reader.
    """
    original = question
    text = question.strip()
    preamble = _PREAMBLE.match(text)
    if preamble:
        text = text[preamble.end():]
    scope = ""
    match = _SCOPE_SENTENCE.match(text)
    if match:
        scope = match.group(1) + ", "
        text = text[match.end():]
    else:
        match = _SCOPE.match(text)
        if match:
            scope = match.group(1)
            text = text[match.end():]

    # Quoted text, nested punctuation and abbreviations can obscure boundaries.
    if re.search(r'["“”\[\]{}()!]|\?\S|\.{2,}', text):
        return [original]
    if "?" not in text[:-1] and text.endswith("?") and "." not in text:
        first = re.split(r"\s+(?:and|also)\s+(?=(?:who|what|when|where|which|why|how)\b)",
                         text, maxsplit=1, flags=re.I)[0]
        if len(re.findall(r"\b(?:who|what|when|where|which|why|how)\b", first, re.I)) > 1:
            return [original]
        coordinated = clauses(scope + text)
        return coordinated if coordinated else [original]
    parts = re.findall(r"[^?]+\?", text)
    if len(parts) != 2 or "".join(parts).strip() != text:
        return [original]
    parts = [part.strip() for part in parts]
    if not all(_START.match(part) for part in parts):
        return [original]
    if not scope and _DEPENDENT.match(parts[1]):
        return [original]
    # A conjunction or embedded question in either sentence needs the original reader.
    if any(re.search(r"\b(?:and|or|also)\s+(?:who|what|when|where|which|why|how)\b", p, re.I)
           for p in parts):
        return [original]
    return [scope + part for part in parts]
