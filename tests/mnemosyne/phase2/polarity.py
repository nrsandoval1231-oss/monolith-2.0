"""Exact scoped polarity veto for the offline open reader."""
import re

from open_frames import _open_atoms, _stem, read_open

_CONTRACTIONS = {
    "can't": "can not", "cannot": "can not", "won't": "will not",
    "didn't": "did not", "doesn't": "does not", "don't": "do not",
    "isn't": "is not", "aren't": "are not", "wasn't": "was not",
    "weren't": "were not", "hasn't": "has not", "haven't": "have not",
    "hadn't": "had not", "couldn't": "could not", "wouldn't": "would not",
    "shouldn't": "should not",
}
_NEG = re.compile(r"\b(?:not|never)\b", re.I)
_AUX = {"do", "does", "did", "is", "are", "was", "were", "be", "been",
        "has", "have", "had"}
_ARTICLES = {"a", "an", "the"}


def _proposition(text):
    text = text.casefold().replace("’", "'")
    for contracted, expanded in _CONTRACTIONS.items():
        text = re.sub(r"\b" + re.escape(contracted) + r"\b", expanded, text)
    # "not only" is additive and does not assert the negative proposition.
    if re.search(r"\bnot\s+only\b", text):
        return None
    negative = bool(_NEG.search(text))
    words = re.findall(r"[\w]+(?:'[\w]+)?", text)
    key = tuple(_stem(w) for w in words
                if w not in _AUX and w not in _ARTICLES and w not in {"not", "never"})
    return key, negative


def read_guarded(question, lines):
    """Abstain when a selected literal claim has an exact negative counterpart."""
    result = read_open("openframe", question, lines)
    if result["answer"] is None:
        return result
    atoms, _ = _open_atoms(lines)
    negatives = set()
    for atom in atoms:
        proposition = _proposition(atom["text"])
        if proposition and proposition[1] and proposition[0]:
            negatives.add(proposition[0])
    for binding in result.get("bindings", []):
        proposition = _proposition(binding["text"])
        if proposition and not proposition[1] and proposition[0] in negatives:
            return {"answer": None, "evidence": [], "tokens": result["tokens"],
                    "countTrace": result["countTrace"]}
    return result
