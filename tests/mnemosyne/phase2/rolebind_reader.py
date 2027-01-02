"""Conservative role-aware checks on joint reader source selections."""
import re

from joint_plan import joint_plan

_YEAR = r"(?:19|20)\d{2}"
_UNCERTAIN = re.compile(r"\b(?:before|after|between|since|until|around|during|prior|"
                        r"next|last|versus|through|or)\b|\d\s*[-–—/]\s*\d", re.I)
_EVENT_YEAR = re.compile(r"\b(?P<verb>[a-z]+)\s+in\s+(?P<year>" + _YEAR + r")\b", re.I)
_REPORT = frozenset("report reported reporting reports published publish publication "
                    "document dated version edition listed recorded wrote written".split())
_NAME = re.compile(r"\b[A-Z][a-z]+(?:\s+[A-Z][a-z]+)*\b")
_IGNORE = frozenset("who what when where which why how is are was were do does did can "
                    "could will would has have had should please tell explain describe "
                    "identify find give show list the a an in on for at from by to of "
                    "and or correction".split())
_FUNCTION = frozenset("the a an in on for at from by to of and or it its is was were are "
                      "be been has had have do did does who what when where which why how "
                      "this that with as their his her".split())


def _event_years(text):
    return [(m["verb"].casefold(), m["year"]) for m in _EVENT_YEAR.finditer(text)
            if m["verb"].casefold() not in _REPORT | _FUNCTION]


def _year_conflict(question, source):
    if _UNCERTAIN.search(question) or len(set(re.findall(r"\b" + _YEAR + r"\b", question))) != 1:
        return False
    requested = _event_years(question)
    observed = _event_years(source)
    # Match the event word itself. Report dates and unrelated events do not bind.
    shared_subject = bool(_names(question) & _names(source))
    return any((verb == other or shared_subject) and year != other_year
               for verb, year in requested for other, other_year in observed) and not any(
                   year == other_year for _, year in requested for _, other_year in observed)


def _clean_name(text):
    words = text.casefold().split()
    while words and words[0] in _IGNORE | _FUNCTION:
        words.pop(0)
    return " ".join(words)


def _names(text):
    return {name for m in _NAME.finditer(text) if (name := _clean_name(m.group()))}


def _subject_frames(text):
    """Extract named subjects followed by an informative predicate phrase."""
    frames = {}
    candidates = list(_NAME.finditer(text))
    # Also consider lower-case sentence subjects for case-folded inputs.
    candidates.extend(re.finditer(r"(?:^|(?<=[.!?])\s+)([a-z]+)(?=\s)", text))
    for m in candidates:
        if m.lastindex:
            start, end = m.span(1)
            name = m.group(1).casefold()
        else:
            start, end = m.span()
            name = _clean_name(m.group())
        if not name or name in _IGNORE or name in _FUNCTION:
            continue
        following = re.match(r"\s+([\w]+)\s+([\w]+)", text[end:])
        if not following:
            continue
        a, b = (s.casefold() for s in following.groups())
        if a in _FUNCTION or b in _FUNCTION or a in _IGNORE or b in _IGNORE:
            continue
        frames.setdefault(name, set()).add((a, b))
    return frames


def _role_conflict(question, source, lines):
    # Bind only a unique named subject with a shared informative predicate.
    names = _names(question)
    if not names:
        # Recover a case-folded name only when a delivered subject frame
        # supplies the same token in the question.
        known = set().union(*(_subject_frames(line["text"]).keys() for line in lines))
        names = {name for name in known if re.search(
            r"(?<!\w)" + re.escape(name) + r"(?!\w)", question, re.I)}
    if len(names) != 1:
        return False
    target = next(iter(names))
    if re.search(r"(?<!\w)" + re.escape(target) + r"(?!\w)", source, re.I):
        return False
    target_frames = set()
    for text in [question, *(line["text"] for line in lines)]:
        target_frames.update(_subject_frames(text).get(target, set()))
    return bool(target_frames and any(
        frames & target_frames for name, frames in _subject_frames(source).items()
        if name != target))


def read_rolebind(question, lines, infer_fn=None):
    result = joint_plan(question, lines, infer_fn)
    if result.get("invalid") or result.get("answer") is None:
        return result
    for i in result["evidence"]:
        source = lines[i]["text"]
        if _year_conflict(question, source) or _role_conflict(question, source, lines):
            return {"answer": None, "evidence": [], "tokens": result["tokens"]}
    return result
