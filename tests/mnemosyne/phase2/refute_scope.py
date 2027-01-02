"""Conservative discourse check for affirmative verblex results.

The lexical reader proposes citations. This check also considers sentences that
omit the requested name, including references to a preceding record or detail.
"""
import re

from slot_align import _requests
from verb_lex import _anchor, _terms, _mentions

_SENT = re.compile(r"(?<=[.!?])\s+")
_SIGNAL = re.compile(
    r"\b(?:another|other|second|different|alternative|conflicting|conflict|"
    r"record|records|report|reports|source|sources|entry|entries|account|accounts|"
    r"register|ledger|correction|corrected|instead|actually|denied|denies|deny|"
    r"false|incorrect|wrong|disputed|uncertain|unclear|unknown|unconfirmed|"
    r"perhaps|possibly|allegedly|reportedly|might|may|could|would|if|"
    r"not|never|no|rather|either|or|claim|claims|claimed|"
    r"cannot|unsure|unverified|estimate|estimated|apparently)\b|n['’]t\b", re.I)
_REFERENCE = re.compile(
    r"\b(?:it|its|this|that|these|those|they|their|the\s+(?:detail|value|figure|"
    r"statement|claim|report|record|identification|answer|number|name))\b", re.I)
_REPORT = re.compile(
    r"\b(?:lists?|listed|gives?|gave|states?|stated|says?|said|shows?|showed|"
    r"names?|named|identifies|identified|records?|recorded|confirms?|confirmed|"
    r"indicates?|indicated|reads?|reports?|reported|denies|denied)\b", re.I)
_CORROBORATE = re.compile(r"\b(?:also|likewise|same|confirms?|confirmed|corroborates?|corroborated)\b", re.I)
_NEGATIVE = re.compile(
    r"\b(?:denied|denies|deny|false|incorrect|wrong|disputed|uncertain|unclear|"
    r"unknown|unconfirmed|perhaps|possibly|allegedly|reportedly|might|may|could|"
    r"would|if|not|never|no|rather|either|or|cannot|unsure|unverified|estimated|"
    r"alternative|conflicting|instead|withdrawn|retracted)\b|n['’]t\b", re.I)
# Only explicit named subjects can establish that a correction concerns
# another object. Require the name to be the grammatical subject.
_SUBJECT = re.compile(
    r"^(?:(?i:correction|for the record)\s*:\s*)?(?:The\s+)?"
    r"([A-Z][a-z]+(?:\s+[A-Z][a-z]+)*)\s+"
    r"(?:was|were|is|are|has|had|did|does|received|opened|closed|"
    r"began|ended|cost|won|lost|wrote|built|designed|produced)\b")


def accepts(question, lines, result):
    """Accept only a grounded, unambiguous affirmative lexical proposal."""
    if not isinstance(question, str) or not isinstance(lines, (list, tuple)) or not isinstance(result, dict):
        return False
    bindings = result.get("bindings")
    if not result.get("answer") or not isinstance(bindings, list) or not bindings:
        return False
    # Recompute the proposal to bind the question, full input, order and citations.
    from verb_lex import read_pair
    proposal = read_pair(question, lines) if all(isinstance(x, dict) for x in lines) else None
    if not proposal or any(result.get(k) != proposal.get(k) for k in ("answer", "bindings", "evidence")):
        return False
    context, parts = _requests(question)
    parts = [piece for part in parts for piece in
             re.split(r"\s+and\s+(?=(?:who|what|where|when|which|how)\b)", part, flags=re.I)]
    if len(parts) != len(bindings):
        return False
    shared = _anchor(context, "") if context else ""
    requests = []
    for part, binding in zip(parts, bindings):
        name = _anchor(part, shared)
        if not name:
            return False
        shared = name
        # Words supplied by the answer beyond the requested subject/predicate.
        value = _terms(binding["text"]) - _terms(part) - _terms(name)
        if not value:
            return False
        requests.append((name, value, _terms(part) - _terms(name)))
    for line in lines:
        text = line.get("text", "")
        if not isinstance(text, str):
            return False
        for sentence in _SENT.split(text.strip()):
            if not sentence or any(sentence == b["text"] for b in bindings):
                continue
            for name, value, predicate in requests:
                if not (_SIGNAL.search(sentence) or _REFERENCE.search(sentence) or _REPORT.search(sentence) or predicate & _terms(sentence)):
                    continue
                subject = _SUBJECT.match(sentence)
                if subject and subject[1].casefold() not in {"it", "this", "that", "they", "he", "she"} and not (_terms(subject[1]) & value) and not _mentions(subject[1], name) and not _mentions(name, subject[1]):
                    # Pronouns or references can still tie an explicit subject to the claim.
                    if not _REFERENCE.search(sentence[subject.end():]) and not _mentions(sentence, name) and not (predicate & _terms(sentence)):
                        continue
                # An affirmative repetition of the actual value is corroboration
                # only when it contains no qualification or competing alternative.
                if (_CORROBORATE.search(sentence) and not _NEGATIVE.search(sentence)
                        and _REPORT.search(sentence) and _terms(sentence[list(_REPORT.finditer(sentence))[-1].end():]) == value):
                    continue
                return False
    return True




