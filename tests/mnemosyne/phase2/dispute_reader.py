"""Compare blanket and source-scoped dispute handling around read_record.

Status lines are removed from candidate selection and evaluated separately.
A line's date/capturedAt is the status recording time when present. Retrieval
order is never used as chronology. Unresolved attachment or ordering abstains.
"""
import datetime
import re

from record_reader import _REPORT, _empty, read_record

_NEGATIVE_REPORTER = re.compile(
    r"^\s*(?:nobody|no\s+one|none|neither(?:\s+of\s+[\w ]+)?)\s+"
    r"(?:has\s+|had\s+|did\s+not\s+)?(?:confirm(?:ed|s)?|verif(?:ied|ies|y)|"
    r"report(?:ed|s)?|claim(?:ed|s)?)\b", re.I)
_WITHDRAW = re.compile(r"\b(?:withdrawn|withdrew|withdraws|withdrawal|retracted|retracts|retraction|rescinded|disavowed|revoked)\b", re.I)
_REINSTATE = re.compile(r"\b(?:reinstated|reinstates|restored|reaffirmed|reconfirmed)\b", re.I)
_REFERENCE = re.compile(
    r"^(?:(?P<owner>[A-Z][a-z]+(?:\s+[A-Z][a-z]+)*)['\u2019]s\s+|"
    r"(?P<generic>this|that|the(?:\s+(?:earlier|previous|original))?)\s+)"
    r"(?P<kind>claim|statement|report|assertion|figure|account|record)\b", re.I)
_STATUS_ONLY = re.compile(
    r"^(?:(?:[A-Z][a-z]+(?:\s+[A-Z][a-z]+)*)['\u2019]s\s+|"
    r"(?:this|that|the(?:\s+(?:earlier|previous|original))?)\s+)"
    r"(?:claim|statement|report|assertion|figure|account|record)"
    r"\s+(?:was|is|has been|had been|was later|was subsequently)\s+"
    r"(?:withdrawn|retracted|rescinded|disavowed|revoked|reinstated|restored|"
    r"reaffirmed|reconfirmed)(?:\s+(?:on|by)\s+[^.!?]+)?[.!]?$", re.I)


def _time(line):
    value = line.get("capturedAt") or line.get("date")
    if not isinstance(value, str) or not re.match(r"^\d{4}-\d{2}-\d{2}", value):
        return None
    try:
        parsed = datetime.datetime.fromisoformat(value.replace("Z", "+00:00"))
        return parsed.replace(tzinfo=datetime.timezone.utc) if parsed.tzinfo is None else parsed
    except ValueError:
        return None


def _owner(line):
    text = line.get("text", "")
    m = _REPORT.match(text.strip()) if isinstance(text, str) else None
    if m:
        return m["name"].casefold()
    # An explicit source name can identify a reporter for an unwrapped claim.
    source = line.get("source")
    return source.casefold().strip() if isinstance(source, str) and source.strip() else None


_DOCUMENT_STATUS = re.compile(
    r"^(?P<owner>the [a-z]+ (?:report|record|account|register|ledger))"
    r"\s+(?:was|is|has been|had been)\s+"
    r"(?:withdrawn|retracted|rescinded|disavowed|revoked|reinstated|restored|"
    r"reaffirmed|reconfirmed)(?:\s+(?:on|by)\s+[^.!?]+)?[.!]?$", re.I)


def _status(line):
    text = line.get("text", "")
    if not isinstance(text, str):
        return None
    text = text.strip()
    document = _DOCUMENT_STATUS.fullmatch(text)
    ref = _REFERENCE.match(text)
    if not document and (not _STATUS_ONLY.fullmatch(text) or not ref):
        return None
    state = "withdrawn" if _WITHDRAW.search(text) else "restored" if _REINSTATE.search(text) else None
    if not state:
        return None
    owner = document["owner"] if document else ref["owner"]
    explicit_time = re.search(r"\bon\s+(\d{4}-\d{2}-\d{2})\b", text, re.I)
    time = _time({"date": explicit_time[1]}) if explicit_time else _time(line)
    return state, owner.casefold() if owner else None, time


def _distinct_owners(left, right):
    if not left or not right or left == right:
        return False
    def document(name):
        return bool(re.fullmatch(r"the [a-z]+ (?:report|record|account|register|ledger)", name))
    # A document and a person can refer to the same claim.
    return document(left) == document(right)


def read_dispute(question, lines, *, scoped=True):
    statuses, candidates = [], []
    selection = []
    for i, line in enumerate(lines):
        text = line.get("text", "")
        if isinstance(text, str) and _NEGATIVE_REPORTER.match(text.strip()):
            # Negative reporters never assert the embedded proposition.
            return _empty(question)
        status = _status(line)
        if (not status and isinstance(text, str)
                and (_WITHDRAW.search(text) or _REINSTATE.search(text))):
            # An unparsed status can contain a disputed proposition. It must
            # remain a blocker rather than becoming a supporting quotation.
            return _empty(question)
        if status:
            statuses.append((i, *status))
            selection.append(dict(line, text=""))
        else:
            selection.append(line)
    if not scoped and any(state == "withdrawn" for _, state, _, _ in statuses):
        return _empty(question)
    result = read_record(question, selection)
    if not result.get("answer"):
        return result
    if scoped:
        for binding in result.get("bindings", []):
            refs = binding.get("evidence", [])
            if len(refs) != 1 or not 0 <= refs[0] < len(lines):
                return _empty(question)
            index = refs[0]
            owner = _owner(lines[index])
            relevant = [(state, time) for _, state, target, time in statuses
                        if not _distinct_owners(target, owner)]
            withdrawals = [time for state, time in relevant if state == "withdrawn"]
            if not withdrawals:
                continue
            # Only a dated, explicitly attached reinstatement after every
            # withdrawal can restore a claim. Generic references stay unresolved.
            if owner:
                claims_by_owner = sum(_owner(line) == owner and _status(line) is None
                                      for line in selection)
                if claims_by_owner != 1:
                    return _empty(question)
            restored = [time for _, state, target, time in statuses
                        if state == "restored" and target is not None and target == owner
                        and time is not None]
            if (any(t is None for t in withdrawals) or not restored
                    or max(restored) <= max(withdrawals)):
                return _empty(question)
    return result
