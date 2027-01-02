"""Typed, conservative verifier for frozen extractive alignment proposals.

The grammar deliberately supports a narrow set of explicit question forms.
It does not infer semantic equivalence from shared entity class nouns.
"""
import re

from slot_align import _requests, _subjects, _stem

_WORDS = re.compile(r"[\w]+(?:['’][\w]+)?")
_MODAL = re.compile(
    r"\b(?:if|unless|might|could|would|will|shall|perhaps|possibly|likely|"
    r"expected|expects|planned|plans|proposed|scheduled|tentative|pending|uncertain|unknown|"
    r"unconfirmed|allegedly|not|never|false|retracted|withdrawn|superseded)\b|n['’]t\b|"
    r"\bmay\s+(?:be|have|start|end|lead|cost|reach|change|remain|include)\b|\bgoing to\b", re.I)
_NUMBER = re.compile(r"(?<![\w])\d+(?:[,.]\d+)*(?:\s*%|\b)|"
                     r"\b(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|"
                     r"eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|"
                     r"eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand)\b", re.I)
_DATE = re.compile(r"\b(?:\d{4}|\d{1,2}[/.-]\d{1,2}(?:[/.-]\d{2,4})?|"
                   r"\d{1,2}:\d{2}|january|february|march|april|may|june|july|august|"
                   r"september|october|november|december|monday|tuesday|wednesday|"
                   r"thursday|friday|saturday|sunday|yesterday|today|tomorrow)\b", re.I)
_QUANTITY = set("budget cost price capacity count size amount total number duration distance weight length height rate volume revenue population".split())
_AUX = set("is are was were do does did has have had".split())
_CLASS = set("project team company organization programme program system product department service facility group initiative".split())
_LINK = _CLASS | _AUX | set("a an the s annual monthly yearly estimated total approved revised final initial current operating capital".split())
_REFERENCE = re.compile(r"^(?:this|that|the (?:earlier|previous|original))\s+"
                        r"(?:claim|figure|estimate|value|statement|assignment|report|number|assertion)\b", re.I)


def _tokens(text):
    return [re.sub(r"['’]s$", "", w.casefold()) for w in _WORDS.findall(text)]


def _frame(context, part):
    """Return (type, relation stem, subject names, expected subject side)."""
    names = _subjects(context, part)
    if not names:
        return None
    raw = _WORDS.findall(part)
    lower = [w.casefold() for w in raw]
    if not lower:
        return None
    head = lower[0]
    if head not in {"who", "what", "when", "where", "which", "how"}:
        return None
    # Possessive property, e.g. "What was X's budget?"
    for i, w in enumerate(lower[:-1]):
        if re.search(r"['’]s$", w) and re.sub(r"['’]s$", "", w) in names:
            j = i + 1
            while j + 1 < len(lower) and lower[j] in _LINK - _CLASS:
                j += 1
            prop = lower[j]
            if prop in _CLASS or prop in _AUX:
                return None
            kind = "quantity" if prop in _QUANTITY else "property"
            if head in {"when", "where"}:
                kind = head
            return kind, _stem(prop), names, "property"
    # Explicit property of named subject, e.g. "What was the budget of X?"
    m = re.match(r"^(?:what|which)\s+(?:is|are|was|were)\s+(?:the\s+)?"
                 r"([\w-]+)\s+(?:of|for)\s+", part, re.I)
    if m and m[1].lower() not in _CLASS:
        prop = m[1].lower()
        return ("quantity" if prop in _QUANTITY else "property", _stem(prop), names, "property")
    # Subject/object event questions. Require a verb directly adjacent to the
    # question word or after the named subject and auxiliary.
    if head == "how" and len(lower) > 2 and lower[1] == "many":
        prop = lower[2]
        if prop in _CLASS:
            return None
        return "quantity", _stem(prop), names, "property"
    if head in {"who", "what"} and len(lower) > 1 and lower[1] not in _AUX:
        return "person" if head == "who" else "event", _stem(lower[1]), names, "after"
    if head in {"when", "where", "who"} and len(lower) > 3 and lower[1] in _AUX:
        for i in range(2, len(lower) - 1):
            if lower[i] in names:
                j = i + 1
                if lower[j] in _CLASS:
                    j += 1
                if j < len(lower) and lower[j] not in _AUX:
                    return head, _stem(lower[j]), names, "before"
    return None


def _sentences(text):
    return [s.strip() for s in re.split(r"(?<=[.!?])\s+", text.strip()) if s.strip()]


def _normal(text):
    return " ".join(text.casefold().split()).rstrip(".!?")


