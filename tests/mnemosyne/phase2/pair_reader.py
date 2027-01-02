"""Compare post-abstention readers on non-temporal property questions."""
import re

from dispute_reader import read_dispute
from pair_frame import read_pair as frame
from pair_lex import read_pair as lexical

_TEMPORAL = re.compile(r"\b(?:\d{4}|yesterday|today|latest|previously|now|formerly)\b", re.I)
_DISPUTE = re.compile(r"\b(?:retract\w*|withdr\w*|withdrew|unconfirmed|revoke\w*|"
                      r"supersed\w*|correction|rescinded|disputed|reinstated|denied)\b", re.I)


def read_fallback(mode, question, lines):
    control = read_dispute(question, lines, scoped=True)
    if control.get("answer") or _TEMPORAL.search(question):
        return control
    if any(_DISPUTE.search(line.get("text", "")) for line in lines):
        return control
    if mode == "pairlex":
        return lexical(question, lines)
    if mode == "pairframe":
        return frame(question, lines)
    if mode != "pairagree":
        raise ValueError("unknown property reader")
    a, b = lexical(question, lines), frame(question, lines)
    if a.get("answer") and len(a.get("bindings", [])) == 2 and a["bindings"] == b.get("bindings"):
        return a
    return control
