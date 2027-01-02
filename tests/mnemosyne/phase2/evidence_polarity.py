"""Detect explicit negative polarity in cited assertions and adjacent corrections."""
import re

_NEGATED = re.compile(
    r"\b(?:was|were|is|are|did|does|do|has|have|had|could|would)\s+"
    r"(?:not|never)\b(?!\s+only\b)|\b(?:never|neither)\b|n['\u2019]t\b", re.I)
_REPORT_ERROR = re.compile(
    r"\b(?:report|claim|account|statement|identification|figure|record|entry|"
    r"assertion|description|attribution)\b.*?\b(?:was|were|is|are|proved|"
    r"turned out to be|has been|had been)\s+(?:mistaken|incorrect|wrong|false|"
    r"inaccurate|untrue|retracted|withdrawn|rescinded|invalidated|denied|disproved|refuted)\b",
    re.I)
_FALSE_THAT = re.compile(r"\b(?:false|untrue|incorrect|wrong|mistaken)\s+that\b", re.I)
_REFERENCE = re.compile(
    r"^(?:\s*(?:however|actually|correction|clarification|in fact|for the record)"
    r"\s*[:,]?\s*)?(?:(?:this|that|the (?:earlier|previous|preceding|original))\s+"
    r"(?:report|claim|account|statement|identification|figure|record|entry|assertion|detail)"
    r"|it|this|that)\b", re.I)
_CORRECTION = re.compile(r"^\s*(?:correction|clarification|actually|in fact)\s*[:,]", re.I)
_WORD = re.compile(r"[\w]+(?:['\u2019][\w]+)?")
_STOP = set("the a an it that this was were is are of for in on at by to actually "
            "correction clarification fact instead not but and rather earlier previous "
            "preceding original report claim account statement detail".split())


def _words(text):
    return {w.casefold() for w in _WORD.findall(text) if w.casefold() not in _STOP}


def _sentences(text):
    return [s.strip() for s in re.split(r"(?<=[.!?])\s+", text.strip()) if s.strip()]


def _negative_assertion(text):
    return bool(_NEGATED.search(text) or _REPORT_ERROR.search(text) or _FALSE_THAT.search(text))


def _overturned(sentence, claim):
    # A report with an explicit topic must concern this claim.
    topic = re.search(r"\b(?:report|claim|account|statement|record|entry|detail)"
                      r"\s+(?:about|of|on|for)\s+(.+?)\s+"
                      r"(?:was|is|were|has been)\b", sentence, re.I)
    if topic and not (_words(topic[1]) & _words(claim)):
        return False
    denial = re.match(r"\s*(?:it|that|this)\s+(?:was|is)\s+not\s+(.+?)[.!]?$", sentence, re.I)
    if denial:
        value = _words(denial[1])
        if value and (value <= _words(claim) or value <= {"true", "correct", "so"}):
            return True
    # A demonstrative reference explicitly ties the judgment to the preceding claim.
    if _REFERENCE.search(sentence) and (_REPORT_ERROR.search(sentence) or
            re.search(r"\b(?:was|were|is|are|proved|turned out to be)\s+"
                      r"(?:mistaken|incorrect|wrong|false|inaccurate|untrue|retracted|"
                      r"withdrawn|denied|disproved|refuted)\b", sentence, re.I) or
            re.search(r"\b(?:denied|retracted|withdrew|refuted|disputed)\s+(?:it|that|this)\b",
                      sentence, re.I)):
        return True
    if re.fullmatch(r"\s*(?:the\s+)?(?:author|source|witness)\s+(?:explicitly\s+)?"
                    r"(?:denied|retracted|disputed|refuted)\s+(?:that|this|the preceding)\s+"
                    r"(?:claim|report|statement|detail|identification)[.!]?\s*", sentence, re.I):
        return True
    if _CORRECTION.search(sentence):
        # Require a deictic reference or substantial repetition of the claim.
        def subject(s):
            s = _CORRECTION.sub("", s)
            m = re.match(r"\s*(.+?)\s+(?:was|were|is|are)\s+", s, re.I)
            return _words(m[1]) if m else set()

        same_subject = bool(subject(claim) and subject(claim) == subject(sentence))
        linked = _REFERENCE.search(sentence) or same_subject or len(_words(sentence) & _words(claim)) >= 2
        if linked and (_NEGATED.search(sentence) or _REPORT_ERROR.search(sentence)):
            return True
        if same_subject and _words(sentence) - _words(claim):
            return True
        if _REFERENCE.search(sentence) and re.search(r"\b(?:instead|rather|actually|in fact)\b", sentence, re.I):
            if _words(sentence) - _words(claim):
                return True
    return False


def conflicts(question, lines, result):
    """Return true only for explicit polarity problems in the cited claims."""
    if not isinstance(result, dict) or not result.get("answer"):
        return False
    bindings = result.get("bindings")
    if not isinstance(bindings, list):
        return False
    atoms = []
    for i, line in enumerate(lines):
        text = line.get("text", "") if isinstance(line, dict) else ""
        if isinstance(text, str):
            atoms.extend((i, s) for s in _sentences(text))
    for binding in bindings:
        if not isinstance(binding, dict):
            continue
        text = binding.get("text", "")
        cited = binding.get("evidence", [])
        if not isinstance(text, str) or not isinstance(cited, list):
            continue
        for claim in _sentences(text):
            # Match the cited sentence itself before inspecting its neighbors.
            for n, (index, sentence) in enumerate(atoms):
                if index not in cited or sentence.casefold() != claim.casefold():
                    continue
                if _negative_assertion(sentence):
                    return True
                if n + 1 >= len(atoms):
                    continue
                other, following = atoms[n + 1]
                if other != index:
                    # Adjacent delivered lines can cross a gap or a source boundary.
                    origin, target = lines[index], lines[other]
                    if (other != index + 1 or type(origin.get("turn")) is not int
                            or type(target.get("turn")) is not int
                            or not origin.get("date") or not origin.get("speaker")
                            or any(origin.get(k) != target.get(k) for k in ("turn", "speaker", "date"))):
                        continue
                if _overturned(following, sentence):
                    return True
    return False
