"""Conservative checks on the sources selected by the frozen joint reader."""
import re

from joint_plan import joint_plan

_YEAR = re.compile(r"\b(?:19|20)\d{2}\b")
_UNCERTAIN = re.compile(r"\b(?:before|after|between|since|until|earlier|later|"
                        r"around|during|prior|next|last|versus|vs|through|or)\b|"
                        r"\d\s*[-–—/]\s*\d", re.I)
_NAME = re.compile(r"\b[A-Z][a-z]+(?:\s+[A-Z][a-z]+)*\b")
_NON_NAMES = frozenset("Who What When Where Which Why How Is Are Was Were Do Does Did "
                       "Can Could Will Would Has Have Had Should The A An In On "
                       "Please Tell Explain Describe Identify Find Give Show List "
                       "For At From By To Of And Or Correction Monday Tuesday Wednesday "
                       "Thursday Friday Saturday Sunday January February March April "
                       "May June July August September October November December".split())


def _year_conflict(question, text):
    years = set(_YEAR.findall(question))
    if len(years) != 1 or _UNCERTAIN.search(question):
        return False
    source_years = set(_YEAR.findall(text))
    return len(source_years) == 1 and years.isdisjoint(source_years)


def _names(text):
    return {match.group().casefold() for match in _NAME.finditer(text)
            if match.group() not in _NON_NAMES}


def _contains(text, phrase):
    return re.search(r"(?<!\w)" + re.escape(phrase) + r"(?!\w)", text, re.I) is not None


def _entity_conflict(question, selected, lines):
    # Require an explicit question name and a competing name found in the
    # delivered sources. Ambiguous or shared mentions remain undecided.
    targets = _names(question)
    if len(targets) != 1:
        return False
    target = next(iter(targets))
    if _contains(selected, target):
        return False
    if not any(_contains(line["text"], target) for line in lines):
        return False
    competitors = set().union(*(_names(line["text"]) for line in lines)) - targets
    # Require the same neighboring word around the names in a target-bearing
    # source or question and the selected source. A capitalized answer alone
    # is insufficient evidence of a competing subject.
    def contexts(text, name):
        pattern = r"(?<!\w)" + re.escape(name) + r"(?!\w)"
        found = set()
        for match in re.finditer(pattern, text, re.I):
            before = re.findall(r"\w+", text[:match.start()].casefold())
            after = re.findall(r"\w+", text[match.end():].casefold())
            if before and text[:match.start()].rstrip()[-1:] not in ".?!:;":
                found.add(("before", before[-1]))
            if after and text[match.end():].lstrip()[:1] not in ".?!:;":
                found.add(("after", after[0]))
        return found

    target_context = contexts(question, target)
    for line in lines:
        target_context.update(contexts(line["text"], target))
    return any(_contains(selected, name) and bool(target_context & contexts(selected, name))
               for name in competitors)


def read_bound(mode, question, lines, infer_fn=None):
    if mode not in ("yearcheck", "bound"):
        raise ValueError("unknown bound reader mode")
    result = joint_plan(question, lines, infer_fn)
    if result.get("invalid") or result.get("answer") is None:
        return result
    for index in result["evidence"]:
        text = lines[index]["text"]
        if _year_conflict(question, text) or (
                mode == "bound" and _entity_conflict(question, text, lines)):
            return {"answer": None, "evidence": [], "tokens": result["tokens"]}
    return result
