"""Offline ranking comparison on the fixed, generated Lab 002 challenge."""
import hashlib
import json
import math
import io
import os
import sys
from pathlib import Path

import numpy as np
import sklearn
import joblib
import torch
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.linear_model import LogisticRegression
from torch import nn

torch.set_num_threads(1)
torch.set_num_interop_threads(1)
torch.use_deterministic_algorithms(True)
SEED = 98327
torch.manual_seed(SEED)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def load(path):
    return json.loads(path.read_bytes())


def retain(path, obj):
    data = (json.dumps(obj, separators=(",", ":"), allow_nan=False) + "\n").encode()
    if path.exists():
        if data != path.read_bytes():
            raise ValueError("Refusing to replace prior evidence")
    else:
        publish(path, data)


def publish(path, data):
    tmp = path.with_name(path.name + f".{os.getpid()}.tmp")
    with tmp.open("xb") as f:
        f.write(data)
        f.flush()
        os.fsync(f.fileno())
    # An existing scored file must never be replaced by a concurrent writer.
    try:
        os.link(tmp, path)
    finally:
        tmp.unlink()


def dataset(rows, width):
    features, mask, targets = [], [], []
    for row in rows:
        choices = row["choices"]
        if not choices or len(choices) > width:
            raise ValueError("Invalid candidate count")
        # A separate null candidate allows abstention without forcing a passage.
        x = [p["features"] + [float(p["eligible"]), 0.] for p in choices]
        x.append([0.] * (len(x[0])-1) + [1.])
        valid = [True] * len(x)
        label = next((i for i, p in enumerate(choices) if p["id"] == row["support"]), len(choices))
        if row["support"] is not None and label == len(choices):
            raise ValueError("Missing training or evaluation support")
        while len(x) < width + 1:
            x.append([0.] * len(x[0]))
            valid.append(False)
        features.append(x)
        mask.append(valid)
        targets.append(label)
    return torch.tensor(features), torch.tensor(mask), torch.tensor(targets)


class Attention(nn.Module):
    def __init__(self, features):
        super().__init__()
        self.embed = nn.Sequential(nn.Linear(features, 24), nn.GELU())
        self.context = nn.Linear(24, 1)
        self.score = nn.Sequential(nn.Linear(48, 16), nn.GELU(), nn.Linear(16, 1))

    def forward(self, x, mask):
        h = self.embed(x)
        weights = self.context(h).squeeze(-1).masked_fill(~mask, -torch.inf).softmax(1)
        summary = (h * weights.unsqueeze(-1)).sum(1, keepdim=True)
        joined = torch.cat([h, summary.expand_as(h)], dim=-1)
        return self.score(joined).squeeze(-1).masked_fill(~mask, -torch.inf)


def predict(rows, scores):
    outputs = []
    for row, score in zip(rows, scores, strict=True):
        choices = row["choices"]
        index = int(np.argmax(score[:len(choices)+1]))
        selected = choices[index] if index < len(choices) else None
        outputs.append({"answer": selected["answer"] if selected else None,
                        "ids": [selected["id"]] if selected else []})
    return outputs


