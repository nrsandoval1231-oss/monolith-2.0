"""Answer-gap alignment with explicit trailing scope retained in the frame."""
import re

from answer_gap import _align, _frame, _key, _raw, _MODAL, _REF, _QUANTITIES
from slot_align import _requests

_ADJUNCT = {"in", "on", "during", "at", "under", "before", "after"}


def _scope_start(words):
    return next((i for i, w in enumerate(words)
                 if i >= 2 and w.casefold() in _ADJUNCT), len(words))


def _adjunct_frame(context, part):
    part = re.sub(r"^whom\b", "Who", part, flags=re.I)
    words = _raw(part)
    if len(words) >= 4 and words[0].casefold() == "how" and words[1].casefold() == "many":
        noun, body = words[2], words[3:]
        if context:
            body = [v for w in body for v in (_raw(context) if w.casefold() in {"it", "its"} else [w])]
        cut = _scope_start(body)
        return "number", _key(body[:cut] + [noun] + body[cut:]), cut
    frame = _frame(context, part)
    if not frame:
        return None
    kind, skeleton, pos = frame
    if pos == 0:
        return frame
    # Find the scope in the unstemmed frame so that prepositions survive.
    body = _raw(part)[1:]
    if context:
        body = [v for w in body for v in (_raw(context) if w.casefold() in {"it", "its"} else [w])]
    cut = _scope_start(body)
    if cut == len(body):
        return frame
    if (words[0].casefold() in {"what", "which"} and cut > 0
            and body[cut-1].casefold() in _QUANTITIES):
        kind = "number"
    return kind, skeleton, cut


def read_adjunct(question, lines):
    """Return source sentences only when the scoped gap has one valid fill."""
    context, parts = _requests(re.sub(r"\bwhom\b", "who", question, flags=re.I))
    trace = {"count": max(1, min(3, len(parts))), "tokens": 0, "invalid": False}
    empty = {"answer": None, "evidence": [], "tokens": 0, "countTrace": trace}
    if not 1 <= len(parts) <= 2:
        return empty
    frames = [_adjunct_frame(context, p) for p in parts]
    if any(not frame for frame in frames):
        return empty
    bindings = []
    for kind, skeleton, pos in frames:
        matches = {}
        for i, line in enumerate(lines):
            text = line.get("text", "")
            if not isinstance(text, str):
                continue
            previous = False
            for sentence in re.split(r"(?<=[.!?])\s+", text.strip()):
                if _REF.match(sentence) and previous and _MODAL.search(sentence):
                    return empty
                previous = _align(kind, skeleton, pos, sentence)
                if not previous:
                    continue
                if _MODAL.search(sentence) or sentence.endswith("?"):
                    return empty
                key = " ".join(sentence.casefold().split()).rstrip(".!?")
                matches.setdefault(key, {"text": sentence, "evidence": [i]})
        if len(matches) != 1:
            return empty
        bindings.append(next(iter(matches.values())))
    if len({b["text"].casefold() for b in bindings}) != len(bindings):
        return empty
    return {"answer": "; ".join(b["text"] for b in bindings),
            "evidence": sorted({b["evidence"][0] for b in bindings}),
            "bindings": bindings, "tokens": 0, "countTrace": trace}
