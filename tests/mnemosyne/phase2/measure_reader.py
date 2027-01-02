"""Experimental count-evidence projection for explicit record questions.

Narrow mode recognizes recorded, logged, counted, tallied and direct numeric
observations. Broad mode additionally projects arbitrary predicates and is an
unsafe comparison candidate. Answers always use the original source text.
"""
import re

from answer_gap import _MODAL, _NUMBER
from calendar_projection import _project_sentence, read_calendar
from slot_align import _requests

_QUESTION = re.compile(r"^how\s+many\s+(.+?)\s+did\s+(.+?)\s+record\b(.*)$", re.I)
_NARROW = {"recorded", "logged", "counted", "tallied", "observed"}
_SENTENCES = re.compile(r"(?<=[.!?])\s+")
_DENIAL = re.compile(r"\b(?:if|unless|not|never|no|might|could|would|should|"
                     r"may|perhaps|estimated|estimate|allegedly|retracted|"
                     r"withdrawn|superseded|unconfirmed)\b|n['\u2019]t\b", re.I)


def _literal_phrase(s):
    return r"\s+".join(re.escape(w) for w in s.split())


def _subject(s):
    return re.sub(r"^(?:the|a|an)\s+", "", s.strip(), flags=re.I).casefold()


def _project_count(sentence, requests, broad):
    # Calendar projection is used for matching only. Source text remains
    # untouched and is restored after the frozen reader returns.
    normalized = _project_sentence(sentence, True, True)
    body = normalized.rstrip(".!?")
    for noun, actor in requests:
        # A denial may put auxiliaries before the predicate and therefore
        # fail the affirmative extraction pattern below. Never discard it
        # when another line could supply an affirmative count.
        subject_pattern = r"\b" + _literal_phrase(_subject(actor)) + r"\b"
        unit_pattern = r"\b" + _literal_phrase(noun) + r"\b"
        if (re.search(subject_pattern, body, re.I) and re.search(unit_pattern, body, re.I)
                and (_DENIAL.search(body) or _MODAL.search(body) or normalized.endswith("?"))):
            return None, True
        actor_pattern = r"(?:(?:the|a|an)\s+)?" + _literal_phrase(_subject(actor))
        noun_pattern = _literal_phrase(noun)
        pattern = (r"^(" + actor_pattern + r")\s+([a-z]+)\s+"
                   r"(?:(?:a\s+(?:total|count)\s+of|exactly)\s+)?"
                   r"(\w+)\s+(" + noun_pattern + r")(?=\s|$)(.*)$")
        match = re.match(pattern, body, re.I)
        if not match:
            continue
        subject, predicate, number, unit, suffix = match.groups()
        if not _NUMBER.fullmatch(number):
            continue
        if not broad and predicate.casefold() not in _NARROW:
            continue
        # Do not convert an arbitrary trailing clause into a scoped fact.
        if re.search(r"[,;:]|\b(?:and|but|or|if|unless|because|than)\b", suffix, re.I):
            continue
        if _DENIAL.search(body) or _MODAL.search(body) or normalized.endswith("?"):
            return None, True
        return f"{subject} recorded {number} {unit}{suffix}.", False
    return sentence, False


def read_measure(question, lines, *, broad=False):
    """Project count observations into record statements for calendar alignment."""
    context, parts = _requests(question)
    requests = []
    for part in parts:
        m = _QUESTION.match(part)
        if m:
            requests.append((m[1].strip(), m[2].strip()))
    if not requests:
        return read_calendar(question, lines)
    trace = {"count": max(1, min(3, len(parts))), "tokens": 0, "invalid": False}
    empty = {"answer": None, "evidence": [], "tokens": 0, "countTrace": trace}
    projected, originals = [], {}
    try:
        for i, line in enumerate(lines):
            text = line.get("text", "")
            if not isinstance(text, str):
                projected.append(dict(line))
                continue
            transformed = []
            for sentence in _SENTENCES.split(text.strip()):
                projection, veto = _project_count(sentence, requests, broad)
                if veto:
                    return empty
                key = (i, projection)
                if key in originals and originals[key] != sentence:
                    return empty
                originals[key] = sentence
                transformed.append(projection)
            projected.append(dict(line, text=" ".join(transformed)))
    except ValueError:
        return empty
    result = read_calendar(question, projected)
    if not result.get("answer") or not result.get("bindings"):
        return result
    bindings = []
    for binding in result["bindings"]:
        evidence = binding.get("evidence", [])
        if len(evidence) != 1 or (evidence[0], binding["text"]) not in originals:
            return empty
        bindings.append(dict(binding, text=originals[(evidence[0], binding["text"])]))
    return dict(result, bindings=bindings, answer="; ".join(b["text"] for b in bindings))
