"""Conservative temporal role checks for synthetic claim evaluation."""
import re

_YEAR = r"(?<!\d)(?:1\d{3}|2\d{3})(?!\d)"
_YEARS = re.compile(_YEAR)
# Dates occur after temporal prepositions, as introductory modifiers, or
# at the start of a clause. Avoid treating arbitrary numeric values as years.
_EVENT_DATE = re.compile(
    rf"\b(?:in|on|during|for|from|of)\s+({_YEAR})\b"
    rf"|(?:^|[.!?;,]\s*|\b(?:the|a|an)\s+)({_YEAR})\b(?=\s+[A-Za-z])",
    re.I,
)
# A date directly modifying a document, or its publication, belongs to
# the source rather than to the event described by that source.
_DOC = r"(?:report|edition|version|publication|bulletin|memo|document|record|survey|review|statement|article|release)"
_DOC_DATE = re.compile(
    rf"\b{_YEAR}\s+(?:[\w-]+\s+){{0,2}}{_DOC}\b"
    rf"|\b{_DOC}\s*\(?\s*(?:dated|of|for|from|in)\s+{_YEAR}\b\)?"
    rf"|\b{_DOC}\s+(?:(?:was|is|were|has been)\s+)?"
    rf"(?:published|issued|released|written|dated)\s+(?:in|on)\s+{_YEAR}\b",
    re.I,
)
_UNCERTAIN = re.compile(
    r"\b(?:before|after|between|since|until|around|approximately|about|circa|"
    r"through|or|either|possibly|perhaps|estimated|roughly|early|late)\b"
    r"|\d\s*[-–—/]\s*\d", re.I
)
_METADATA_QUESTION = re.compile(
    rf"\b{_DOC}\b[^?]*\b(?:publish(?:ed|ing)?|issu(?:ed|ing)|dated|released|written)\b"
    rf"|\b(?:publish(?:ed|ing)?|issu(?:ed|ing)|dated|released|written)\b[^?]*\b{_DOC}\b",
    re.I,
)
_STOP = set("the a an in on at of for from by to was were is are did does do "
            "what which when who how that this it its and as according report "
            "reported reports reporting published publish publication edition "
            "version document dated recorded wrote written bulletin memo survey "
            "review statement article release issued released".split())


def event_years(text: str) -> set[str]:
    """Return years attached to assertions, excluding clearly dated documents."""
    clean = _DOC_DATE.sub(" ", text)
    return {year for match in _EVENT_DATE.finditer(clean) for year in match.groups() if year}


def _terms(text: str) -> set[str]:
    return {w for w in re.findall(r"[a-z]+", text.casefold()) if w not in _STOP}


def conflicts(question: str, claim: str) -> bool:
    """Veto only a clear date mismatch in a related assertion."""
    if _UNCERTAIN.search(question) or _UNCERTAIN.search(claim):
        return False
    if _METADATA_QUESTION.search(question):
        # Metadata questions compare explicitly dated source statements.
        requested = set(_YEARS.findall(question))
        observed = {y for m in _DOC_DATE.finditer(claim) for y in _YEARS.findall(m.group())}
    else:
        requested = event_years(question)
        observed = event_years(claim)
    if len(requested) != 1 or len(observed) != 1 or requested == observed:
        return False
    # Require lexical grounding beyond the date and grammatical scaffolding.
    if _METADATA_QUESTION.search(question) and re.search(rf"\b{_DOC}\b", question, re.I) and re.search(rf"\b{_DOC}\b", claim, re.I):
        return bool(set(re.findall(_DOC, question.casefold())) & set(re.findall(_DOC, claim.casefold())))
    return len(_terms(question) & _terms(claim)) >= 2


