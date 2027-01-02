"""A small lexical baseline for coordinated fact requests."""
import re

_WH = {"who", "what", "when", "where", "why", "how", "which", "whose"}
_AUX = {"is", "are", "was", "were", "do", "does", "did", "has", "have", "had",
        "can", "could", "will", "would", "should", "must"}
_DETERMINERS = {"the", "a", "an", "my", "our", "your", "his", "her", "their"}


def predicts_pair(question: str) -> bool:
    """Estimate whether a conjunction joins two independently asked facts."""
    words = re.findall(r"[a-z]+(?:'[a-z]+)?", question.lower())
    for i, word in enumerate(words):
        if word not in {"and", "or"} or i < 2 or i >= len(words) - 1:
            continue
        left, right = words[:i], words[i + 1:]
        if left[0] not in _WH:
            continue
        # A second interrogative followed by a clause is strong evidence.
        if right[0] in _WH and len(right) >= 3:
            return True
        # Coordinated auxiliary clauses can share the initial interrogative.
        if right[0] in _AUX and len(right) >= 3 and any(w in _AUX for w in left[1:]):
            return True
        # Compare noun phrases following a shared predicate. Repeated
        # determiners and a predicate on the left suggest parallel objects.
        if right[0] in _DETERMINERS and len(right) >= 2:
            predicates = [j for j, w in enumerate(left[1:], 1) if w in _AUX]
            if predicates:
                start = predicates[-1] + 1
                phrase = left[start:]
                if len(phrase) >= 2 and phrase[0] in _DETERMINERS:
                    if abs(len(phrase) - len(right)) <= 2:
                        return True
    return False
