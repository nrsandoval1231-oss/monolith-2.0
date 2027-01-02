"""Small authored multinomial Naive Bayes prefix classifier.

TRAIN contains (label, sentence) pairs. Label 0 means substantive scope or
another task, label 1 means discourse/request/format framing. These examples
are authored for training only. No runtime data updates the model.
"""
from collections import Counter
import math
import re

TRAIN = (
    (1, "Let me phrase this as a question."),
    (1, "I have a question for you."),
    (1, "Here is the question I want to ask."),
    (1, "I would appreciate a clear answer."),
    (1, "Please keep the answer concise."),
    (1, "Please answer in a short paragraph."),
    (1, "Use bullet points for the answer."),
    (1, "A brief response would be helpful."),
    (1, "Please write a concise response."),
    (1, "I will ask the question now."),
    (1, "Let us get to the question."),
    (1, "This is my question."),
    (1, "Please give a straightforward answer."),
    (1, "A simple answer is fine."),
    (1, "I have a quick question."),
    (1, "Here comes my question."),
    (1, "For clarity please answer briefly."),
    (1, "Please respond in a few words."),
    (1, "A concise response is appreciated."),
    (1, "Let me ask a question now."),
    (0, "Consider only the records from the archive."),
    (0, "Use the revised figures instead of the originals."),
    (0, "The figures refer to the northern office."),
    (0, "Exclude records created before the audit."),
    (0, "The owner approved the first proposal."),
    (0, "The reviewer did not confirm the statement."),
    (0, "If the request was denied use the earlier decision."),
    (0, "Unless the report was signed ignore the estimate."),
    (0, "The second speaker described a different project."),
    (0, "Only consider events after the meeting."),
    (0, "The date is the date of approval."),
    (0, "The question concerns the primary account."),
    (0, "Answer using the most recent revision."),
    (0, "Do not include the preliminary findings."),
    (0, "The count applies to active members."),
    (0, "Use the manager's decision rather than the author's."),
    (0, "The statement was withdrawn after review."),
    (0, "Use only citations from the original report."),
    (0, "Provide the answer in the order of approval."),
    (0, "The answer must distinguish the two contracts."),
)

_WORD = re.compile(r"[a-z]+(?:['\u2019][a-z]+)?|\d+", re.I)
_SPLIT = re.compile(r"^([^.!?\r\n]+[.!])\s+((?:who|whom|what|when|where|which|why|how)\b.*\?)$",
                    re.I | re.S)
_PROTECT = re.compile(
    r"\b(?:if|unless|when|before|after|until|since|during|between|except|only|"
    r"not|never|no|without|rather|instead|must|should|may|might|could|would|"
    r"because|provided|assuming|suppose|whether|under|earlier|later|latest|original|revised|recent|"
    r"first|second|third|last|"
    r"owner|reviewer|speaker|author|manager|user|assistant|director|"
    r"exclude|include|cite|citation|evidence|source|compare|list|"
    r"approval|denied|approved|conditional|unless|respectively)\b|"
    r"\d|n['\u2019]t\b", re.I)
_INITIAL = {"let", "i", "here", "please", "use", "a", "this", "for", "we", "the"}


def _features(text):
    words = [w.casefold() for w in _WORD.findall(text)]
    return words + [a + "_" + b for a, b in zip(words, words[1:])]


def _fit():
    counts = [Counter(), Counter()]
    documents = [0, 0]
    for label, sentence in TRAIN:
        counts[label].update(_features(sentence))
        documents[label] += 1
    vocabulary = set(counts[0]) | set(counts[1])
    totals = [sum(c.values()) for c in counts]
    return counts, documents, vocabulary, totals


_COUNTS, _DOCUMENTS, _VOCAB, _TOTALS = _fit()
_SAFE_WORDS = {w.casefold() for label, text in TRAIN if label == 1
               for w in _WORD.findall(text)}


def _score(text):
    features = [f for f in _features(text) if f in _VOCAB]
    return [math.log(_DOCUMENTS[label] / sum(_DOCUMENTS)) +
            sum(math.log((_COUNTS[label][f] + 1) /
                         (_TOTALS[label] + len(_VOCAB))) for f in features)
            for label in (0, 1)]


def _protected(sentence):
    if _PROTECT.search(sentence):
        return True
    words = _WORD.findall(sentence)
    if not words or words[0].casefold() not in _INITIAL:
        return True
    # Preserve names and acronyms anywhere after the sentence starter.
    if any(w[0].isupper() for w in words[1:]):
        return True
    # Unknown words may encode an unseen restriction or another request.
    return any(w.casefold() not in _SAFE_WORDS for w in words)


def normalize(question, *, safe=True):
    """Remove a confidently nonsemantic leading sentence before a wh-question.

    safe=True requires a known discourse vocabulary and hard scope checks.
    safe=False is an exploratory classifier-only comparison.
    """
    match = _SPLIT.fullmatch(question.strip())
    if not match:
        return question
    prefix, body = match.groups()
    if safe and _protected(prefix):
        return question
    scores = _score(prefix)
    if scores[1] - scores[0] < 2.5:
        return question
    return body
