"""Conservative query-scoped graph of explicit, dated relational assertions.

Only explicit noun-phrase relations are traversed. Each edge retains its source
and polarity. Unknown or conflicting current values produce an abstention.
"""
from dataclasses import dataclass
import re

from grounded import result

UNCERTAIN = re.compile(r"\b(?:maybe|perhaps|might|possibly|unsure|uncertain|unknown|unclear|not sure|don't know|cannot confirm|unconfirmed|tentative|probably)\b", re.I)
REVISION = re.compile(r"\b(?:now|currently|current|correction|corrected|updated|replaced|instead|changed|no longer|actually)\b", re.I)


def norm(s):
    return re.sub(r"\s+", " ", re.sub(r"^(?:the|a|an)\s+", "", s.strip(), flags=re.I)).casefold().strip(" .?!,")


@dataclass(frozen=True)
class Edge:
    entity: str
    relation: str
    value: str
    display: str
    source: int
    date: str
    polarity: int
    revision: bool


def _clean(s):
    return re.sub(r"^(?:correction|update|actually|currently|now)\b\s*[:,]?\s*", "", s.strip(), flags=re.I).strip(" .!?")


def _relation(s):
    return norm(re.sub(r"\b(?:current|previous|former|new)\s+", "", s, flags=re.I))


def _edges(line, i):
    raw = line["text"]
    for sentence in re.split(r"[;\n]|(?<=[.!?])\s+(?=[A-Z])", raw):
        s = _clean(sentence)
        # Possessive and of-constructions describe a single-valued slot.
        m = re.fullmatch(r"(.+?)[’']s\s+(.+?)\s+(?:is|was|will be|has been|became)\s+(.+)", s, re.I)
        if m:
            entity, relation, value = m.groups()
        else:
            m = re.fullmatch(r"(?:the\s+)?(.+?)\s+of\s+(.+?)\s+(?:is|was|will be|has been|became)\s+(.+)", s, re.I)
            if not m:
                continue
            relation, entity, value = m.groups()
        # A former value alone cannot establish the current value.
        polarity = 0 if UNCERTAIN.search(s) else 1
        if re.search(r"\b(?:former|previous|formerly|used to be)\b", s, re.I):
            polarity = 0
        neg = re.match(r"(?:not|no longer)\s+(.+)", value, re.I)
        if neg:
            value = neg.group(1)
            if polarity != 0:
                polarity = -1
        value = re.sub(r"^(?:now|currently|actually)\s+", "", value, flags=re.I)
        # Explicit contrast provides a positive assertion and a denial.
        contrast = re.split(r",?\s+(?:rather than|instead of|not)\s+", value, maxsplit=1, flags=re.I)
        value = contrast[0].strip(" ,.")
        if not norm(entity) or not _relation(relation) or not norm(value):
            continue
        base = (norm(entity), _relation(relation))
        yield Edge(*base, norm(value), value, i, str(line["date"]), polarity, bool(REVISION.search(sentence) or len(contrast) == 2))
        if len(contrast) == 2:
            yield Edge(*base, norm(contrast[1]), contrast[1], i, str(line["date"]), -1, True)


def _path(phrase):
    phrase = phrase.strip(" ?.! ")
    parts = re.split(r"[’']s\s+", phrase, flags=re.I)
    if len(parts) > 1:
        return norm(parts[0]), [_relation(p) for p in parts[1:]]
    parts = re.split(r"\s+of\s+", phrase, flags=re.I)
    if len(parts) > 1:
        return norm(parts[-1]), [_relation(p) for p in reversed(parts[:-1])]
    return None


def _slot(edges):
    """Resolve the latest explicit assertion, retaining evidence for its value."""
    ordered = sorted(edges, key=lambda e: (e.date, e.source))
    values = {}
    unresolved = False
    last_revision_source = None
    for edge in ordered:
        if edge.revision and edge.source != last_revision_source:
            last_revision_source = edge.source
            values.clear()
            unresolved = False
        if edge.polarity == 0:
            unresolved = True
        elif edge.polarity < 0:
            values.pop(edge.value, None)
        else:
            values[edge.value] = edge
    if unresolved or len(values) != 1:
        return None
    return next(iter(values.values()))



def _verb_forms(verb):
    if verb.endswith("ies"):
        return {verb, verb[:-3] + "y"}
    if verb.endswith("s") and not verb.endswith("ss"):
        forms = {verb, verb[:-1]}
        if verb.endswith("es"):
            forms.add(verb[:-2])
        return forms
    return {verb}


def _active(question, lines, as_of):
    # Match the question's predicate literally, allowing its base inflection.
    m = re.fullmatch(r"who\s+([a-z]+)\s+(.+)", question, re.I)
    if not m:
        return None
    verb, target = m.groups()
    if verb.casefold() in {"is", "was", "are", "were", "did", "does", "will", "can"}:
        return None
    forms = "|".join(re.escape(v) for v in sorted(_verb_forms(verb.casefold()), key=len, reverse=True))
    pattern = re.compile(r"(.+?)\s+(?:" + forms + r")\s+(.+)", re.I)
    edges = []
    for i, line in enumerate(lines):
        if as_of and str(line["date"])[:10] > as_of:
            continue
        for sentence in re.split(r"[;\n]|(?<=[.!?])\s+(?=[A-Z])", line["text"]):
            match = pattern.fullmatch(_clean(sentence))
            if not match:
                continue
            subject, obj = match.groups()
            if norm(obj) != norm(target):
                continue
            polarity = 0 if UNCERTAIN.search(sentence) else 1
            negative = re.search(r"\s+(?:(?:does|did|do)\s+not|never|no longer)$", subject, re.I)
            if negative:
                subject = subject[:negative.start()].strip()
                polarity = -1
            else:
                subject = re.sub(r"\s+(?:now|currently|actually)$", "", subject, flags=re.I)
            edges.append(Edge(norm(target), verb.casefold(), norm(subject), subject,
                              i, str(line["date"]), polarity, bool(REVISION.search(sentence))))
    chosen = _slot(edges)
    return result(chosen.display, [chosen.source]) if chosen else result()

def timegraph(question, lines):
    """Return a grounded result for explicit relational questions, else None."""
    q = question.strip().rstrip("?.!")
    cutoff = re.search(r"\s+as of (\d{4}-\d{2}-\d{2})$", q, re.I)
    as_of = cutoff.group(1) if cutoff else None
    if cutoff:
        q = q[:cutoff.start()]
    m = re.fullmatch(r"(?:who|what)\s+(?:is|was|are|were)\s+(.+)", q, re.I)
    if not m:
        return _active(q, lines, as_of)
    path = _path(m.group(1))
    if not path:
        return None
    entity, relations = path
    if not entity or not all(relations):
        return result()
    graph = {}
    for i, line in enumerate(lines):
        if as_of and str(line["date"])[:10] > as_of:
            continue
        for edge in _edges(line, i):
            graph.setdefault((edge.entity, edge.relation), []).append(edge)
    evidence = []
    chosen = None
    for relation in relations:
        chosen = _slot(graph.get((entity, relation), []))
        if chosen is None:
            return result()
        evidence.append(chosen.source)
        entity = chosen.value
    return result(chosen.display, evidence)
