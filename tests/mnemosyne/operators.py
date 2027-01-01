"""Conservative, evidence-indexed operators for explicit conversational facts.

Returns None when the question or evidence does not support a unique result.
The line date is provenance only and is never used as an event date.
"""
import re
from datetime import date, datetime

_LINE = re.compile(r"^\d{4}-\d{2}-\d{2}\s+(?:user|assistant):\s*(.*)$", re.I)
_MONTHS = "January February March April May June July August September October November December".split()
_MONTH = "(?:" + "|".join(m + "|" + m[:3] for m in _MONTHS) + ")"
_DATE = re.compile(
    rf"(?<![\w-])(?:\d{{4}}-\d{{2}}-\d{{2}}|"
    rf"{_MONTH}\s+\d{{1,2}}(?:st|nd|rd|th)?[,]?\s+\d{{4}}|"
    rf"\d{{1,2}}(?:st|nd|rd|th)?\s+{_MONTH}[,]?\s+\d{{4}})"
    r"(?![\w-]|\s+\d{1,2}:\d{2})", re.I)
_UNCERTAIN = re.compile(r"\b(?:maybe|perhaps|possibly|might|unsure|uncertain|unknown|apparently|rumou?r|if|unless|would|could|will|planned|planning|pending|expected|proposed|scheduled|likely|allegedly)\b", re.I)
_NEG = re.compile(r"\b(?:not|never|no|didn['’]t|wasn['’]t|weren['’]t|hasn['’]t|haven['’]t|isn['’]t|aren['’]t)\b", re.I)
_STOP = set("a an the of for on in at to from by with and or was were is are be been being did does do has have had it its this that when where what which who how many much days day elapsed passed between until since after before as now currently current can may allowed permitted authorized permission eligible allow happen happened occur occurred".split())
_BOOKING_TERMS = set("book booked booking bookings venue location place date dates scheduled reserved".split())
_FORMS = {
    "began": "start", "begun": "start", "begin": "start", "begins": "start", "started": "start", "starts": "start", "starting": "start",
    "finished": "end", "finish": "end", "finishes": "end", "ended": "end", "ends": "end", "ending": "end",
    "signed": "sign", "signs": "sign", "signing": "sign", "approved": "approve", "approves": "approve",
    "received": "receive", "receives": "receive", "arrived": "arrive", "arrives": "arrive",
    "completed": "complete", "completes": "complete", "submitted": "submit", "submits": "submit",
    "opened": "open", "opens": "open", "closed": "close", "closes": "close",
    "opening": "open", "closing": "close", "inspections": "inspection",
    "entered": "enter", "enters": "enter", "booked": "book", "books": "book",
    "cancelled": "cancel", "canceled": "cancel", "cancellation": "cancel",
}


def _tokens(text):
    words = re.findall(r"[a-z]+", text.casefold())
    return {_FORMS.get(w, w) for w in words if w not in _STOP}


def _covers(phrase, text):
    wanted = _tokens(phrase)
    return bool(wanted) and wanted <= _tokens(text)


def _date_value(raw):
    raw = re.sub(r"(?<=\d)(?:st|nd|rd|th)\b", "", raw, flags=re.I).replace(",", "")
    try:
        return date.fromisoformat(raw)
    except ValueError:
        pass
    for fmt in ("%B %d %Y", "%b %d %Y", "%d %B %Y", "%d %b %Y"):
        try:
            return datetime.strptime(raw, fmt).date()
        except ValueError:
            pass
    return None


def _dates(text):
    return [(m, _date_value(m.group())) for m in _DATE.finditer(text)]


def _result(answer, indices, rule):
    return {"answer": str(answer), "evidence": sorted(set(indices)), "rule": rule}


def _elapsed(question, entries):
    if not re.search(r"\b(?:days?|elapsed)\b", question, re.I):
        return None
    m = re.search(r"\b(?:between|from)\s+(.+?)\s+(?:and|to|until)\s+(.+?)[?]?$", question.strip(), re.I)
    if m:
        first, last = m.groups()
    else:
        pair = re.search(r"\bbetween\s+(?:the\s+)?two\s+([a-z]+)\s*\??$", question, re.I)
        if not pair:
            return None
        noun = pair.group(1)
        if noun.casefold().endswith("s"):
            noun = noun[:-1]
        first, last = f"first {noun}", f"second {noun}"
    if not _tokens(first) or not _tokens(last) or _tokens(first) == _tokens(last):
        return None
    events = []
    for phrase in (first, last):
        found = []
        for index, text in entries:
            dates = _dates(text)
            if len(dates) != 1 or dates[0][1] is None or _UNCERTAIN.search(text) or _NEG.search(text):
                continue
            mdate, value = dates[0]
            remainder = text[:mdate.start()] + " " + text[mdate.end():]
            if _covers(phrase, remainder):
                found.append((value, index))
        if len({value for value, _ in found}) != 1:
            return None
        events.append(found[0])
    (start, a), (end, b) = events
    if a == b or end < start:
        return None
    return _result((end - start).days, [a, b], "elapsed_calendar_days")


