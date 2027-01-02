"""Turn-local qualification checks around the frozen record reader.

Integer turn labels are opaque grouping keys, never times. Without a turn
label, grouped mode cannot establish disjointness. Approximate mode uses
date and speaker together. Status order uses explicit dates, never delivery
order. Unresolved reinstatement does not clear a withdrawal.
"""
import re

from dispute_reader import (
    _NEGATIVE_REPORTER, _REINSTATE, _WITHDRAW, _distinct_owners,
    _owner, _status, _time,
)
from record_reader import _empty, read_record

_SENTENCES = re.compile(r"(?<=[.!?])\s+")
_NEG_RESTORE = re.compile(
    r"\b(?:not|never|no|cannot|can't|couldn't|wasn't|isn't)\b", re.I)
_CYCLE = re.compile(
    r"^(?P<ref>.+?)\s+(?:was|has been|had been)\s+"
    r"(?:withdrawn|retracted|rescinded|revoked)\s+and\s+"
    r"(?:later|subsequently|then)\s+(?:reinstated|restored|reaffirmed|reconfirmed)"
    r"(?:\s+on\s+\d{4}-\d{2}-\d{2})?[.!]?$", re.I)
_BOOKING = re.compile(r"\b(?:booking|booked|book|scheduled|scheduling|reservation|reserved)\b", re.I)
_INTERACTION = re.compile(r"\b(?:interaction|interacted|met|spoke|talked|interviewed|discussed)\b", re.I)
_NEG_REPORT = re.compile(
    r"^\s*(?:nobody|no\s+one|none|neither)\s+"
    r"(?:(?:has|had|ever|yet|been|did|not)\s+)*"
    r"(?:confirm(?:ed|s)?|verif(?:ied|ies|y)|report(?:ed|s)?|claim(?:ed|s)?)\b", re.I)


def _group(line, grouped):
    if grouped:
        turn = line.get("turn")
        return ("turn", turn) if type(turn) is int else None
    date = line.get("date") or line.get("capturedAt")
    speaker = line.get("speaker")
    if isinstance(date, str) and date and isinstance(speaker, str) and speaker:
        return ("approx", date, speaker)
    return None


def _topic(text):
    if _BOOKING.search(text):
        return "booking"
    if _INTERACTION.search(text):
        return "interaction"
    return None


def _cycle(sentence, line):
    m = _CYCLE.fullmatch(sentence)
    if not m or _NEG_RESTORE.search(sentence):
        return None
    # Reuse the status grammar to ensure the reference is explicit.
    fake = dict(line, text=m["ref"] + " was withdrawn.")
    status = _status(fake)
    if not status:
        return None
    return ("cycle", status[1], status[2])


def _parse_status(sentence, line):
    cycle = _cycle(sentence, line)
    if cycle:
        return cycle
    status = _status(dict(line, text=sentence))
    if status:
        return status
    if not (_WITHDRAW.search(sentence) or _REINSTATE.search(sentence)):
        return None
    # A negated reinstatement cannot undo a withdrawal. Unknown or
    # contradictory constructions remain blockers.
    if _NEG_RESTORE.search(sentence):
        return ("withdrawn" if _WITHDRAW.search(sentence) else "unresolved", None, _time(line))
    return ("unresolved", None, _time(line))


def _relevant(status, group, selected, strict):
    _, target, _, status_group, sentence = status
    owner = selected["owner"]
    if _distinct_owners(target, owner):
        return False
    topic = _topic(sentence)
    if topic and selected["topic"] and topic != selected["topic"]:
        return False
    if target and owner and target == owner:
        return True
    if re.search(r"\b(?:claim|statement|report)\s+(?:that|about)\b", sentence, re.I):
        # An explicit proposition can link across turns even without a
        # named reporter. Require two substantive shared words.
        words = lambda s: set(re.findall(r"[a-z]+", s.casefold())) - {
            "the", "that", "about", "claim", "statement", "report", "was", "withdrawn"}
        if len(words(sentence) & words(selected["text"])) >= 2:
            return True
    if group is None or status_group is None:
        return True
    if group == status_group:
        return True
    return strict


def read_lineage(question, lines, *, grouped=True, strict=False):
    statuses, selection = [], []
    for i, line in enumerate(lines):
        text = line.get("text", "")
        if not isinstance(text, str):
            selection.append(dict(line))
            continue
        keep = []
        for sentence in _SENTENCES.split(text.strip()):
            if _NEG_REPORT.match(sentence) or _NEGATIVE_REPORTER.match(sentence):
                return _empty(question)
            state = _parse_status(sentence, line)
            if state:
                statuses.append((*state, _group(line, grouped), sentence))
            else:
                keep.append(sentence)
        selection.append(dict(line, text=" ".join(keep)))
    result = read_record(question, selection)
    if not result.get("answer"):
        return result
    bindings = result.get("bindings", [])
    if not bindings:
        return _empty(question)
    for binding in bindings:
        refs = binding.get("evidence", [])
        if len(refs) != 1 or not 0 <= refs[0] < len(lines):
            return _empty(question)
        index = refs[0]
        source = binding.get("text", "")
        if source not in _SENTENCES.split(lines[index].get("text", "").strip()):
            return _empty(question)
        owner = _owner(dict(lines[index], text=source))
        group = _group(lines[index], grouped)
        selected = {"owner": owner, "topic": _topic(source), "text": source}
        relevant = [s for s in statuses if _relevant(s, group, selected, strict)]
        if any(s[0] == "unresolved" for s in relevant):
            return _empty(question)
        withdrawals = [s[2] for s in relevant if s[0] == "withdrawn"]
        cycles = [s for s in relevant if s[0] == "cycle"]
        if not withdrawals:
            # A cycle itself explicitly orders its withdrawal and restoration.
            continue
        restores = [s[2] for s in relevant if s[0] in {"restored", "cycle"}
                    and s[2] is not None and
                    ((s[1] is not None and s[1] == owner) or
                     (group is not None and s[3] == group))]
        if any(t is None for t in withdrawals) or not restores or max(restores) <= max(withdrawals):
            return _empty(question)
        if owner:
            # A named reporter with multiple claims cannot identify which
            # claim a bare possessive reinstatement restores.
            count = sum(_owner(line) == owner for line in selection if line.get("text"))
            if count != 1:
                return _empty(question)
    return result
