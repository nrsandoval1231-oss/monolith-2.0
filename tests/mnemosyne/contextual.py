"""Contextual policy for explicit reported permissions and booking changes.

This policy is deliberately conservative. It never treats an unmentioned
prerequisite as false, or a permission as proof of an action.
"""
import re

from operators import _BOOKING_TERMS, _NEG, _UNCERTAIN, _dates, _result, _tokens
from operators import interpret as basic_interpret

_FUTURE = re.compile(
    r"\b(?:will|shall|would|could|might|may|perhaps|maybe|possibly|"
    r"plans? to|planning|proposed|expected|pending|tentative|unconfirmed|unless)\b", re.I)
_RESTRICTION = re.compile(
    r"\b(?:unless|except|provided|subject to|also (?:need|requires?|must)|"
    r"additional (?:approval|permission|sign.off)|further (?:approval|permission)|"
    r"another (?:approval|condition)|must (?:also|first)|only if)\b", re.I)
_REPORT = re.compile(
    r"\b(?P<grantor>[A-Z][\w'-]*(?:\s+[A-Z][\w'-]*)*)\s+"
    r"(?:said(?:\s+that)?\s+I\s+(?:may|can|am allowed to|was allowed to)|"
    r"told me (?:that )?I (?:may|can|was allowed to))\s+"
    r"(?P<action>.+?)\s+only\s+after\s+"
    r"(?P<person>[A-Z][\w'-]*(?:\s+[A-Z][\w'-]*)*)\s+"
    r"(?P<sign>signs?\s+off)(?:\s+on\s+(?P<scope>.+?))?[.!]?$", re.I)
# Capitalization is not relied on for meaning. Names are captured before the
# explicit sign-off phrase and matched as whole words.
def _sentences(lines):
    result = []
    for i, line in enumerate(lines):
        match = re.fullmatch(r"\d{4}-\d{2}-\d{2}\s+(?:user|assistant):\s*(.*)", line.strip(), re.I)
        if match:
            for sentence in re.split(r"(?<=[.!?])\s+|\n+", match.group(1)):
                if sentence.strip():
                    result.append((i, sentence.strip()))
    return result


def _action_tokens(text):
    return _tokens(text) - {"am", "i", "me", "my", "you", "your", "right", "could", "do"}


def _signoff_scope(suffix, required):
    suffix = suffix.strip().rstrip(".!").strip()
    suffix = re.sub(r"\s+(?:yet|today|yesterday|this (?:morning|afternoon|evening)|last (?:night|week))$",
                    "", suffix, flags=re.I)
    if not suffix or re.fullmatch(
        r"(?:already|yet|today|yesterday|this (?:morning|afternoon|evening)|last (?:night|week))",
        suffix, re.I
    ):
        return True
    match = re.fullmatch(r"on\s+(.+)", suffix, re.I)
    return bool(match and required and required == _action_tokens(match.group(1)))


def _permission(question, sentences):
    framing = re.match(
        r"^\s*(?:(?:so|then)\s+)?(?:am I|was I|can I|may I|could I|"
        r"have I got permission to|do I have permission to|"
        r"is it (?:okay|ok) for me to|does that mean I can|"
        r"did .+? (?:allow|permit|authorize) me to)\s+(.+?)[?]?$", question, re.I)
    if not framing:
        return False, None
    reports = [(i, _REPORT.search(text)) for i, text in sentences if _REPORT.search(text)]
    if not reports:
        return False, None
    target = _action_tokens(framing.group(1))
    reports = [(i, m) for i, m in reports if target and target <= _action_tokens(m.group("action"))]
    if not reports:
        return False, None
    for _, text in sentences:
        if text.endswith("?"):
            continue
        if _RESTRICTION.search(text):
            return True, None
        # A denial can use any modal or auxiliary. Fail closed on a negative
        # about the action or the grant, even when its tense is uncertain.
        negative_claim = _NEG.search(text) or re.search(
            r"\b(?:cannot|forbidden|prohibited|revoked|withdrawn|denied|rescinded|barred|blocked)\b|n['’]t\b",
            text, re.I)
        grant = re.search(r"\b(?:permission|approval|authorization|consent|allowed|permitted|authorized)\b", text, re.I)
        if negative_claim and (target <= _action_tokens(text) or grant):
            return True, None
    identities = {(m.group("person").casefold(), m.group("action").casefold(),
                   (m.group("scope") or "").casefold()) for _, m in reports}
    if len(identities) != 1:
        return True, None
    index, report = reports[0]
    person = report.group("person")
    action_words = report.group("action").split()
    required = (_action_tokens(report.group("scope")) if report.group("scope")
                else _action_tokens(" ".join(action_words[1:])))
    positive, negative = [], []
    person_pattern = re.compile(r"\b" + re.escape(person) + r"\s+(?:(?:has|had|did|does)\s+)?"
                                r"(?:(?P<negative>not|never)\s+)?(?:signed|sign)\s+off\b", re.I)
    for i, text in sentences:
        if (not text.endswith("?") and re.search(r"\b" + re.escape(person) + r"\b", text, re.I)
                and re.search(r"\bsign(?:ed|s)?[ -]off\b", text, re.I)
                and (_NEG.search(text) or re.search(r"n['’]t\b|\b(?:refused|denied|retracted)\b", text, re.I))
                and not person_pattern.search(text)):
            # An unparsed contradiction cannot license an affirmative.
            return True, None
        if (_REPORT.search(text) or text.endswith("?") or _FUTURE.search(text)
                or _UNCERTAIN.search(text)
                or re.search(r"\b(?:whether|wonder|doubt|asked|heard|allegedly)\b", text, re.I)):
            continue
        m = person_pattern.search(text)
        if not m:
            # Contractions are explicit negative evidence.
            m = re.search(r"\b" + re.escape(person) +
                          r"\s+(?:hasn['’]t|hadn['’]t|didn['’]t)\s+sign(?:ed)?\s+off\b", text, re.I)
            if m and _signoff_scope(text[m.end():], required):
                negative.append(i)
            continue
        if not _signoff_scope(text[m.end():], required):
            continue
        if m.group("negative"):
            negative.append(i)
        elif re.search(r"\bsigned\s+off\b", m.group(), re.I):
            positive.append(i)
    if positive and negative:
        return True, None
    if positive:
        return True, _result(f"Yes, under the stated condition, {person} has signed off.",
                             [index, positive[0]], "reported_permission_confirmed")
    if negative:
        return True, _result(f"The prerequisite is not yet confirmed: {person} has not signed off.",
                             [index, negative[0]], "reported_permission_pending")
    return True, None