def main():
    directory = Path(sys.argv[1]).resolve()
    if ".tmp" not in directory.parts or directory.name != digest((directory/"manifest.json").read_bytes().rstrip(b"\n")):
        raise ValueError("Expected a content-addressed private challenge")
    manifest = load(directory/"manifest.json")
    if dict(manifest["source"])["rank.py"] != digest(Path(__file__).read_bytes()):
        raise ValueError("Source changed")
    for part in ["train", "dev"]:
        if manifest[part] != digest((directory/(part+".json")).read_bytes().rstrip(b"\n")):
            raise ValueError("Inconsistent source histories")
    train, dev = [load(directory/(part+"-features.json")) for part in ["train", "dev"]]
    width = max(len(row["choices"]) for row in train+dev)
    x, mask, target = dataset(train, width)
    dx, dm, _ = dataset(dev, width)
    if not torch.isfinite(x).all() or not torch.isfinite(dx).all():
        raise ValueError("Non-finite feature")
    versions = {"sklearn": sklearn.__version__, "torch": torch.__version__, "numpy": np.__version__}
    config = {"seed":SEED, "epochs":18, "batch":64, "width":width, "versions":versions,
              "inputs": {name:digest((directory/(name+".json")).read_bytes()) for name in ["train-features","dev-features","incumbents"]}}
    out = directory / digest(json.dumps(config,sort_keys=True).encode())
    out.mkdir(exist_ok=True)
    retain(out/"training.json",config)
    baseline = load(directory/"incumbents.json")
    outcomes = {}
    for key, outputs in baseline.items():
        outcomes[key] = outputs
    labels = torch.arange(width+1)[None,:] == target[:,None]
    for name, classifier in [("logistic",LogisticRegression(max_iter=400,random_state=SEED)),
                              ("boosted",HistGradientBoostingClassifier(max_iter=40,max_leaf_nodes=12,random_state=SEED))]:
        classifier.fit(x[mask].numpy(),labels[mask].numpy())
        scores = np.full(dm.shape,-math.inf)
        scores[dm.numpy()] = classifier.predict_proba(dx[dm].numpy())[:,1]
        outcomes[name] = predict(dev,scores)
        model = out/(name+".joblib")
        payload = io.BytesIO()
        joblib.dump(classifier, payload)
        if not model.exists():
            publish(model, payload.getvalue())
        if model.read_bytes() != payload.getvalue():
            raise ValueError("Stored classifier differs from the reproducible fit")
        restored = joblib.load(model)
        if not np.array_equal(restored.predict_proba(dx[dm].numpy()), classifier.predict_proba(dx[dm].numpy())):
            raise ValueError("Restored classifier predictions changed")
    net = Attention(x.shape[-1])
    optimizer = torch.optim.AdamW(net.parameters(),lr=.008)
    history = []
    for epoch in range(config["epochs"]):
        losses = []
        for idx in torch.randperm(len(x)).split(config["batch"]):
            optimizer.zero_grad()
            loss = nn.functional.cross_entropy(net(x[idx],mask[idx]),target[idx])
            loss.backward()
            optimizer.step()
            losses.append(float(loss.detach()))
        history.append(sum(losses)/len(losses))
    with torch.no_grad():
        outcomes["attention"] = predict(dev,net(dx,dm).numpy())
    weights = out/"attention.pt"
    if not weights.exists():
        buffer = io.BytesIO()
        torch.save(net.state_dict(), buffer)
        publish(weights, buffer.getvalue())
    saved = torch.load(weights,weights_only=True)
    if not all(torch.equal(v,saved[k]) for k,v in net.state_dict().items()):
        raise ValueError("Training did not reproduce the saved weights")
    retain(out/"loss.json",history)
    results = {}
    scores = {}
    for name, outputs in outcomes.items():
        if len(outputs)!=len(dev):
            raise ValueError("Incomplete development result")
        retain(out/(name+".predictions.json"),outputs)
        correct, grounded, evidence = [],[],[]
        for item, pred in zip(dev,outputs,strict=True):
            fact = pred["answer"] == item["expected"]
            citation = pred["ids"] == ([] if item["support"] is None else [item["support"]])
            correct.append(fact)
            grounded.append(fact and citation)
            evidence.append(citation)
        scores[name]=grounded
        results[name]={"correct":sum(correct),"grounded":sum(grounded),"evidence":sum(evidence),
                       "abstained":sum(p["answer"] is None for p in outputs),
                       "errors":{k:sum(not ok for e,ok in zip(dev,grounded,strict=True) if e["kind"]==k) for k in sorted({e["kind"] for e in dev})}}
    for name, bits in scores.items():
        results[name]["paired"]={other:{"gains":sum(a and not b for a,b in zip(bits,prior,strict=True)),
                                      "losses":sum(b and not a for a,b in zip(bits,prior,strict=True))}
                                 for other,prior in scores.items() if name!=other}
    result = {"cases":len(dev),"results":results,"weights":{p.name:digest(p.read_bytes()) for p in sorted(out.glob("*.joblib"))+[weights]}}
    retain(out/"comparison.json",result)
    print(json.dumps({"directory":out.name,"cases":len(dev),"scores":{k:[v["grounded"],v["evidence"]] for k,v in results.items()}}))


if __name__ == "__main__":
    main()
