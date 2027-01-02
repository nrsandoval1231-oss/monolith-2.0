"""Conservative lexical matching of independent request frames to literal sentences."""
import re

from scope_parser import parse_scopes

_WORD = re.compile(r"[\w]+(?:['’][\w]+)?")
_SCOPE = re.compile(r"^(?:for|regarding|about|concerning|during|in)\s+([^,?]+),\s*(.*)$", re.I)
_FUNCTION = set("a an the is are was were be been being do does did has have had will would "
                "can could should must of to for in on at from by with and or please give "
                "list name identify provide describe explain show tell report me what which "
                "who when where why how many much its it their they his her he she this that "
                "there".split())
_COMMAND = re.compile(r"^(?:please\s+)?(?:give|list|name|identify|provide|describe|explain|"
                      r"show|tell|report)\b", re.I)
_NEGATIVE = re.compile(r"\b(?:not|never|neither|cannot|no longer|isn't|wasn't|didn't|"
                       r"might|perhaps|possibly|uncertain|alleged|if|unless)\b", re.I)
_NUMBER = re.compile(r"\b(?:\d+(?:\.\d+)?|zero|one|two|three|four|five|six|seven|eight|nine|"
                     r"ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|"
                     r"eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|"
                     r"ninety|hundred|thousand|million|billion)\b", re.I)
_TIME = re.compile(r"\b(?:\d{4}|monday|tuesday|wednesday|thursday|friday|saturday|sunday|"
                   r"january|february|march|april|may|june|july|august|september|october|"
                   r"november|december|yesterday|today|tomorrow|noon|midnight)\b", re.I)
_PLACE = re.compile(r"\b(?:in|at|from|near|inside|outside)\s+\w+", re.I)


def _stem(word):
    """Normalize common inflections without requiring a language model."""
    word = re.sub(r"['’]s$", "", word.casefold())
    if len(word) > 4 and word.endswith("ies"):
        word = word[:-3] + "y"
    elif len(word) > 5 and word.endswith("ing"):
        word = word[:-3]
        if len(word) > 2 and word[-1] == word[-2]:
            word = word[:-1]
    elif len(word) > 4 and word.endswith("ed"):
        word = word[:-2]
        if len(word) > 2 and word[-1] == word[-2]:
            word = word[:-1]
    elif len(word) > 3 and word.endswith("s") and not word.endswith("ss"):
        word = word[:-1]
    return word[:-1] if len(word) > 3 and word.endswith("e") else word


def _words(text):
    return [_stem(w) for w in _WORD.findall(text) if w.casefold() not in _FUNCTION]


def _frames(question):
    question = question.strip()
    scope = _SCOPE.match(question)
    shared, body = (scope[1], scope[2]) if scope else ("", question)
    # Complete interrogatives retain their own subjects.
    sentences = [p.strip() for p in re.split(r"(?<=\?)\s+", body) if p.strip()]
    if len(sentences) > 1:
        parts = sentences if all(p.endswith("?") for p in sentences) else []
    else:
        parts = parse_scopes(body)
    if not 1 <= len(parts) <= 2:
        return []
    frames = []
    for part in parts:
        part = re.sub(r"\b(?:it|its|they|their)\b",
                      lambda m: shared + ("'s" if m[0].casefold() in ("its", "their") else "")
                      if shared else m[0], part, flags=re.I)
        kind = re.match(r"^(?:please\s+)?(who|what|which|when|where|why|how)\b", part, re.I)
        if not kind and not _COMMAND.match(part) and len(parts) == 1:
            return []
        words = list(dict.fromkeys(_words(part)))
        scope_words = set(_words(shared))
        if not words:
            return []
        frames.append((kind[1].casefold() if kind else "command", part, words, scope_words))
    return frames


def _ordered(need, source):
    positions, start = [], 0
    for word in need:
        try:
            index = source.index(word, start)
        except ValueError:
            return None
        positions.append(index)
        start = index + 1
    return positions


def _match(frame, text):
    kind, part, need, scope = frame
    if _NEGATIVE.search(text):
        return False
    if (re.match(r"^(?:who|what|which|how\s+(?:many|much))\s+(?:did|does|do)\b", part, re.I)
            and re.search(r"\b(?:was|were|is|are|been)\s+\w+(?:ed|en)\s+by\b", text, re.I)):
        return False
    words = _words(text)
    if not scope <= set(words) or not set(need) <= set(words):
        return False
    # Named subjects must occur in the answer itself. Shared scope is never
    # inferred from an adjacent sentence.
    positions = _ordered(need, words)
    fronted = re.match(r"^(?:how\s+(?:many|much|long|often|far)|what|which)\s+(.+?)\s+(?:did|does|do|was|were|is|are|has|have|had)\b", part, re.I)
    if positions is None and fronted:
        head = _words(fronted[1])
        rest = [w for w in need if w not in head]
        positions = _ordered(rest + head, words)
    if positions is None:
        # Allow a property/subject inversion such as "budget of X" and "X's budget".
        if not re.search(r"\b(?:of|for)\b", part, re.I) or len(need) != 2:
            return False
        positions = _ordered(list(reversed(need)), words)
        if positions is None:
            return False
    if kind == "when":
        return bool(_TIME.search(text))
    if kind == "where":
        return bool(_PLACE.search(text)) and not bool(_TIME.fullmatch(text.strip()))
    if re.search(r"\bhow\s+(?:many|much|long|often|far)\b", part, re.I):
        return bool(_NUMBER.search(text))
    extra = set(words) - set(need) - scope
    if not extra:
        return False
    if kind == "who":
        inverted = bool(re.match(r"^who\s+(?:did|does|do|was|were|is|are|has|have|had)\b", part, re.I))
        return positions[-1] < len(words) - 1 if inverted else positions[0] > 0
    return True


def _sentences(lines):
    for index, line in enumerate(lines):
        for sentence in re.split(r"(?<=[.!?])\s+", line["text"]):
            sentence = sentence.strip()
            if sentence:
                yield index, sentence


def read_match(question, lines):
    """Require one distinct literal match per request, or abstain."""
    frames = _frames(question)
    count = len(frames)
    empty = {"answer": None, "evidence": [], "tokens": 0,
             "countTrace": {"count": count or 1, "tokens": 0, "invalid": False}}
    if count not in (1, 2):
        return empty
    sentences = list(_sentences(lines))
    chosen = []
    for frame in frames:
        matches = {}
        for index, sentence in sentences:
            if _NEGATIVE.search(sentence):
                # A matching denied or hypothetical proposition cannot be
                # silently discarded when a positive candidate also exists.
                unqualified = _NEGATIVE.sub("", sentence)
                if _match(frame, unqualified):
                    return empty
            if _match(frame, sentence):
                matches.setdefault(tuple(_words(sentence)), (index, sentence))
        if len(matches) != 1:
            return empty
        chosen.append(next(iter(matches.values())))
    if len({tuple(_words(text)) for _, text in chosen}) != count:
        return empty
    bindings = [{"text": text, "evidence": [index]} for index, text in chosen]
    return {**empty, "answer": "; ".join(b["text"] for b in bindings),
            "evidence": sorted({i for i, _ in chosen}), "bindings": bindings}