"""A development retrieval policy. Ask for more context when state may have changed."""
import re

_STATE = re.compile(r"\b(?:current(?:ly)?|now|latest|updated?|still|most recent(?:ly)?|"
                    r"changed?|superseded|previous(?:ly)?|newest|retained)\b", re.I)
_REVISION = re.compile(r"\b(?:cancelled|canceled|instead|changed|replaced|correction|"
                       r"no longer|superseded|revised|forgotten|forget|discrepancy)\b", re.I)


def window(question, first_two):
    """The decision sees only text available at the smaller budget."""
    return 3 if _STATE.search(question) or any(_REVISION.search(s) for s in first_two) else 2
