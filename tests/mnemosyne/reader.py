"""Controlled-language evidence retrieval and reasoning for synthetic recall experiments."""
from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from functools import lru_cache
import math
import random
import re

FLAGS = re.IGNORECASE


def norm(s: str) -> str:
    return " ".join(s.strip().casefold().split())


@dataclass(frozen=True)
class Fact:
    kind: str
    task: str
    value: str
    time: str = ""
    speaker: str = ""
    condition: str = ""
    correction: bool = False


def parse_note(text: str) -> list[Fact]:
    facts = []
    for sentence in re.split(r"[.!?\n]+", text):
        sentence = sentence.strip()
        correction = bool(re.match(r"Correction:\s*", sentence, FLAGS))
        sentence = re.sub(r"^Correction:\s*", "", sentence, flags=FLAGS)
        match = re.fullmatch(r"At (.+?) UTC, (.+?) (?:assigned|gave) (.+?) to (.+)", sentence, FLAGS)
        if match:
            time, speaker, task, value = match.groups()
            facts.append(Fact("assign", task, value, time, speaker, correction=correction))
            continue
        match = re.fullmatch(r"At (\d{4}-\d{2}-\d{2}) UTC, (.+?) (started|began|ended) (.+)", sentence, FLAGS)
        if match:
            time, speaker, kind, task = match.groups()
            facts.append(Fact("started" if kind.casefold() == "began" else kind.casefold(), task, time, speaker=speaker, correction=correction))
            continue
        match = re.fullmatch(r"(?:If|Provided) (.+?), (.+?) is assigned to (.+)", sentence, FLAGS)
        if match:
            condition, task, value = match.groups()
            facts.append(Fact("conditional", task, value, condition=condition, correction=correction))
            continue
        match = re.fullmatch(r"(.+?) (?:reports to|works under) (.+)", sentence, FLAGS)
        if match:
            person, manager = match.groups()
            facts.append(Fact("reports", person, manager, correction=correction))
    return facts


@dataclass(frozen=True)
class Query:
    kind: str
    task: str
    time: str = ""
    speaker: str = ""
    condition: str = ""
    second: str = ""


def parse_question(question: str) -> Query | None:
    q = question.strip().rstrip("?").strip()
    patterns = [
        (r"Who (?:manages|is the manager of) the person assigned (.+?) at (.+?) UTC", "manage"),
        (r"Who did (.+?) assign (.+?) to at (.+?) UTC", "speaker"),
        (r"Who (?:was assigned|received) (.+?) at (.+?) UTC", "assign"),
        (r"Who (?:was assigned|gets) (.+?) if (.+)", "conditional"),
        (r"How many days between (.+?) started and (.+?) ended", "days"),
        (r"How long in days did (.+?) run", "duration"),
    ]
    for pattern, kind in patterns:
        m = re.fullmatch(pattern, q, FLAGS)
        if not m:
            continue
        g = m.groups()
        if kind == "speaker":
            return Query(kind, g[1], g[2], g[0])
        if kind == "conditional":
            return Query(kind, g[0], condition=g[1])
        if kind == "days":
            return Query(kind, g[0], second=g[1])
        if kind == "duration":
            return Query("days", g[0], second=g[0])
        return Query(kind, g[0], g[1])
    return None


def tokens(s: str) -> set[str]:
    return set(re.findall(r"\w+", norm(s)))


def features(q: Query, f: Fact) -> tuple[float, ...]:
    a, b = tokens(q.task), tokens(f.task)
    overlap = len(a & b) / max(1, len(a | b))
    kind = "assign" if q.kind in ("manage", "speaker") else q.kind
    kind_match = f.kind in ("started", "ended") if kind == "days" else (
        f.kind in ("assign", "reports") if kind == "manage" else f.kind == kind
    )
    if q.kind == "manage":
        kind_match = f.kind in ("assign", "reports")
    return (
        overlap,
        float(norm(q.task) == norm(f.task) or bool(q.second and norm(q.second) == norm(f.task))),
        float(kind_match),
        float(bool(q.time and norm(q.time) == norm(f.time))),
        float(bool(q.speaker and norm(q.speaker) == norm(f.speaker))),
        float(bool(q.condition and norm(q.condition) == norm(f.condition))),
    )


def training_examples():
    """Separate synthetic feature examples, with no evaluation notes or answers."""
    rng = random.Random(741)
    for _ in range(360):
        q = Query(rng.choice(("assign", "speaker", "conditional", "days")), "sample",
                  "tick", "speaker", "condition", "sample")
        correct = rng.random() < 0.5
        if correct:
            f = Fact({"speaker": "assign", "days": "started"}.get(q.kind, q.kind),
                     "sample", "value", "tick", "speaker", "condition")
        else:
            f = Fact(rng.choice(("assign", "conditional", "reports", "ended")),
                     rng.choice(("other", "sample", "sample extra")), "value",
                     rng.choice(("other", "tick")), rng.choice(("other", "speaker")),
                     rng.choice(("other", "condition")))
            # Synthetic target encodes whether this fact can satisfy the query.
            correct = (
                norm(f.task) == norm(q.task)
                and (f.kind in ("started", "ended") if q.kind == "days" else
                     f.kind == ("assign" if q.kind == "speaker" else q.kind))
                and (q.kind == "days" or q.kind == "conditional" or f.time == q.time)
                and (q.kind != "speaker" or f.speaker == q.speaker)
                and (q.kind != "conditional" or f.condition == q.condition)
            )
        yield features(q, f), int(correct)


@lru_cache(maxsize=1)
def statistical_model():
    # Bernoulli naive Bayes on discretized independent features.
    counts = [[1.0] * 6 for _ in range(2)]
    totals = [2.0, 2.0]
    for x, y in training_examples():
        totals[y] += 1
        for i, v in enumerate(x):
            counts[y][i] += float(v >= 0.75)
    return tuple(tuple(v / totals[y] for v in counts[y]) for y in range(2))


