"""Deterministic naive Bayes request-pair classifier trained on synthetic grammar."""
import collections
import math
import re


# Keep grammatical words and property heads; normalize other words so that
# invented names do not become predictors.
_WORDS = frozenset("""
who what when where which why how is are was were do does did can could will
would has have had should the a an its their his her of for in on at to from
with by about regarding concerning and or also as than between both please
tell me give list describe identify explain name names owner owners deadline
date dates time times location locations cost costs budget status size length
duration capacity address purpose author director founder start end launch
happened happen located based responsible work works report reports research
design development sales marketing operations finance support history culture
safety quality control risk management research
""".split())


def _features(question):
    tokens = re.findall(r"[a-z]+|[?.;,]", question.casefold())
    normalized = [word if word in _WORDS or word in "?.;," else "x" for word in tokens]
    features = set()
    padded = ["^", *normalized, "$"]
    for n in (1, 2, 3):
        features.update(tuple(padded[i:i+n]) for i in range(len(padded) - n + 1))
    features.add(("question_marks", str(min(3, question.count("?")))))
    return features


def _examples():
    # Independent synthetic examples, with matched subjects in both classes.
    subjects = ("Neral", "Vessa", "Tovin", "the amber gallery", "the cedar society",
                "the violet workshop", "the copper council", "the willow studio")
    properties = ("owner", "deadline", "location", "budget", "status", "purpose",
                  "start date", "capacity", "address", "director")
    for subject in subjects:
        for prop in properties:
            yield 0, f"What is the {prop} of {subject}?"
            yield 0, f"Please tell me the {prop} for {subject}."
            yield 0, f"Who is responsible for the {prop} of {subject}?"
        for a, b in zip(properties, properties[1:] + properties[:1]):
            yield 1, f"What are the {a} and {b} of {subject}?"
            yield 1, f"Tell me the {a} and the {b} for {subject}."
            yield 1, f"What is the {a} of {subject}, and what is the {b}?"
            yield 1, f"Who owns {subject} and when is the {b}?"
        for left, right in (("research", "development"), ("sales", "marketing"),
                            ("design", "operations"), ("safety", "quality")):
            yield 0, f"What is the budget for {subject} and its {left} and {right} teams?"
            yield 0, f"Who leads the {left} and {right} group at {subject}?"
            yield 0, f"Where does {subject} work with {left} and {right}?"
            yield 1, f"Who leads {left} and who leads {right} at {subject}?"
        yield 0, f"When did {subject} launch?"
        yield 0, f"Where is {subject} based?"
        yield 0, f"What is the difference between {subject} and Neral?"
        yield 0, f"Who owns {subject} or its parent?"
        yield 1, f"When did {subject} launch? Where is it based?"
        yield 1, f"Who owns {subject}? What is its budget?"
        yield 1, f"Where is {subject} based and when did it launch?"
        yield 1, f"Who owns {subject} and where is it located?"
        yield 1, f"What is the cost of {subject} and what is its capacity?"


def _train():
    counts = [collections.Counter(), collections.Counter()]
    totals = [0, 0]
    vocabulary = set()
    for label, question in _examples():
        features = _features(question)
        counts[label].update(features)
        totals[label] += 1
        vocabulary.update(features)
    # Bernoulli naive Bayes with Laplace smoothing. Precompute the absent
    # feature contribution so prediction only visits features present in input.
    base = 0.0
    weights = {}
    for feature in sorted(vocabulary):
        p0 = (counts[0][feature] + 1) / (totals[0] + 2)
        p1 = (counts[1][feature] + 1) / (totals[1] + 2)
        absent = math.log1p(-p1) - math.log1p(-p0)
        base += absent
        weights[feature] = math.log(p1 / p0) - math.log1p(-p1) + math.log1p(-p0)
    return base + math.log((totals[1] + 1) / (totals[0] + 1)), weights


_BASE, _WEIGHTS = _train()


def predict_pair(question) -> bool:
    """Return whether the question requests two distinct facts."""
    # Sort to make floating point summation stable across hash seeds.
    return _BASE + sum(_WEIGHTS.get(feature, 0.0) for feature in sorted(_features(question))) > 0
