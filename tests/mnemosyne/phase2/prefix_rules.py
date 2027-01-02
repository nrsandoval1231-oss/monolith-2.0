"""Structural removal of nonsemantic discourse before explicit questions."""
import re

_WH = r"(?:who|whom|what|when|where|which|why|how)\b"
_QUESTION = re.compile(rf"^{_WH}", re.I)
_BREAK = re.compile(r"(?<=[.!?:])\s+")
_DISCOURSE = r"(?:(?:well|okay|ok|please|for context)[, ]+)?"
_CONTEXT = re.compile(
    rf"^{_DISCOURSE}(?:"
    r"i (?:have|have got|have some|have a few) (?:some |a few |the )?"
    r"(?:notes|records|documents|information)(?: (?:available|handy|here|to hand))?"
    r"|i (?:have|have got) (?:a|one) question"
    r"|i(?: am|['’]m) (?:trying|looking) to (?:understand|learn|find out)"
    r"|i (?:want|need|would like) to (?:know|understand|find out)"
    r"|i(?: would|['’]d) (?:prefer|like) (?:a |an )?(?:short|brief|concise|simple) answer"
    r"|i prefer (?:short|brief|concise|simple) answers"
    r"|(?:thank you|thanks|please)"
    r")[.!?:]$", re.I)
_FORMAT = re.compile(
    rf"^{_DISCOURSE}(?:please )?(?:answer|respond|reply) "
    r"(?:briefly|concisely|in brief|in (?:json|plain text|bullet points|one sentence))"
    r"[.!?:]$", re.I)
_REQUEST = re.compile(
    r"^(?:(?:please )?answer|(?:can|could|would) you (?:please )?answer) "
    r"(?:(?:the|this|the following|the next) )?questions?[.!?:]$", re.I)
_INLINE = re.compile(
    rf"^(?:(?:please )?(?:tell me|let me know)|"
    rf"(?:can|could|would) you (?:please )?(?:tell me|let me know)|"
    rf"i (?:want|need|would like) to (?:know|understand|find out)|"
    rf"i(?: am|['’]m) trying to (?:understand|find out))\s+(?={_WH})", re.I)
_MARKER = re.compile(rf"^(?:well|okay|ok|so|for context|in short),\s*(?={_WH})", re.I)
_SCOPE = re.compile(rf"^(?:for|in|on|at|during|regarding|about|as of|before|after|"
                    rf"under|if|unless|given)\b[^.!?]*?,\s*(?={_WH})", re.I)


def split_intro(question: str) -> str:
    """Remove recognized introductory clauses only when a question follows.

    Anything carrying a named source, fact, restriction, or extra request is
    left in place. The returned suffix retains all original scope and wording.
    """
    rest = question.strip()
    changed = False
    while rest:
        pieces = _BREAK.split(rest, maxsplit=1)
        if len(pieces) != 2 or not any(p.fullmatch(pieces[0]) for p in (_CONTEXT, _FORMAT, _REQUEST)):
            break
        rest = pieces[1].lstrip()
        changed = True
    for pattern in (_MARKER, _INLINE):
        inline = pattern.match(rest)
        if inline:
            rest = rest[inline.end():]
            changed = True
    scope = _SCOPE.match(rest)
    explicit = rest[scope.end():] if scope else rest
    return rest if changed and _QUESTION.match(explicit) else question
