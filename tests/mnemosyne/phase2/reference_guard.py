"""Check same-turn references that qualify a cited identity assertion."""
import re

from clause_verifier import _classify, _clauses, _explicit
from proof_veto import _connected, _day, _literal, _names, _words

_REFERENCE = re.compile(
    r"^(?:this|that|the (?:earlier|previous|preceding|same))\s+"
    r"(?:identification|identity claim|identity assertion|alias|link|equivalence|assertion|claim)"
    r"\b", re.I)
_ADVERSE = re.compile(
    r"\b(?:conditional|conditioned|contingent|depends|unless|if|uncertain|unclear|"
    r"unconfirmed|unproven|unverified|withdrawn|retracted|revoked|rescinded|"
    r"invalid|false|incorrect|denied|disputed|doubtful|tentative|alleged|"
    r"not|never|might|may|could|would)\b", re.I)
_RESTORED = re.compile(
    r"\b(?:confirmed again|reaffirmed|reinstated|restored|confirmed after review)\b", re.I)


def _reference_state(text, pair):
    """Track only qualifications attached to the identity in this source unit."""
    state = None
    in_scope = False
    for clause in _clauses(text):
        if _explicit(clause, pair):
            in_scope = True
            state = "adverse" if _ADVERSE.search(clause) else "active"
            continue
        if _classify(clause, pair) == "negative":
            state = "adverse"
            in_scope = True
            continue
        reference = _REFERENCE.match(clause)
        names = _names(clause[reference.end():] if reference else clause)
        # An explicit reference to another identity ends the local scope.
        if names and not names <= pair:
            in_scope = False
        if in_scope and reference:
            if _ADVERSE.search(clause):
                state = "adverse"
            elif _RESTORED.search(clause):
                state = "active"
    return state


def validate_reference(question, lines, proposal):
    """Retain a proposal only when its identity links survive local references."""
    if not proposal.get("answer"):
        return proposal

    def abstain():
        return {"answer": None, "evidence": [], "tokens": proposal.get("tokens", 0),
                "countTrace": proposal["countTrace"]}

    anchors = _names(question)
    evidence = proposal.get("evidence", [])
    if (not anchors or not evidence or any(type(i) is not int or not 0 <= i < len(lines)
                                           for i in evidence) or len(set(evidence)) != len(evidence)):
        return abstain()
    bindings = proposal.get("bindings")
    if bindings is None:
        bindings = [{"text": proposal["answer"], "evidence": evidence}]
    if not bindings or "; ".join(b.get("text", "") for b in bindings) != proposal["answer"]:
        return abstain()
    used = set()
    for binding in bindings:
        text, cited = binding.get("text", ""), binding.get("evidence", [])
        if (not text or not cited or any(type(i) is not int or i not in evidence for i in cited)
                or len(set(cited)) != len(cited)):
            return abstain()
        facts = {i for i in cited if _literal(text, lines[i]["text"])}
        if not facts:
            return abstain()
        edges = {}
        links = []
        for index in cited:
            used.add(index)
            if index in facts:
                continue
            source = lines[index]["text"]
            pairs = {frozenset(_names(clause)) for clause in _clauses(source)
                     if len(_names(clause)) == 2 and _explicit(clause, _names(clause))
                     and _names(clause) & (anchors | _names(text))}
            if len(pairs) != 1:
                return abstain()
            pair = next(iter(pairs))
            if _reference_state(source, pair) != "active":
                return abstain()
            if not any(_classify(c, pair) == "positive" for c in _clauses(source)):
                return abstain()
            cited_day = _day(lines[index])
            for other_index, other in enumerate(lines):
                named_adverse = any(_classify(c, pair) in ("negative", "unknown")
                                    for c in _clauses(other["text"]))
                if other_index == index or not (
                    named_adverse or _reference_state(other["text"], pair) == "adverse"
                ):
                    continue
                other_day = _day(other)
                if cited_day is None or other_day is None or cited_day <= other_day:
                    return abstain()
            a, b = pair
            edges.setdefault(a, set()).add(b)
            edges.setdefault(b, set()).add(a)
            links.append((a, b))
        if not all(_connected(anchor, _words(text), edges) for anchor in anchors):
            return abstain()
        for a, b in links:
            reduced = {node: set(values) for node, values in edges.items()}
            reduced[a].discard(b)
            reduced[b].discard(a)
            if all(_connected(anchor, _words(text), reduced) for anchor in anchors):
                return abstain()
    return proposal if used == set(evidence) else abstain()