def _conditional(question, entries):
    permission = bool(re.search(r"\b(?:allowed|permitted|authorized|permission|eligible|may)\b", question, re.I))
    if not permission:
        # An explicit negative statement can settle occurrence. A permission
        # or conditional alone cannot establish that an event happened.
        if not re.match(r"\s*(?:did|has|have|was|were|does|is|are)\b", question, re.I):
            return None
        matches, contrary = [], []
        for i, text in entries:
            if (_UNCERTAIN.search(text)
                    or re.search(r"\b(?:may|must|can|allowed|permitted|authorized|unless|only)\b", text, re.I)
                    or not _covers(question, text)):
                continue
            (matches if _NEG.search(text) else contrary).append(i)
        return _result("No", matches[:1], "explicit_nonoccurrence") if matches and not contrary else None

    # An explicit denial of the same permission conflicts with a grant.
    for _, text in entries:
        if (_NEG.search(text) and not _UNCERTAIN.search(text)
                and re.search(r"\b(?:allowed|permitted|authorized|may|must)\b", text, re.I)
                and _covers(question, text)):
            return None
    for i, text in entries:
        # A sufficient condition authorizes the action once established.
        # "Only if" is necessary and cannot establish permission by itself.
        if re.search(r"\bonly\s+if\b", text, re.I) or _NEG.search(text):
            continue
        only_after = bool(re.search(r"\bonly\s+after\b", text, re.I))
        if only_after and not re.search(r"\b(?:is|are|was|were)\s+(?:allowed|permitted|authorized)\s+to\b", text, re.I):
            continue
        m = re.fullmatch(r"\s*(?:if|once|after)\s+(.+?),\s*(.+?)\s*[.!]?", text, re.I)
        if m:
            condition, consequence = m.groups()
        else:
            m = re.fullmatch(r"\s*(.+?\b(?:may|can|is allowed to|is permitted to|is authorized to)\b.*?)\s+(?:if|once|(?:only\s+)?after)\s+(.+?)\s*[.!]?", text, re.I)
            if not m:
                continue
            consequence, condition = m.groups()
        if not re.search(r"\b(?:may|can|allowed to|permitted to|authorized to)\b", consequence, re.I):
            continue
        if not _covers(question, consequence) or _UNCERTAIN.search(condition):
            continue
        if _NEG.search(condition):
            continue
        yes, no = [], []
        for j, fact in entries:
            if j == i or _UNCERTAIN.search(fact) or re.search(r"\b(?:may|must|should|can|allowed|permitted)\b", fact, re.I):
                continue
            if _covers(condition, fact):
                (no if _NEG.search(fact) else yes).append(j)
        if yes and not no:
            return _result("Yes", [i, yes[0]], "permission_after_sufficient_condition")
    return None


def _booking(question, entries):
    if not re.search(r"\b(?:venue|location|place|where)\b", question, re.I):
        return None
    if not re.search(r"\b(?:booked|booking|scheduled|meeting|reserved|venue)\b", question, re.I):
        return None
    cancelled, replacements = [], []
    subject = _tokens(question) - _BOOKING_TERMS
    if not subject:
        return None
    for i, text in entries:
        if _UNCERTAIN.search(text) or _NEG.search(text) or not subject <= _tokens(text):
            continue
        if re.search(r"\b(?:cancelled|canceled|called off)\b", text, re.I):
            cancelled.append(i)
        m = re.search(
            r"\b(?:rebooked|rescheduled|relocated|moved|booked again)\s+(?:at|to|in)\s+"
            r"(.+?)(?=\s+(?:on|for|instead of|rather than)\b|[.;,!?]|$)", text, re.I)
        if not m:
            m = re.search(
                r"\b(?:new|replacement)\s+(?:venue|location|booking)\s+(?:is|was)\s+(?:at\s+|in\s+)?"
                r"(.+?)(?=\s+(?:on|for|instead of|rather than)\b|[.;,!?]|$)", text, re.I)
        if m:
            venue = m.group(1).strip()
            if venue:
                replacements.append((venue, i))
    if not cancelled or not replacements or len({v.casefold() for v, _ in replacements}) != 1:
        return None
    venue, index = replacements[0]
    if not any(i <= index for i in cancelled):
        return None
    return _result(venue, [cancelled[0], index], "cancelled_and_replaced_booking")


def interpret(question: str, lines: list[str]) -> dict | None:
    entries = []
    for i, line in enumerate(lines):
        m = _LINE.fullmatch(line.strip())
        if m:
            entries.append((i, m.group(1)))
    return _elapsed(question, entries) or _booking(question, entries) or _conditional(question, entries)
