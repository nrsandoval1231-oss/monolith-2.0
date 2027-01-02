"""Independent position and date-format projections for the adjunct reader.

Only complete, valid calendar dates are projected. Returned text is recovered
from original input sentences, never from the projection.
"""
import datetime
import re

from adjunct_gap import read_adjunct

_MONTHS = ("January", "February", "March", "April", "May", "June", "July",
           "August", "September", "October", "November", "December")
_MONTH = "(?:" + "|".join(_MONTHS) + ")"
_DATE = re.compile(r"\b(?:\d{4}-\d{2}-\d{2}|" + _MONTH +
                   r"\s+\d{1,2},?\s+\d{4}|\d{1,2}\s+" + _MONTH +
                   r"\s+\d{4})\b", re.I)
_LEADING = re.compile(r"^(on|in|during)\s+(" + _DATE.pattern +
                      r"),\s*(.+?)([.!?]?)$", re.I)


def _parse(value):
    if re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
        return datetime.date.fromisoformat(value)
    parts = value.replace(",", "").split()
    if parts[0].isdigit():
        day, month, year = parts
    else:
        month, day, year = parts
    number = next(i for i, name in enumerate(_MONTHS, 1)
                  if name.casefold() == month.casefold())
    return datetime.date(int(year), number, int(day))


def _project_sentence(sentence, position, format_date):
    dates = list(_DATE.finditer(sentence))
    try:
        parsed = [_parse(m.group()) for m in dates]
    except (ValueError, StopIteration):
        raise ValueError("Invalid calendar date") from None
    # Multiple dates may express a range or comparison. Do not infer a
    # single event date from an ambiguous sentence.
    if len(dates) > 1:
        raise ValueError("Multiple calendar dates in one sentence")
    result = sentence
    if dates and format_date:
        m = dates[0]
        result = sentence[:m.start()] + parsed[0].isoformat() + sentence[m.end():]
    if position:
        leading = _LEADING.fullmatch(result)
        if leading:
            prep, day, body, punctuation = leading.groups()
            if not body or re.search(r"[,;:!?]", body):
                return result
            body = re.sub(r"^(The|A|An)\b", lambda m: m.group().lower(), body)
            result = f"{body} {prep.lower()} {day}{punctuation}"
    return result


def _project_text(text, position, format_date):
    return " ".join(_project_sentence(s, position, format_date)
                    for s in re.split(r"(?<=[.!?])\s+", text.strip()))


def read_calendar(question, lines, *, position=True, format_date=True):
    """Run the frozen reader on independently controlled calendar projections."""
    from slot_align import _requests
    _, parts = _requests(question)
    trace = {"count": max(1, min(3, len(parts))), "tokens": 0, "invalid": False}
    empty = {"answer": None, "evidence": [], "tokens": 0, "countTrace": trace}
    projected, originals = [], {}
    try:
        query = _project_text(question, position, format_date)
        for i, line in enumerate(lines):
            text = line.get("text", "")
            if not isinstance(text, str):
                projected.append(dict(line))
                continue
            sentences = re.split(r"(?<=[.!?])\s+", text.strip())
            transformed = []
            for sentence in sentences:
                projection = _project_sentence(sentence, position, format_date)
                key = (i, projection)
                if key in originals and originals[key] != sentence:
                    return empty
                originals[key] = sentence
                transformed.append(projection)
            projected.append(dict(line, text=" ".join(transformed)))
    except ValueError:
        return empty
    result = read_adjunct(query, projected)
    if not result.get("answer") or not result.get("bindings"):
        return result
    bindings = []
    for binding in result["bindings"]:
        evidence = binding.get("evidence", [])
        if len(evidence) != 1 or (evidence[0], binding["text"]) not in originals:
            return empty
        bindings.append(dict(binding, text=originals[(evidence[0], binding["text"])]))
    return dict(result, bindings=bindings, answer="; ".join(b["text"] for b in bindings))
