"""Single-threaded synthetic-only reranker training and portable weight export."""

import hashlib
import json
import os
import platform
import resource
import sys
import time
import warnings
from pathlib import Path

for name in ("OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS", "OMP_NUM_THREADS",
             "VECLIB_MAXIMUM_THREADS", "BLIS_NUM_THREADS", "NUMEXPR_NUM_THREADS"):
    os.environ[name] = "1"

import numpy as np
import sklearn
from sklearn.ensemble import GradientBoostingClassifier
from sklearn.exceptions import ConvergenceWarning
from sklearn.neural_network import MLPClassifier
from threadpoolctl import threadpool_limits

SEED = 20261231


def encode(obj):
    return json.dumps(obj, separators=(",", ":"), allow_nan=False).encode()


def save(path, obj):
    temp = path.with_suffix(".new")
    temp.write_bytes(encode(obj))
    temp.replace(path)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def file_hash(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


class Split:
    def __init__(self, path):
        vectors, labels, costs, self.groups = [], [], [], []
        with path.open() as source:
            for number, line in enumerate(source, 1):
                record = json.loads(line)
                x, y, c, b = (record[k] for k in ("x", "y", "cost", "budget"))
                if (set(record) != {"x", "y", "cost", "budget"}
                        or len(x) != len(y) or len(y) != len(c)
                        or not all(v in (0, 1) for v in y)
                        or not all(isinstance(v, int) and v > 0 for v in c)
                        or not isinstance(b, int) or b < 0):
                    raise ValueError(f"Invalid feature record {path}:{number}")
                self.groups.append((slice(len(labels), len(labels) + len(y)), b))
                vectors.extend(x)
                labels.extend(y)
                costs.extend(c)
        self.x = np.asarray(vectors, dtype=np.float64)
        self.y = np.asarray(labels, dtype=np.int8)
        self.cost = np.asarray(costs, dtype=np.int64)
        if (self.x.ndim != 2 or not np.isfinite(self.x).all()
                or len(np.unique(self.y)) != 2):
            raise ValueError(f"Expected finite vectors and both classes in {path}")


def export(model):
    if isinstance(model, MLPClassifier):
        return {"weights": [m.tolist() for m in model.coefs_],
                "biases": [b.tolist() for b in model.intercepts_]}
    trees = []
    for (estimator,) in model.estimators_:
        t = estimator.tree_
        tree = []
        for i, feature in enumerate(t.feature):
            if feature < 0:
                tree.append([-1, 0, -1, -1, model.learning_rate * float(t.value[i, 0, 0])])
            else:
                tree.append([int(feature), float(t.threshold[i]),
                             int(t.children_left[i]), int(t.children_right[i]), 0])
        trees.append(tree)
    p = float(model.init_.class_prior_[1])
    return {"bias": float(np.log(p / (1 - p))), "trees": trees}


def logits(model, x):
    if "trees" not in model:
        a = x
        for i, (weights, bias) in enumerate(zip(model["weights"], model["biases"])):
            a = (np.maximum(a, 0) if i else a) @ weights + bias
        return a.ravel()
    score = np.full(len(x), model["bias"])
    rounded = x.astype(np.float32)
    rows = np.arange(len(x))
    for tree in model["trees"]:
        nodes = np.asarray(tree)
        index = np.zeros(len(x), dtype=np.int32)
        while True:
            f, threshold, left, right, value = nodes[index].T
            if np.all(f < 0):
                score += value
                break
            choice = rounded[rows, f.astype(int)] <= threshold
            index = np.where(f < 0, index, np.where(choice, left, right)).astype(int)
    return score


def evaluate(data, scores):
    complete = np.zeros(len(data.groups), dtype=bool)
    answerable = hits = 0
    for i, (s, remaining) in enumerate(data.groups):
        required = data.y[s]
        if not required.any():
            continue
        answerable += 1
        found = 0
        for j in np.argsort(-scores[s], kind="stable"):
            cost = data.cost[s][j]
            if cost <= remaining:
                remaining -= cost
                found += int(required[j])
        complete[i] = found == required.sum()
        hits += found
    return {"complete": int(complete.sum()), "answerable": answerable,
            "noPositive": len(complete) - answerable, "hits": hits,
            "positives": int(data.y.sum())}, complete


def sample(data, teacher):
    """Keep all positives and a reproducible negative sample. Mine on training only."""
    positive = np.flatnonzero(data.y)
    negative = np.flatnonzero(data.y == 0)
    rng = np.random.default_rng(SEED)
    random = rng.choice(negative, min(len(negative), 12 * len(positive)), replace=False)
    hard = []
    if teacher is not None:
        scores = logits(teacher, data.x)
        for s, _ in data.groups:
            indices = np.flatnonzero(data.y[s] == 0) + s.start
            hard.extend(indices[np.argsort(-scores[indices], kind="stable")[:3]])
    # Retain duplicates to give frequently confused distractors extra weight.
    return rng.permutation(np.concatenate([positive, random, np.asarray(hard, dtype=int)])), len(hard)


def fit(family, round_id, train, teacher):
    selection, mined = sample(train, teacher)
    if family == "gb":
        classifier = GradientBoostingClassifier(
            n_estimators=[30, 45, 55][round_id], max_depth=[2, 3, 4][round_id],
            min_samples_leaf=10, random_state=SEED)
    else:
        classifier = MLPClassifier(
            hidden_layer_sizes=[(12,), (20,), (20, 8)][round_id],
            max_iter=[16, 22, 28][round_id], batch_size=min(256, len(selection)),
            learning_rate_init=0.004, random_state=SEED)
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always", ConvergenceWarning)
        classifier.fit(train.x[selection], train.y[selection])
    return classifier, {"rows": len(selection), "hardRows": mined,
                        "warnings": [str(w.message) for w in caught],
                        "iterations": int(getattr(classifier, "n_iter_", 0)) or len(classifier.estimators_),
                        "params": classifier.get_params()}


def rank(info):
    return info["dev"]["complete"], info["dev"]["hits"], -info["bytes"]


def measure(classifier, model, dev):
    started = time.process_time()
    for _ in range(3):
        expected = classifier.predict_proba(dev.x)[:, 1]
    cpu_ms = 1000 * (time.process_time() - started) / (3 * len(dev.groups))
    scores = logits(model, dev.x)
    actual = np.exp(-np.logaddexp(0, -scores))
    np.testing.assert_allclose(actual, expected, rtol=1e-10, atol=1e-12)
    return cpu_ms, expected[:32].tolist()


def run(root):
    paths = [root / f"{part}-features.jsonl" for part in ("train", "dev")]
    manifest = {"seed": SEED, "threads": 1, "python": platform.python_version(),
                "sklearn": sklearn.__version__, "numpy": np.__version__,
                "script": file_hash(Path(__file__)),
                "features": {p.name: file_hash(p) for p in paths}}
    directory = root / "fits" / digest(encode(manifest))
    directory.mkdir(parents=True, exist_ok=True)
    train, dev = map(Split, paths)
    if train.x.shape[1] != dev.x.shape[1] or file_hash(paths[0]) == file_hash(paths[1]):
        raise ValueError("Incompatible features or duplicated splits")
    best, experiments = {}, []
    for step in range(3):
        for family in ("gb", "mlp"):
            name = f"{family}-{step + 1}"
            prior = best.get(family)
            path = directory / f"{name}.json"
            if path.exists():
                checkpoint = json.loads(path.read_bytes())
                model, info = checkpoint["model"], checkpoint["info"]
                if digest(encode(model)) != info["hash"] or info["name"] != name:
                    raise ValueError(f"Corrupt checkpoint {path}")
                _, passed = evaluate(dev, logits(model, dev.x))
            else:
                start, cpu = time.perf_counter(), time.process_time()
                classifier, details = fit(family, step, train, prior and prior["model"])
                fit_cpu, wall = time.process_time() - cpu, time.perf_counter() - start
                model = export(classifier)
                latency, parity = measure(classifier, model, dev)
                result, passed = evaluate(dev, logits(model, dev.x))
                training, _ = evaluate(train, logits(model, train.x))
                gap = training["complete"] / training["answerable"] - result["complete"] / result["answerable"]
                info = {"name": name, **details, "train": training, "dev": result,
                        "teacher": prior["info"]["name"] if prior else None,
                        "trainMinusDev": gap, "gapAboveFivePoints": gap > 0.05,
                        "bytes": len(encode(model)), "hash": digest(encode(model)),
                        "fitCpuSec": fit_cpu, "fitWallSec": wall,
                        "batchPredictCpuMsPerQuestion": latency,
                        "peakRssKiB": resource.getrusage(resource.RUSAGE_SELF).ru_maxrss}
                if prior:
                    wins = int((passed & ~prior["passed"]).sum())
                    losses = int((~passed & prior["passed"]).sum())
                    was = prior["info"]
                    info.update(wins=wins, losses=losses, regression=wins < losses,
                                trainUpDevDown=training["complete"] > was["train"]["complete"] and wins < losses)
                info["retained"] = not prior or rank(info) > rank(prior["info"])
                checkpoint = {"model": model, "info": info, "parity": parity}
                save(path, checkpoint)
            if info["retained"]:
                best[family] = {**checkpoint, "passed": passed}
            experiments.append(info)
            print(name, info["dev"], "retained" if info["retained"] else "rejected", flush=True)
            save(directory / "experiments.json", {"manifest": manifest, "experiments": experiments})
    champion = max(best, key=lambda f: rank(best[f]["info"]))
    models = {f: b["model"] for f, b in best.items()}
    models["champion"] = champion
    parity = {"x": dev.x[:32].tolist(), **{f: b["parity"] for f, b in best.items()}}
    save(root / "models.json", models)
    save(root / "parity.json", parity)
    save(root / "fit.json", {"manifest": manifest, "experiments": experiments,
                            "champion": champion, "modelsHash": digest(encode(models)),
                            "selected": {f: b["info"]["name"] for f, b in best.items()}})


if __name__ == "__main__":
    with threadpool_limits(limits=1):
        run(Path(sys.argv[1]))
