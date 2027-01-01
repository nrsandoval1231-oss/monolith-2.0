"""Small reproducible line rankers trained on independently generated features."""
from functools import lru_cache
import math
import random
import re
from reason import words, CORRECTION, DATE, NUMBER

def features(question, line):
    text = str(line.get("text", ""))
    q, t = words(question), words(text)
    overlap = len(q & t)
    qkind = question.strip().casefold().split(" ", 1)[0]
    hasnum = bool(re.search(rf"\b{NUMBER}\b", text, re.I))
    hasdate = bool(DATE.search(text))
    return (overlap / max(1,len(q)), overlap / max(1,len(q|t)),
            min(1, overlap / 4), float(hasnum and qkind == "how"),
            float(hasdate and qkind in ("when","how","what")),
            float(bool(CORRECTION.match(text.strip()))),
            float(line.get("speaker") == "user"), float(text.rstrip().endswith("?")))

def examples():
    rng = random.Random(8101)
    for _ in range(1600):
        n = rng.randrange(1, 7)
        overlap = rng.randrange(n + 1)
        q = [f"topic{i}" for i in range(n)]
        text = q[:overlap] + [f"other{i}" for i in range(rng.randrange(1, 6))]
        kind = rng.choice(("who","when","how","what","where"))
        if rng.random() < .35: text.append(str(rng.randrange(1, 30)))
        if rng.random() < .2: text.append("2025-04-12")
        prefix = "Correction: " if rng.random() < .1 else ""
        end = "?" if rng.random() < .15 else "."
        line = {"text":prefix + " ".join(text) + end, "speaker":rng.choice(("user","assistant"))}
        # Synthetic relevance is defined by shared topic, with a hard question penalty.
        target = int(overlap / n >= .55 and end != "?")
        yield features(kind + " " + " ".join(q), line), target

@lru_cache(maxsize=1)
def bayes():
    rows = list(examples())
    return tuple(tuple((1 + sum(x[i] >= .5 for x,y in rows if y == label)) /
                       (2 + sum(y == label for _,y in rows))
                       for i in range(8)) for label in (0,1))

def statistical(x):
    p = bayes()
    return sum(math.log(b if v >= .5 else 1-b) - math.log(a if v >= .5 else 1-a)
               for v,a,b in zip(x,p[0],p[1]))

@lru_cache(maxsize=1)
def network():
    rng = random.Random(8102)
    hidden = [[rng.uniform(-.3,.3) for _ in range(9)] for _ in range(8)]
    out = [rng.uniform(-.3,.3) for _ in range(9)]
    rows = list(examples())
    for _ in range(18):
        rng.shuffle(rows)
        for x,y in rows:
            xb = (*x,1)
            h = [math.tanh(sum(a*b for a,b in zip(w,xb))) for w in hidden]
            z = sum(a*b for a,b in zip(out,(*h,1)))
            delta = 1 / (1 + math.exp(-max(-30,min(30,z)))) - y
            old = out[:]
            for j,v in enumerate((*h,1)): out[j] -= .035 * delta * v
            for j,w in enumerate(hidden):
                d = delta * old[j] * (1-h[j]*h[j])
                for k,v in enumerate(xb): w[k] -= .035 * d * v
    return hidden,out

def neural(x):
    hidden,out = network()
    h = [math.tanh(sum(a*b for a,b in zip(w,(*x,1)))) for w in hidden]
    return sum(a*b for a,b in zip(out,(*h,1)))

def retrieve(question, lines, mode, limit=12):
    score = statistical if mode == "statistical" else neural
    ranked = sorted(range(len(lines)), key=lambda i:(-score(features(question,lines[i])),i))
    # Preserve all corrections and potential contradictions in short conversations.
    keep = set(ranked[:limit])
    keep.update(i for i,l in enumerate(lines) if CORRECTION.match(str(l.get("text","")).strip()))
    return sorted(keep)