def statistical_score(x):
    model = statistical_model()
    scores = []
    for row in model:
        scores.append(sum(math.log(p if v >= 0.75 else 1 - p) for p, v in zip(row, x)))
    return scores[1] - scores[0]


@lru_cache(maxsize=1)
def neural_model():
    """Train a small one-hidden-layer network by deterministic backpropagation."""
    rng = random.Random(819)
    hidden = 8
    w = [[rng.uniform(-0.3, 0.3) for _ in range(7)] for _ in range(hidden)]
    out = [rng.uniform(-0.3, 0.3) for _ in range(hidden + 1)]
    examples = list(training_examples())
    for _ in range(55):
        rng.shuffle(examples)
        for x, y in examples:
            xb = (*x, 1.0)
            h = [math.tanh(sum(a*b for a, b in zip(row, xb))) for row in w]
            z = sum(a*b for a, b in zip(out, (*h, 1.0)))
            p = 1 / (1 + math.exp(-max(-30, min(30, z))))
            delta = p - y
            old = out[:]
            for j, v in enumerate((*h, 1.0)):
                out[j] -= 0.035 * delta * v
            for j in range(hidden):
                d = delta * old[j] * (1 - h[j] ** 2)
                for i in range(7):
                    w[j][i] -= 0.035 * d * xb[i]
    return w, out


def neural_score(x):
    w, out = neural_model()
    h = [math.tanh(sum(a*b for a, b in zip(row, (*x, 1.0)))) for row in w]
    return sum(a*b for a, b in zip(out, (*h, 1.0)))


def rank(q: Query, f: Fact, reader: str) -> float:
    x = features(q, f)
    if reader == "baseline":
        return x[0]
    symbolic = 4*x[1] + 3*x[2] + 2*x[3] + 2*x[4] + 2*x[5]
    if reader == "symbolic":
        return symbolic
    if reader == "statistical":
        return statistical_score(x)
    if reader == "neural":
        return neural_score(x)
    return symbolic + 0.15 * statistical_score(x) + 0.15 * neural_score(x)


def answer(question: str, notes: list[dict], settings: dict) -> dict:
    empty = {"answer": None, "evidence": []}
    q = parse_question(question)
    if q is None:
        return empty
    reader = settings.get("reader", "hybrid")
    if reader not in ("baseline", "symbolic", "statistical", "neural", "hybrid"):
        raise ValueError("unknown reader")
    weight = int(settings.get("order_weight", 0))
    if not 0 <= weight <= 12:
        raise ValueError("order_weight must be in 0..12")
    corpus = [(i, note, fact) for i, note in enumerate(notes)
              for fact in parse_note(note["text"])]

    def retrieve(intent):
        ranked = []
        for i, note, fact in corpus:
            # Position is a tunable prior. It can change which passages reach
            # the reader when the bounded candidate window is crowded.
            position = i / max(1, len(notes) - 1)
            score = rank(intent, fact, reader) + (0 if reader == "symbolic" else (weight / 12) * 8 * position)
            ranked.append((score, i, note, fact))
        ranked.sort(key=lambda e: (-e[0], e[1]))
        if reader == "symbolic":
            return ranked  # Exhaustive, order-independent comparison.
        return ranked[:1 if reader == "baseline" else 3]

    def choose(matches):
        # Corrections supersede the same speaker's earlier assertion. Other
        # speakers remain independent and contradictory assertions abstain.
        if not matches:
            return None
        kept = []
        for entry in matches:
            _, _, note, f = entry
            superseded = any(
                other[3].correction and norm(other[3].speaker) == norm(f.speaker)
                and (str(other[2].get("date", "")), other[1]) >
                    (str(note.get("date", "")), entry[1])
                for other in matches
            )
            if not superseded:
                kept.append(entry)
        if not kept or len({norm(e[3].value) for e in kept}) != 1:
            return None
        return kept[0]

    def result(value, selected):
        return {"answer": value, "evidence": list(dict.fromkeys(str(e[2]["id"]) for e in selected))}

    if q.kind in ("assign", "speaker", "manage"):
        entries = retrieve(Query("assign", q.task, q.time, q.speaker))
        a = choose([e for e in entries if e[3].kind == "assign"
                    and norm(e[3].task) == norm(q.task)
                    and norm(e[3].time) == norm(q.time)
                    and (not q.speaker or norm(e[3].speaker) == norm(q.speaker))])
        if a is None:
            return empty
        if q.kind != "manage":
            return result(a[3].value, [a])
        entries = retrieve(Query("reports", a[3].value))
        b = choose([e for e in entries if e[3].kind == "reports"
                    and norm(e[3].task) == norm(a[3].value)])
        return result(b[3].value, [a, b]) if b else empty
    if q.kind == "conditional":
        entries = retrieve(q)
        a = choose([e for e in entries if e[3].kind == "conditional"
                    and norm(e[3].task) == norm(q.task)
                    and norm(e[3].condition) == norm(q.condition)])
        return result(a[3].value, [a]) if a else empty
    if q.kind == "days" and norm(q.task) == norm(q.second):
        a = choose([e for e in retrieve(Query("started", q.task))
                    if e[3].kind == "started" and norm(e[3].task) == norm(q.task)])
        b = choose([e for e in retrieve(Query("ended", q.task))
                    if e[3].kind == "ended" and norm(e[3].task) == norm(q.task)])
        if a and b:
            try:
                days = (date.fromisoformat(b[3].value) - date.fromisoformat(a[3].value)).days
                if days >= 0:
                    return result(str(days), [a, b])
            except ValueError:
                pass
    return empty
