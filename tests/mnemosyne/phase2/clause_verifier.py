"""Verify literal claims against explicit, scoped and current identity declarations."""
import re

from proof_veto import _connected, _day, _literal, _names, _words

_REL = re.compile(
    r"\b(?:also known as|also called|also named|is called|aka|"
    r"alternate name for|another name for|names for the same|"
    r"same (?:project|facility|trial|program)|identity|identification|"
    r"identical|equivalent|goes by the name of|one project)\b", re.I)
_BAD = re.compile(
    r"\b(?:not|never|different|distinct|unrelated|withdrawn|withdrew|"
    r"withdrawal|retracted|revoked|invalidated|invalid|incorrect|mistaken|false|"
    r"denied|denies|disputed|uncertain|might|perhaps|possibly|alleged|speculated|"
    r"unconfirmed|unproven|cannot|isn't|wasn't|if|unless|assuming|provided|"
    r"conditional|may|could|would|rumou?red|allegedly|whether|hypothetical|when)\b", re.I)
_REPORT = re.compile(r"\b(?:claims?|claimed|said|says|believes?|believed|"
                     r"rumou?rs?|suggests?|suspected|supposed|reported)\b", re.I)


def _clauses(text):
    """Separate independent sentences and explicitly coordinated clauses.

    A leading conditional carries through its own sentence. A new independent
    sentence starts a new scope. Keep a trailing condition with its assertion.
    """
    sentences = re.split(r"(?<=[.!?])\s+|[;\n]+", text)
    for sentence in sentences:
        # A conjunction starts an independent clause only with its own subject.
        for part in re.split(
            r",\s+and\s+(?=(?:if|unless|when|the|a|an|it|there)\s+)", sentence, flags=re.I
        ):
            if part.strip():
                yield part.strip()


def _explicit(clause, pair):
    """Require the relation to connect the named entities themselves."""
    a, b = (re.escape(n) for n in sorted(pair))
    noun = r"(?:\s+(?:project|facility|trial|program|event|study|initiative|site))?"
    def entity(name):
        return rf"(?:the\s+)?{name}\b{noun}"
    first, second = entity(a), entity(b)
    link = (r"(?:is also known as|was also known as|is also called|is called|"
            r"also called|also named|is another name for|was another name for|"
            r"goes by the name of|is again confirmed to be|is confirmed to be|aka)")
    patterns = [
        rf"^{first}\s+{link}\s+{second}\b",
        rf"^{second}\s+{link}\s+{first}\b",
        rf"^{first}\s+and\s+{second}\s+(?:are the same|are names for the same|are one)\b",
        rf"^{second}\s+and\s+{first}\s+(?:are the same|are names for the same|are one)\b",
        rf"^(?:the\s+)?identity of\s+{first}\s+and\s+{second}\s+is confirmed again\b",
        rf"^(?:the\s+)?identity of\s+{second}\s+and\s+{first}\s+is confirmed again\b",
    ]
    cleaned = re.sub(r"^\s*Reinstatement:\s*", "", clause, flags=re.I)
    return any(re.search(p, cleaned, re.I) for p in patterns)


def _classify(clause, pair):
    words = _words(clause)
    if not pair <= words:
        return None
    if not _REL.search(clause) and not _BAD.search(clause):
        return None
    # A restoration may mention the earlier withdrawal in a separate clause.
    # Only recognize restoration when the identity assertion itself is explicit.
    if _BAD.search(clause) or _REPORT.search(clause) or re.search(r'["“”]', clause):
        return "negative"
    if _explicit(clause, pair):
        return "positive"
    return "unknown"


def _edge(source, lines, index):
    """Require a single explicit identity pair and reject conflicting dated claims."""
    candidates = []
    for clause in _clauses(source):
        names = _names(clause)
        if len(names) == 2:
            pair = frozenset(names)
            if _classify(clause, pair) == "positive":
                candidates.append(pair)
    if len(set(candidates)) != 1:
        return None
    pair = candidates[0]
    positive_day = _day(lines[index])
    for line in lines:
        for clause in _clauses(line["text"]):
            status = _classify(clause, pair)
            if status in ("negative", "unknown"):
                day = _day(line)
                if positive_day is None or day is None or positive_day <= day:
                    return None
    return pair


def validate_clauses(question, lines, result):
    """Check each proposed binding against literal facts and scoped identity edges."""
    if not result.get("answer"):
        return result

    def abstain():
        return {"answer": None, "evidence": [], "tokens": result.get("tokens", 0),
                "countTrace": result["countTrace"]}

    anchors = _names(question)
    evidence = result.get("evidence", [])
    if (not anchors or not evidence or len(set(evidence)) != len(evidence)
            or any(type(i) is not int or not 0 <= i < len(lines) for i in evidence)):
        return abstain()
    bindings = result.get("bindings")
    if bindings is None:
        bindings = [{"text": result["answer"], "evidence": evidence}]
    if not bindings or "; ".join(b.get("text", "") for b in bindings) != result["answer"]:
        return abstain()
    used = set()
    for binding in bindings:
        text, cited = binding.get("text", ""), binding.get("evidence", [])
        if (not text or not cited or len(set(cited)) != len(cited)
                or any(type(i) is not int or i not in evidence for i in cited)):
            return abstain()
        facts = {i for i in cited if _literal(text, lines[i]["text"])}
        if not facts:
            return abstain()
        edges = {}
        for i in cited:
            used.add(i)
            if i in facts:
                continue
            pair = _edge(lines[i]["text"], lines, i)
            if pair is None:
                return abstain()
            a, b = pair
            edges.setdefault(a, set()).add(b)
            edges.setdefault(b, set()).add(a)
        if not all(_connected(anchor, _words(text), edges) for anchor in anchors):
            return abstain()
        for a, neighbors in edges.items():
            for b in neighbors:
                reduced = {node: set(values) for node, values in edges.items()}
                reduced[a].discard(b)
                reduced[b].discard(a)
                if all(_connected(anchor, _words(text), reduced) for anchor in anchors):
                    return abstain()
    return result if used == set(evidence) else abstain()
