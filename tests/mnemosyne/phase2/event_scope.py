"""Conservative comparison of explicit years attached to the same event."""
import re

_YEAR = r"(?:1[5-9]\d{2}|20\d{2}|21\d{2})"
_QUOTES = re.compile(r'"[^"]*"|“[^”]*”|(?<!\w)\'[^\']*\'(?!\w)|‘[^’]*’')
_EVENT = (r"award|prize|election|conference|festival|tournament|championship|"
          r"competition|games|race|final|ceremony|summit|meeting|exhibition|"
          r"season|edition|cup|fair|marathon|show|launch|contest")
_FRONT = re.compile(rf"^\s*(?:in|during|at|for)\s+(?:the\s+)?({_YEAR})\s*,", re.I)
_ATTR = re.compile(rf"\b({_YEAR})\s+(?:[\w'-]+\s+){{0,3}}(?:{_EVENT})\b", re.I)
_AFTER = re.compile(rf"\b(?:{_EVENT})\s+(?:(?:in|for|of|during)\s+)?({_YEAR})\b", re.I)
_EDITION = re.compile(rf"\b(?:edition|season)\s+(?:of\s+[^,.;?!]+?\s+)?(?:in|for|of)\s+({_YEAR})\b", re.I)
_TRAIL = re.compile(rf"\b(?:held|won|took place|happened|occurred|hosted|opened|began|"
                    rf"awarded|competed|elected|launched)\b[^,;.!?]*?\b(?:in|during|at)\s+({_YEAR})\b", re.I)
_METADATA = re.compile(r"\b(?:publish(?:ed|ing|es)?|publication|record(?:ed|ing|s)?|"
                       r"release(?:d|s)?|copyright|printed|filmed|broadcast|uploaded)\b", re.I)
# Do not let a fronted publication year stand in for the event year.
_META_VERB = re.compile(r"\b(?:publish(?:ed|es)?|record(?:ed|s)?|releas(?:ed|es)|"
                        r"printed|filmed|broadcast|uploaded)\b", re.I)
_EVENT_VERB = re.compile(r"\b(?:held|won|took place|happened|occurred|hosted|opened|"
                         r"began|awarded|competed|elected|launched)\b", re.I)
_STOP = set("""
a an the in on at of for during to by from and or who what when where which why how
is are was were did does do has have had will can could would should
won win winner winners held hold took place happened occurred hosted opened began
awarded competed elected launched event events year years edition season
publish published publication record recorded recording release released
""".split())


def _clean(text):
    return _QUOTES.sub(" ", text)


def _years(text):
    result = set()
    if re.search(rf"\b{_YEAR}\s*(?:or|/|–|-)\s*{_YEAR}\b", text, re.I):
        return result
    front = _FRONT.match(text)
    if front and not _META_VERB.search(text[front.end():].split(",", 1)[0]):
        result.add(front[1])
    for pattern in (_ATTR, _AFTER, _EDITION, _TRAIL):
        for match in pattern.finditer(text):
            # Exclude years attached to nearby publication or recording text.
            prefix = text[max(0, match.start(1) - 55):match.start(1)]
            prefix = re.split(r"[,;.!?]", prefix)[-1]
            metadata = list(_METADATA.finditer(prefix))
            events = list(_EVENT_VERB.finditer(prefix))
            if metadata and (not events or metadata[-1].start() > events[-1].start()):
                continue
            result.add(match[1])
    return result


def _anchors(text):
    return {word.casefold() for word in re.findall(r"\b[^\W\d_]+\b", text)
            if len(word) > 2 and word.casefold() not in _STOP}


def conflict(question, claim) -> bool:
    """Veto only a clear mismatch for a shared, explicitly dated event.

    Ambiguous, undated and metadata-only cases remain undecided.
    """
    if not isinstance(question, str) or not isinstance(claim, str):
        return False
    q, c = _clean(question), _clean(claim)
    qy, cy = _years(q), _years(c)
    qa, ca = _anchors(q), _anchors(c)
    event_words = set(_EVENT.split("|"))
    specific = qa - event_words
    shared = qa & ca
    return (len(qy) == len(cy) == 1 and qy != cy
            and bool(shared - event_words if specific else shared & event_words))
