"""CPU PyTorch pointwise, pairwise and attention-based passage ranking."""
import json
import resource
import sys
import time
from pathlib import Path

import torch
from torch import nn
from torch.nn import functional as F

from fit import Split, digest, encode, evaluate, file_hash, save

SEED = 784309
torch.set_num_threads(1)
torch.set_num_interop_threads(1)
torch.use_deterministic_algorithms(True)


class Ranker(nn.Module):
    def __init__(self, features, width, attention):
        super().__init__()
        self.project = nn.Linear(features, width)
        self.attend = nn.Linear(width, 1) if attention else None
        self.mix = nn.Linear(width * (2 if attention else 1), 8)
        self.out = nn.Linear(8, 1)

    def forward(self, x):
        h = self.project(x).relu()
        if self.attend is not None:
            # A learned attention distribution pools candidates within one query.
            alpha = self.attend(h).softmax(dim=1)
            context = (alpha * h).sum(dim=1, keepdim=True)
            h = torch.cat([h, context.expand_as(h)], dim=-1)
        return self.out(self.mix(h).relu()).squeeze(-1)


def tensors(split):
    sizes = {s.stop - s.start for s, _ in split.groups}
    if len(sizes) != 1:
        raise ValueError("Training batches require fixed candidate counts")
    n = len(split.groups)
    return (torch.tensor(split.x, dtype=torch.float32).reshape(n, -1, split.x.shape[1]),
            torch.tensor(split.y, dtype=torch.float32).reshape(n, -1))


def metric(net, data, x):
    with torch.no_grad():
        scores = net(x).numpy().reshape(-1)
    return evaluate(data, scores)[0]


def loss(name, logits, y):
    if name == "pairwise":
        # Every same-query positive/negative pair. All-negative examples still
        # contribute calibration gradients through the auxiliary pointwise loss.
        mask = (y[:, :, None] > y[:, None, :])
        margins = (logits[:, :, None] - logits[:, None, :])[mask]
        return F.softplus(-margins).sum() / max(1, margins.numel()) + .1 * F.binary_cross_entropy_with_logits(logits, y)
    if name == "attention":
        target = y / y.sum(1, keepdim=True).clamp_min(1)
        return -(target * F.log_softmax(logits, dim=1)).sum(1).mean() + .1 * F.binary_cross_entropy_with_logits(logits, y)
    return F.binary_cross_entropy_with_logits(logits, y, pos_weight=y.new_tensor(16.0))


def train(root):
    paths = [root / f"{part}-features.jsonl" for part in ("train", "dev")]
    manifest = {"seed": SEED, "torch": str(torch.__version__), "device": "cpu",
                "threads": torch.get_num_threads(), "data": [file_hash(p) for p in paths],
                "source": file_hash(Path(__file__)), "fit": file_hash(Path(__file__).with_name("fit.py"))}
    assert manifest["data"][0] != manifest["data"][1]
    folder = root / "torch" / digest(encode(manifest))
    folder.mkdir(parents=True, exist_ok=True)
    tr, dev = map(Split, paths)
    x, y = tensors(tr)
    dx, _ = tensors(dev)
    models, registry, parity = {}, {}, {"x": dx[0].tolist()}
    for idx, name in enumerate(("pointwise", "pairwise", "attention")):
        torch.manual_seed(SEED + idx)
        net = Ranker(x.shape[-1], (16, 24, 24)[idx], name == "attention")
        optimizer = torch.optim.AdamW(net.parameters(), lr=.012)
        path = folder / (name + ".pt")
        history, best, key = [], None, (-1, -1)
        if path.exists():
            state = torch.load(path, weights_only=True)
            net.load_state_dict(state["net"])
            optimizer.load_state_dict(state["optimizer"])
            torch.set_rng_state(state["rng"])
            history, best, key = state["history"], state["best"], state["key"]
        for epoch in range(len(history), 16):
            start, cpu = time.perf_counter(), time.process_time()
            total = 0
            for batch in torch.randperm(len(x)).split(64):
                optimizer.zero_grad()
                objective = loss(name, net(x[batch]), y[batch])
                objective.backward()
                optimizer.step()
                total += objective.item() * len(batch)
            result = metric(net, dev, dx)
            rank = (result["complete"], result["hits"])
            if rank > key:
                best = {k: v.detach().clone() for k, v in net.state_dict().items()}
                key = rank
            history.append({"epoch": epoch + 1, "loss": total / len(x), "dev": result,
                            "regressed": rank < key, "cpuSec": time.process_time() - cpu,
                            "wallSec": time.perf_counter() - start})
            torch.save(dict(net=net.state_dict(), optimizer=optimizer.state_dict(), best=best,
                            key=key, history=history, rng=torch.get_rng_state()), path.with_suffix(".tmp"))
            path.with_suffix(".tmp").replace(path)
        net.load_state_dict(best)
        net.eval()
        models[name] = {k: t.tolist() for k, t in best.items()}
        with torch.no_grad():
            cpu = time.process_time()
            for _ in range(10):
                probs = net(dx).sigmoid()
            latency = (time.process_time() - cpu) * 100 / len(dx)
            parity[name] = probs[0].tolist()
        training, development = metric(net, tr, x), metric(net, dev, dx)
        registry[name] = {"history": history, "train": training, "dev": development,
                          "parameters": sum(p.numel() for p in net.parameters()),
                          "exportBytes": len(encode(models[name])),
                          "batchPredictCpuMsPerQuestion": latency,
                          "trainMinusDev": training["complete"] / training["answerable"] - development["complete"] / development["answerable"],
                          "peakRssKiB": resource.getrusage(resource.RUSAGE_SELF).ru_maxrss}
        print(name, development, flush=True)
    save(root / "networks.json", models)
    save(root / "neural-parity.json", parity)
    save(root / "neural-fit.json", {"manifest": manifest, "experiments": registry})


if __name__ == "__main__":
    train(Path(sys.argv[1]))