def _role_ok(tokens, relation, names, side):
    ri = [i for i, w in enumerate(tokens) if _stem(w) == relation]
    ni = [i for i, w in enumerate(tokens) if w in names]
    if len(ri) != 1 or not ni:
        return False
    r = ri[0]
    if side == "after":
        return all(i > r for i in ni) and not ("by" in tokens[r + 1:r + 3])
    if side == "before":
        return all(i < r for i in ni)
    if all(i < r for i in ni):
        return all(w in _LINK for w in tokens[max(ni) + 1:r])
    # In a property-of-subject form the subject must follow an explicit
    # preposition immediately after the property.
    return (all(i > r for i in ni) and r + 1 < len(tokens)
            and tokens[r + 1] in {"of", "for"})


def _value_ok(kind, tokens, text, relation, names):
    ri = next(i for i, w in enumerate(tokens) if _stem(w) == relation)
    tail = tokens[ri + 1:]
    if kind == "quantity":
        # Do not count the named subject's identifier or a bare calendar year
        # as the requested quantity.
        prefix = {"is", "are", "was", "were", "of", "at", "set", "equals", "equal", "to", "totaled", "totalled"}
        while tail and tail[0] in prefix:
            tail = tail[1:]
        if not tail:
            return False
        return (bool(_NUMBER.fullmatch(tail[0]))
                and not re.fullmatch(r"(?:19|20)\d{2}", tail[0]))
    if kind == "when":
        return bool(_DATE.search(" ".join(tail)))
    if kind == "where":
        return any(w in {"in", "at", "near", "from", "to"} and
                   i + 1 < len(tail) and tail[i + 1] not in names
                   for i, w in enumerate(tail))
    if kind == "person":
        raw = _WORDS.findall(text)
        return any(w[0].isupper() and w.casefold() not in names
                   and w.casefold() not in {"the", "a", "an"}
                   for w in raw[:ri])
    return any(w not in _AUX | {"of", "for", "the", "a", "an", "by"} | names
               for w in tail)


def verify_typed(question, lines, proposal):
    """Return (original reply or abstention, diagnostic reason)."""
    if not proposal.get("answer"):
        return proposal, "no_proposal"

    def reject(reason):
        return ({"answer": None, "evidence": [], "tokens": proposal.get("tokens", 0),
                 "countTrace": proposal["countTrace"]}, reason)

    context, parts = _requests(question)
    bindings, evidence = proposal.get("bindings", []), proposal.get("evidence", [])
    if (not 1 <= len(parts) <= 2 or len(bindings) != len(parts) or not evidence
            or any(type(i) is not int or not 0 <= i < len(lines) for i in evidence)
            or len(set(evidence)) != len(evidence)
            or "; ".join(b.get("text", "") for b in bindings) != proposal["answer"]):
        return reject("invalid_proposal")
    used = set()
    for part, binding in zip(parts, bindings):
        frame = _frame(context, part)
        if not frame:
            return reject("unsupported_question")
        kind, relation, names, side = frame
        cited, text = binding.get("evidence", []), binding.get("text", "")
        if (len(cited) != 1 or type(cited[0]) is not int or cited[0] not in evidence
                or not isinstance(text, str)
                or not any(_normal(text) == _normal(s)
                           for s in _sentences(lines[cited[0]].get("text", "")))):
            return reject("invalid_citation")
        used.add(cited[0])
        tokens = _tokens(text)
        if _MODAL.search(text):
            return reject("uncertain")
        context_tokens = set(_tokens(context))
        if (not names <= set(tokens) or not context_tokens <= set(tokens)
                or not _role_ok(tokens, relation, names, side)):
            return reject("role_mismatch")
        if not _value_ok(kind, tokens, text, relation, names):
            return reject("missing_typed_value")
        for line in lines:
            source = line.get("text", "")
            if not isinstance(source, str):
                continue
            local = False
            for sentence in _sentences(source):
                if _REFERENCE.match(sentence):
                    if local and _MODAL.search(sentence):
                        return reject("contrary_evidence")
                    continue
                other = _tokens(sentence)
                local = names <= set(other) and any(_stem(w) == relation for w in other)
                if not local or _normal(sentence) == _normal(text):
                    continue
                if _MODAL.search(sentence) or not _role_ok(other, relation, names, side):
                    return reject("contrary_evidence")
                # Distinct literal statements with the same subject/relation
                # may be conflicting. Do not silently select one.
                if set(other) != set(tokens):
                    return reject("contrary_evidence")
    if used != set(evidence):
        return reject("invalid_citation")
    return proposal, "verified"