def _venue(text):
    match = re.search(r"\b(?:at|in)\s+(.+?)(?=\s+(?:on|for|instead|rather than|from)\b|[.;,!?]|$)", text, re.I)
    return match.group(1).strip() if match else None


def _booking(question, sentences):
    if not re.search(r"\b(?:where|venue|location|place)\b", question, re.I):
        return False, None
    if not re.search(r"\b(?:booked|booking|reserved|meeting|held|venue)\b", question, re.I):
        return False, None
    subject = _tokens(question) - _BOOKING_TERMS - {"hold", "held", "take", "taking", "place", "will"}
    if not subject:
        return True, None
    initial, replacement, cancellations = [], [], []
    for pos, (i, text) in enumerate(sentences):
        if _FUTURE.search(text) or _UNCERTAIN.search(text):
            continue
        relevant = subject <= _tokens(text)
        if re.search(r"\b(?:cancelled|canceled|called off)\b", text, re.I) and not _NEG.search(text):
            cancellations.append((pos, i, text, relevant))
        if not relevant or _NEG.search(text):
            continue
        venue = _venue(text)
        dates = _dates(text)
        if not venue or len(dates) != 1 or dates[0][1] is None:
            continue
        if re.search(r"\b(?:rebooked|rescheduled|replacement|instead|new booking)\b", text, re.I):
            replacement.append((pos, i, venue, dates[0][1]))
        elif re.search(r"\b(?:booked|reserved)\b", text, re.I):
            initial.append((pos, i, venue, dates[0][1]))
    if len({(v.casefold(), d) for _, _, v, d in replacement}) != 1:
        return True, None
    pos, ri, venue, new_date = replacement[0]
    if any(cpos > pos and (relevant or venue.casefold() in text.casefold())
           for cpos, _, text, relevant in cancellations):
        return True, None
    matches = []
    for ipos, ii, old_venue, old_date in initial:
        if ipos >= pos or old_venue.casefold() == venue.casefold():
            continue
        for cpos, ci, text, relevant in cancellations:
            if not ipos <= cpos <= pos:
                continue
            venue_only = (_tokens(text) - _tokens(old_venue) - _BOOKING_TERMS
                          - {"cancel", "canceled", "cancelled", "called", "off", "original", "previous", "old"})
            if relevant or (old_venue.casefold() in text.casefold() and not venue_only):
                matches.append((ii, ci))
    if not matches or len({tuple(pair) for pair in matches}) != 1:
        return True, None
    ii, ci = matches[0]
    return True, _result(venue, [ii, ci, ri], "contextual_cancelled_replacement")


def interpret(question: str, lines: list[str]) -> dict | None:
    # Isolate the final interrogative after neutral discourse. Do not discard
    # an earlier condition, negation, quotation or restriction.
    clauses = re.split(r"(?<=[?.,!])\s+", question.strip())
    if len(clauses) > 1 and all(
        re.match(r"^(?:please\b|(?:can|could|would) you\b|(?:looking|thinking|reflecting)\b)", c, re.I)
        and not (_NEG.search(c) or _UNCERTAIN.search(c) or _RESTRICTION.search(c)
                 or re.search(r"\b(?:before|after|under|assuming|without|except|despite|until|when|ignore|unless)\b", c, re.I))
        for c in clauses[:-1]
    ):
        question = clauses[-1]
    sentences = _sentences(lines)
    for policy in (_permission, _booking):
        handled, result = policy(question, sentences)
        if handled:
            return result
    return basic_interpret(question, lines)
