"""Detect explicit local contradictions of affirmative extracted bindings."""
import re

_SENT = re.compile(r"(?<=[.!?])\s+|[\r\n]+")
_WORD = re.compile(r"[\w]+(?:['’]s)?", re.UNICODE)
_CUE = re.compile(
    r"\b(?:incorrect|wrong|false|mistaken|mistakenly|inaccurate|error|"
    r"untrue|denied|denies|deny|not true|not correct|not accurate|"
    r"did not|does not|was not|is not|were not|wasn['’]t|isn['’]t|"
    r"didn['’]t|doesn['’]t|never)\b", re.I)
_REF = re.compile(
    r"^(?:however[, ]+|but[, ]+|actually[, ]+|in fact[, ]+)?"
    r"(?:it|that|this|he|she|they|the (?:claim|statement|figure|report|"
    r"value|identification|assertion|answer)|that (?:claim|statement|figure|"
    r"report|value|identification|assertion|answer))\b", re.I)
_REPORT = re.compile(
    r"^.+?\b(?:said|says|reported|reports|confirmed|confirms|verified|"
    r"verifies|stated|states|found|finds|showed|shows|indicated|indicates|"
    r"claimed|claims)\s*(?:that\s+|:\s*)(.+)$", re.I)
_VERB = re.compile(
    r"\b(?:is|are|was|were|has|have|had|owns|owned|leads|led|runs|ran|"
    r"serves|served|manages|managed|works|worked|lives|lived|uses|used|"
    r"contains|contained|costs|cost|weighs|weighed|measures|measured|"
    r"opened|opens|began|starts|started|ended|ends|holds|held|won|wins|"
    r"became|becomes|located|based|appointed|named)\b", re.I)
_QUAL = re.compile(r"\b(?:if|might|may|could|would|perhaps|possibly|whether|"
                   r"allegedly|proposed|expected|planned|forecast)\b", re.I)
_EMBED = re.compile(r"\b(?:claim|statement|assertion|report|belief)\s+that\s+(.+?)"
                    r"\s+(?:is|was|proved|remains)\s+(?:incorrect|wrong|false|mistaken|inaccurate|untrue)\b", re.I)
_MISTAKEN = re.compile(r"\b(?:mistakenly|incorrectly|falsely)\s+"
                       r"(?:reported|stated|claimed|asserted|believed)\s+that\s+(.+)", re.I)
_VERDICT = re.compile(r"\b(?:incorrect|wrong|false|mistaken|inaccurate|untrue|"
                      r"not true|not correct|not accurate)\b", re.I)
_EXPLICIT_REF = re.compile(r"^(?:however[, ]+)?(?:that|the earlier|the preceding|the original)\s+"
                           r"(?:claim|statement|figure|report|value|identification|assertion)\b", re.I)


def _words(s):
    return tuple(w.casefold() for w in _WORD.findall(s))


def _body(s):
    s = s.strip(" .!\t")
    report = _REPORT.match(s)
    return report[1].strip(" .!") if report else s


def _frame(s):
    """Return subject/predicate prefix and asserted value when explicit."""
    s = _body(s)
    match = _VERB.search(s)
    if not match or not s[:match.start()].strip() or not s[match.end():].strip():
        return None
    return _words(s[:match.end()]), _words(s[match.end():])


def _denies_reference(sentence, value):
    if not _REF.search(sentence) or _QUAL.search(sentence):
        return False
    if _VERDICT.search(sentence):
        return True
    return bool(_CUE.search(sentence) and value and
                any(word in _words(sentence) for word in value))


def conflicts(question, lines, result):
    """True only for explicit denial or distinct values of the same claim."""
    if not result.get("answer"):
        return False
    bindings = result.get("bindings") or [{"text": result["answer"],
                                          "evidence": result.get("evidence", [])}]
    for binding in bindings:
        claim = binding.get("text", "")
        frame = _frame(claim)
        if not frame:
            continue
        prefix, value = frame
        if not prefix or not value:
            continue
        recent_claim = 0
        for i, line in enumerate(lines):
            text = line.get("text", "")
            if not isinstance(text, str):
                continue
            sentences = [s.strip() for s in _SENT.split(text) if s.strip()]
            previous_claim = False
            for sentence in sentences:
                body = _body(sentence)
                embedded = _EMBED.search(sentence)
                if embedded and _words(embedded[1]) == _words(claim.strip(" .!")):
                    return True
                mistaken = _MISTAKEN.search(sentence)
                if mistaken and _words(mistaken[1]) == _words(claim.strip(" .!")):
                    return True
                if recent_claim and _EXPLICIT_REF.search(sentence) and _denies_reference(sentence, value):
                    return True
                other = _frame(body)
                words = _words(body)
                # Compare the same subject and relation only. A different
                # assertion about another property is not counterevidence.
                if other and other[0] == prefix:
                    if _CUE.search(body):
                        if not _QUAL.search(body):
                            return True
                    elif not _QUAL.search(body) and other[1] != value:
                        # Shared leading value words can be elaboration.
                        n = min(len(other[1]), len(value))
                        if other[1][:n] != value[:n]:
                            return True
                    previous_claim = other[1] == value
                    recent_claim = 2 if previous_claim else 0
                    continue
                # Local pronouns and references can deny the preceding claim.
                if previous_claim and _denies_reference(sentence, value):
                    return True
                if _words(claim.strip(" .!")) == words:
                    previous_claim = True
                else:
                    previous_claim = False
                recent_claim = 2 if previous_claim else max(0, recent_claim - 1)
            # An explicit anaphoric denial at the start of a following line
            # can refer to the immediately preceding cited assertion.
            if previous_claim and i + 1 < len(lines):
                nxt = lines[i + 1].get("text", "")
                if isinstance(nxt, str):
                    first = _SENT.split(nxt.strip(), maxsplit=1)[0]
                    if _denies_reference(first, value):
                        return True
    return False
