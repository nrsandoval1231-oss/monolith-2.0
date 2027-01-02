"""Conservative conflict veto for lexically aligned extractive assignments."""
import re

from slot_align import _requests, _subjects, _words, _stem, _WORD

_ADVERSE = re.compile(
    r"\b(?:not|never|false|incorrect|retracted|withdrawn|rescinded|revoked|"
    r"disputed|unconfirmed|uncertain|unknown|conditional|unless|if|might|may|"
    r"possibly|allegedly|superseded|outdated|incorrectly)\b|n['’]t\b", re.I)
_REFERENCE = re.compile(
    r"^(?:this|that|the (?:earlier|previous|preceding|original))\s+"
    r"(?:claim|figure|estimate|value|statement|identification|assignment|answer|"
    r"report|number|assertion)\b", re.I)


def _sentences(text):
    return [s.strip() for s in re.split(r"(?<=[.!?])\s+", text.strip()) if s.strip()]


def _canonical(text):
    return " ".join(text.casefold().split()).rstrip(".!?")


def _literal_names(text):
    return {re.sub(r"['’]s$", "", w.casefold()) for w in _WORD.findall(text)}


def _relation_position(text, relations, subjects):
    words = [_stem(w) for w in _WORD.findall(text)]
    ri = next((i for i, w in enumerate(words) if w in relations), None)
    si = next((i for i, w in enumerate(words) if w in subjects), None)
    if ri is None or si is None:
        return None
    return si < ri


def guard_assignment(question, lines, proposal):
    """Return the unchanged proposal or abstain, retaining the original trace.

    Only exact lexical relation matches are compared. This veto cannot establish
    semantic entailment or resolve conflicting claims by recency.
    """
    if not proposal.get("answer"):
        return proposal

    def abstain():
        return {"answer": None, "evidence": [], "tokens": proposal.get("tokens", 0),
                "countTrace": proposal["countTrace"]}

    context, parts = _requests(question)
    bindings = proposal.get("bindings", [])
    evidence = proposal.get("evidence", [])
    if (not 1 <= len(parts) <= 2 or len(bindings) != len(parts)
            or not evidence or len(set(evidence)) != len(evidence)
            or any(type(i) is not int or not 0 <= i < len(lines) for i in evidence)
            or "; ".join(b.get("text", "") for b in bindings) != proposal["answer"]):
        return abstain()
    used = set()
    for part, binding in zip(parts, bindings):
        cited = binding.get("evidence", [])
        text = binding.get("text", "")
        if (len(cited) != 1 or type(cited[0]) is not int or cited[0] not in evidence or not text
                or not any(_canonical(text) == _canonical(s)
                           for s in _sentences(lines[cited[0]].get("text", "")))
                or _ADVERSE.search(text)):
            return abstain()
        used.add(cited[0])
        names = _subjects(context, part)
        subjects = {_stem(w) for w in names} or set(_words(context))
        relations = set(_words(part)) - subjects - set(_words(context))
        relations &= set(_words(text))
        context_words = set(_words(context))
        if (not subjects or not relations or not names <= _literal_names(text)
                or not context_words <= set(_words(text))):
            return abstain()
        position = _relation_position(text, relations, subjects)
        if position is None:
            return abstain()
        baseline = set(_words(text)) - subjects - relations - set(_words(context))
        for line in lines:
            source = line.get("text", "")
            if not isinstance(source, str):
                continue
            local = False
            for sentence in _sentences(source):
                if _REFERENCE.match(sentence):
                    if local and _ADVERSE.search(sentence):
                        return abstain()
                    continue
                words = set(_words(sentence))
                same_subject = ((names <= _literal_names(sentence) if names else subjects <= words)
                                and context_words <= words)
                local = same_subject and bool(relations & words)
                if not local or _canonical(sentence) == _canonical(text):
                    continue
                if _ADVERSE.search(sentence):
                    return abstain()
                other_position = _relation_position(sentence, relations, subjects)
                if other_position is not None and other_position != position:
                    return abstain()
                other = words - subjects - relations - set(_words(context))
                if other != baseline:
                    return abstain()
    return proposal if used == set(evidence) else abstain()
