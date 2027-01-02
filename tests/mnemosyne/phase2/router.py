"""Small Bernoulli Naive Bayes router trained on synthetic routing examples only."""
from collections import Counter
from functools import lru_cache
import hashlib
import json
import math
import re

from compact import compact
from grounded import grounded
from local_llm import infer

VERSION = "synthetic-routing-v1"
UNCERTAIN = re.compile(r"\b(?:unsure|uncertain|unknown|unclear|maybe|perhaps|not sure|don.t know|unconfirmed)\b", re.I)
RESOLVED = re.compile(r"\b(?:confirmed|verified|correction|corrected|clarified|finally|confirmed that|resolved)\b", re.I)
IDENTITY = re.compile(r"\b(?:same person|which one|two people|another person|different people|not the same|who exactly)\b", re.I)
MULTI = re.compile(r"\b(?:and why|and when|and where|and who|as well as|both|respectively)\b|\?.+\?", re.I)
COMPLEX = re.compile(r"\b(?:would have|could have|hypothetically|suppose|why did|why was|what if)\b", re.I)


def features(question, lines):
    """Binary features describe routing difficulty without producing an answer."""
    text = [line["text"] for line in lines]
    flags = set()
    for label, pattern in (("uncertain", UNCERTAIN), ("identity", IDENTITY)):
        if any(pattern.search(t) for t in text) or pattern.search(question):
            flags.add(label)
    uncertain_at = [i for i, t in enumerate(text) if UNCERTAIN.search(t)]
    resolved_at = [i for i, t in enumerate(text) if RESOLVED.search(t)
                   and not UNCERTAIN.search(t)]
    if uncertain_at:
        if resolved_at and max(resolved_at) > max(uncertain_at):
            flags.add("uncertainty_resolved")
        else:
            flags.add("uncertainty_open")
    if IDENTITY.search(question):
        flags.add("identity_question")
    if MULTI.search(question):
        flags.add("multipart")
    if COMPLEX.search(question):
        flags.add("complex_question")
    if "identity" in flags and resolved_at and (not uncertain_at or max(resolved_at) > max(uncertain_at)):
        flags.add("identity_clarified")
    if "uncertainty_resolved" in flags and "identity_clarified" not in flags:
        flags.add("resolved_without_identity")
    if not flags:
        flags.add("ordinary")
    return frozenset(flags)


def training_examples():
    """Hand-authored synthetic templates, independent of any evaluation corpus."""
    examples = []
    names = ("Piper", "Morgan", "Rowan", "Ellis")
    for name in names:
        ordinary = f"{name} chaired the pottery club."
        unsure = f"I am not sure who chaired the pottery club with {name}."
        confirmed = f"Confirmed that {name} chaired the pottery club."
        ambiguous = f"Two people share the name {name}."
        clarified = f"Clarified: the {name} who paints is the chair."
        for q, history, label in (
            ("Who chaired the pottery club?", [ordinary], "grounded"),
            ("Who chaired the pottery club?", [unsure], "compact"),
            ("Who chaired the pottery club?", [unsure, confirmed], "grounded"),
            ("Who chaired the pottery club?", [confirmed, unsure], "compact"),
            (f"Which one of the two people named {name} chaired?", [ambiguous], "compact"),
            (f"Who exactly is {name}?", [ambiguous, clarified], "compact"),
            ("Who chaired and when did the club meet?", [ordinary], "compact"),
            ("What if the club had met elsewhere?", [ordinary], "compact"),
            ("Why did the club meet?", [ordinary], "compact"),
            ("Who was the chair?", [ordinary, "The club met on Tuesday."], "grounded"),
        ):
            examples.append((q, history, label))
    for subject in ("orchard", "choir", "library", "garden"):
        q = f"When did the {subject} open?"
        fact = f"The {subject} opened on Monday."
        doubt = f"The opening date of the {subject} is unclear."
        resolution = f"The opening date was verified as Monday for the {subject}."
        examples.extend([(q, [fact], "grounded"), (q, [doubt], "compact"),
                         (q, [doubt, resolution], "grounded"),
                         (q, [resolution, doubt], "compact"),
                         (f"When and where did the {subject} open?", [fact], "compact")])
    return examples


@lru_cache(maxsize=1)
def trained():
    examples = training_examples()
    rows = [(features(q, [{"text": t} for t in history]), label)
            for q, history, label in examples]
    vocabulary = frozenset().union(*(f for f, _ in rows))
    counts = Counter(label for _, label in rows)
    present = {label: Counter(f for fs, target in rows if target == label for f in fs)
               for label in counts}
    digest = hashlib.sha256(json.dumps([VERSION, examples], ensure_ascii=True,
                                       separators=(",", ":")).encode()).hexdigest()
    return vocabulary, counts, present, digest, len(rows)


def training_identity():
    _, _, _, digest, size = trained()
    return {"version": VERSION, "sha256": digest, "examples": size}


def route(question, lines):
    vocabulary, counts, present, _, _ = trained()
    observed = features(question, lines) & vocabulary
    scores = {}
    total = sum(counts.values())
    for label, count in counts.items():
        score = math.log((count + 1) / (total + len(counts)))
        for feature in sorted(vocabulary):
            probability = (present[label][feature] + 1) / (count + 2)
            score += math.log(probability if feature in observed else 1 - probability)
        scores[label] = score
    return "compact" if scores["compact"] > scores["grounded"] else "grounded"


def router(question, lines):
    if route(question, lines) == "compact":
        return compact(question, lines)
    return grounded(question, lines, infer)
