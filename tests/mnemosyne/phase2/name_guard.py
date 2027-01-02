"""Verify graph bindings against names extracted from the question alone."""
import re

from evidence_graph import read_graph

_NAME = re.compile(r"\b[A-Z][A-Za-z0-9]*(?:[-][A-Za-z0-9]+)*(?:['’]s)?\b")
_FRAME = frozenset("what which who when where why how give tell list name identify provide explain describe compare please for about regarding concerning in on at the a an is are was were do does did can could will would has have had and or its their his her it they he she as of".split())


def _names(question):
    return frozenset(re.sub(r"['’]s$", "", m.group()).casefold()
                     for m in _NAME.finditer(question)
                     if re.sub(r"['’]s$", "", m.group()).casefold() not in _FRAME)


def read_named(question, lines):
    names = _names(question)
    result = read_graph("graphstrict", question, lines)
    if not result.get("answer"):
        return result
    if not names or any(not names <= _names(binding["text"]) for binding in result["bindings"]):
        return {"answer": None, "evidence": [], "tokens": 0, "countTrace": result["countTrace"]}
    return result
