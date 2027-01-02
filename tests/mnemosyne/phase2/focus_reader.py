"""Question cleanup and independent checks around the narrow measure reader."""
import re

from answer_gap import _MODAL, _NUMBER
from calendar_projection import _project_sentence
from event_boundary import read_boundary
from measure_reader import read_measure
from slot_align import _requests
from switch_reader import _refused, _SCHEDULE_ACTION, _SCHEDULE_QUESTION

_POLITE = re.compile(
    r"^(?:(?:please|kindly)\s+)?(?:(?:can|could|would)\s+you\s+)?"
    r"(?:tell\s+me|show\s+me|identify|provide|explain)\s+"
    r"(?=(?:who|what|when|where|which|how)\b)", re.I)
_EMPHASIS = re.compile(
    r"^(?P<head>who|what|when|where|which|how)\s+actually\s+", re.I)
_COUNT = re.compile(r"^how\s+many\s+(.+?)\s+did\s+(.+?)\s+record\b(.*)$", re.I)
_COUNT_SOURCE = r"(?:recorded|logged|counted|tallied|observed)"
_UNCERTAIN = re.compile(
    r"\b(?:if|unless|might|could|would|should|perhaps|possibly|proposed|"
    r"planned|forecast|predicted|expected|withdrawn|retracted|superseded|"
    r"unconfirmed|conditional|allegedly|not|never)\b|n['\u2019]t\b", re.I)
_SENTENCES = re.compile(r"(?<=[.!?])\s+")


def _clean(question):
    # Only remove a request wrapper at the beginning of a question or
    # emphasis within a direct interrogative. Preserve scope and negation.
    parts = re.split(r"(?<=\?)\s+", question.strip())
    out = []
    for part in parts:
        part = _POLITE.sub("", part, count=1)
        part = re.sub(r"^(?:please|kindly)[,\s]+(?=(?:who|what|when|where|which|how)\b)",
                      "", part, count=1, flags=re.I)
        part = _EMPHASIS.sub(lambda m: m["head"] + " ", part, count=1)
        # Auxiliary inversion can place the adverb after the subject.
        # Stop at punctuation or quotation boundaries. Keep modifiers of
        # noun phrases and quoted uses of the word intact.
        part = re.sub(r"^((?:who|whom|what|where|when|which|how)\b[\w -]*?\b"
                      r"(?:did|does|do)\s+[\w -]+?\s+)actually\s+(?=[a-z])",
                      r"\1", part, count=1, flags=re.I)
        out.append(part)
    return " ".join(out)


def _norm(text):
    return " ".join(text.casefold().strip(" .!?").split())


def _count_check(part, text):
    match = _COUNT.match(part)
    if not match:
        return False
    noun, actor, suffix = match.groups()
    actor = re.sub(r"^(?:the|a|an)\s+", "", actor.strip(), flags=re.I)
    phrase = lambda s: r"\s+".join(re.escape(w) for w in s.split())
    pattern = (r"^(?:(?:the|a|an)\s+)?" + phrase(actor) + r"\s+" + _COUNT_SOURCE +
               r"\s+(?:(?:a\s+(?:total|count)\s+of|exactly)\s+)?"
               r"(\w+)\s+" + phrase(noun) + r"\b(.*)$")
    m = re.fullmatch(pattern, text.strip(" .!?"), re.I)
    if not m or not _NUMBER.fullmatch(m[1]):
        return False
    required, observed = _norm(suffix), _norm(m[2])
    if required:
        return required == observed
    return not observed or bool(re.fullmatch(r"(?:on|in|during)\s+[\w -]+", observed))


def _check(question, lines, result):
    _, parts = _requests(question)
    bindings = result.get("bindings", [])
    if len(bindings) != len(parts) or not 1 <= len(parts) <= 2:
        return False
    try:
        normalized_parts = [_project_sentence(p, False, True) for p in parts]
        normalized_lines = []
        for line in lines:
            text = line.get("text", "")
            if not isinstance(text, str):
                return False
            normalized_lines.append(dict(line, text=" ".join(
                _project_sentence(s, True, True) for s in _SENTENCES.split(text.strip()))))
        for part, binding in zip(normalized_parts, bindings):
            refs = binding.get("evidence", [])
            if len(refs) != 1 or type(refs[0]) is not int or not 0 <= refs[0] < len(lines):
                return False
            source = binding.get("text", "")
            original = lines[refs[0]]["text"]
            if source not in _SENTENCES.split(original.strip()):
                return False
            normalized = _project_sentence(source, True, True)
            if _UNCERTAIN.search(normalized) or _MODAL.search(normalized) or normalized.endswith("?"):
                # A completed scheduling action is permitted when specifically
                # requested. Uncertainty in that action itself remains unsafe.
                return False
            if _COUNT.match(part):
                if not _count_check(part, normalized):
                    return False
            else:
                # Independently bind direction, predicate and date using the
                # restricted event grammar. Unsupported constructions abstain.
                evidence_lines = normalized_lines
                if _SCHEDULE_QUESTION.search(part) and _SCHEDULE_ACTION.search(normalized):
                    # A changed schedule does not negate the act of scheduling.
                    evidence_lines = [dict(line, text="") if re.match(
                        r"^(?:this|that) (?:schedule|plan)\b", line["text"], re.I)
                        else line for line in normalized_lines]
                check = read_boundary(part + "?", evidence_lines)
                cb = check.get("bindings", [])
                if len(cb) != 1 or cb[0]["evidence"] != refs:
                    return False
                if _norm(cb[0]["text"]) != _norm(normalized):
                    return False
    except (ValueError, IndexError, TypeError):
        return False
    return not _refused(question, lines, result)


def read_focus(question, lines, *, clean=True, check=True):
    """Run the narrow reader, optionally cleaning and verifying its answer."""
    query = _clean(question) if clean else question
    result = read_measure(query, lines)
    if check and result.get("answer") and not _check(query, lines, result):
        return {"answer": None, "evidence": [], "tokens": result.get("tokens", 0),
                "countTrace": result["countTrace"]}
    return result
