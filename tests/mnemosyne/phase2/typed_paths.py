"""Add explicit class constraints to the bounded identity proof reader."""
from collections import defaultdict
import re

from path_reader import _anchors, read_path

_NAME = r"[A-Z][\w-]*"
_CLASS = r"[a-z][a-z-]*"
_NP = rf"(?:[Tt]he\s+)?({_NAME})\s+({_CLASS})"
_DECL = re.compile(
    rf"^\s*{_NP}\s+(is also known as|was also known as|is called|also known as|aka|"
    rf"is not known as|is not also known as|is not called|is not|was not|"
    rf"might be|may be|could be|is possibly|is perhaps)\s+{_NP}[.!]?\s*$")
_MENTION = re.compile(rf"\b({_NAME})\s+({_CLASS})\b")
_NOT_CLASS = set("is are was were be been being also not might may could can has have had "
                 "will would should did does do and or in on at for from of to with "
                 "the a an as named called".split())
_POSITIVE = {"is also known as", "was also known as", "is called", "also known as", "aka"}


def _classes(text):
    return [(name.casefold(), cls.casefold()) for name, cls in _MENTION.findall(text)
            if cls not in _NOT_CLASS and name.casefold() not in _NOT_CLASS
            and name.casefold() not in {"the", "for", "what", "who", "when", "where", "how"}]


def read_typed(question, lines, *, parser=None):
    """Resolve typed aliases while keeping all original evidence positions."""
    declared = defaultdict(set)
    requested = dict(_classes(question))
    shadow = []
    for line in lines:
        match = _DECL.fullmatch(line["text"])
        if not match:
            shadow.append(dict(line))
            continue
        a, ca, relation, b, cb = match.groups()
        declared[a.casefold()].add(ca.casefold())
        declared[b.casefold()].add(cb.casefold())
        valid = (relation in _POSITIVE and ca == cb
                 and (a.casefold() not in requested or requested[a.casefold()] == ca)
                 and (b.casefold() not in requested or requested[b.casefold()] == cb))
        relation = "is also known as" if valid else "is not"
        shadow.append({**line, "text": f"{a} {relation} {b}."})
    # A name used with conflicting explicit classes cannot be an identity bridge.
    conflicts = {n for n, classes in declared.items() if len(classes) > 1
                 or (n in requested and requested[n] not in classes)}
    for i, line in enumerate(shadow):
        if any(name in conflicts for name in _anchors(line["text"])):
            # Keep the index and mark the name as a forbidden identity in path_reader.
            for name in _anchors(line["text"]):
                if name in conflicts:
                    shadow[i] = {**line, "text": f"{name.capitalize()} is not {name.capitalize()}."}
                    break
    result = read_path(question, shadow, parser=parser)
    for binding in result.get("bindings", ()):
        for name, cls in _classes(binding["text"]):
            expected = declared.get(name, set()) | ({requested[name]} if name in requested else set())
            if expected and cls not in expected:
                return {k: v for k, v in {**result, "answer": None, "evidence": []}.items()
                        if k != "bindings"}
    # The path reader returns literal claims from the shadow. No declaration is
    # eligible as a claim, so these must be identical to original source text.
    return result
