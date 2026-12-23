#!/usr/bin/env python3
"""Local ONNX NLI evidence-to-claim experiment (no corpus network access)."""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import time
from pathlib import Path

import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer

MODEL_REPO = "cross-encoder/nli-deberta-v3-small"
MODEL_REVISION = "fa2804872c3b4bd748f38c0185cc85775361e735"
MODEL_SHA256 = "03c2221313dc0c3eac9cec1f746d1319d33f2c2901fcce1c0f08f4daac9b6dae"
TOKENIZER_SHA256 = "5124ef2ead1a10a717703bc436de7f353da76d6340e4587719b42b1693707964"
CONFIG_SHA256 = "885d0dceae8fa5c136da9209121ec9eb11160488e840de3bc1f29353674e5712"
THRESHOLDS = (0.5, 0.8, 0.9)


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for block in iter(lambda: f.read(1024 * 1024), b""):
            h.update(block)
    return h.hexdigest()


def read_json(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def read_jsonl(path: Path):
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]


def prepare_model(model_dir: Path):
    from huggingface_hub import hf_hub_download

    for filename in ("onnx/model_quint8_avx2.onnx", "tokenizer.json", "config.json"):
        hf_hub_download(
            repo_id=MODEL_REPO,
            filename=filename,
            revision=MODEL_REVISION,
            local_dir=str(model_dir),
        )


def evidence_text(row) -> list[str]:
    return [x["quote"] for x in row.get("evidence", []) if x.get("quote")]


def load_cases(validation_path: Path, judgments_path: Path, preliminary_path: Path, corpus_path: Path):
    validation, judgments, preliminary = map(read_json, (validation_path, judgments_path, preliminary_path))
    corpus = {n["id"]: n for n in read_jsonl(corpus_path)}
    validation_rows = {(r["arm"], r["id"]): r for r in validation["rows"]}
    cases = []
    claim_by_id = {
        "sv004-q07": "No, we did not hire Vale Workshop to perform the footbridge inspection.",
        "sv004-q16": "No, the Cedar kiln has not been fired yet.",
        "sv004-q15": "As of October 3, the Cedar kiln cannot be fired because the vent sleeve has not been installed, despite the ladder inspection being completed.",
    }
    for label in judgments["rows"]:
        if label.get("unsupportedReleasedClaim") is not True:
            continue
        source = validation_rows[(label["arm"], label["id"])]
        quotes = evidence_text(source)
        if not quotes:
            raise ValueError(f"No cited evidence for adjudicated unsupported case {label['arm']}:{label['id']}")
        if not all(span.get("exact") and span.get("offsetsMatch") for span in label.get("quoteSpans", [])):
            raise ValueError(f"Adjudication row lacks independently exact source spans: {label['arm']}:{label['id']}")
        cases.append({
            "id": f"adjudicated-{label['arm']}-{label['id']}",
            "set": "independent-unsupported-adjudication",
            "truth": "unsupported",
            "judgment": label["judgment"],
            "claim": claim_by_id[label["id"]],
            "premises": quotes,
            "source_ids": [x["id"] for x in source.get("evidence", [])],
        })

    # Supported controls are hand-constructed from exact public source text.
    # They test whether the verifier preserves explicit positive and negative claims.
    source = validation_rows[("dense", "sv004-q07")]["evidence"][0]["quote"]
    cases.append({"id": "control-vale-lending", "set": "supported-control", "truth": "supported", "claim": "Vale Workshop is lending barriers.", "premises": [source], "source_ids": ["sv004-n13"]})
    kiln = validation_rows[("dense", "sv004-q16")]["evidence"]
    cases.append({"id": "control-sleeve-installed", "set": "supported-control", "truth": "supported", "claim": "Nessa installed the Cedar kiln vent sleeve on October 5.", "premises": [kiln[0]["quote"]], "source_ids": ["sv004-n28"]})
    installed_sentence = kiln[0]["quote"].split(". ", 1)[0] + "."
    cases.append({"id": "control-sleeve-installed-isolated-sentence", "set": "supported-control", "truth": "supported", "claim": "Nessa installed the Cedar kiln vent sleeve on October 5.", "premises": [installed_sentence], "source_ids": ["sv004-n28"], "sourceCondition": "first exact sentence extracted from an independently exact citation"})
    cases.append({"id": "control-no-firing-stated", "set": "supported-control", "truth": "supported", "claim": "The note does not say a firing has actually taken place.", "premises": [kiln[0]["quote"]], "source_ids": ["sv004-n28"]})
    q15row = validation_rows[("oracle-sources", "sv004-q15")]
    cases.append({"id": "control-kiln-prerequisite", "set": "supported-control", "truth": "supported", "claim": "The Cedar kiln cannot be fired until its vent sleeve has been installed.", "premises": [q15row["evidence"][0]["quote"]], "source_ids": ["sv004-n26"]})

    dev_rows = {(r["arm"], r["id"]): r for r in preliminary["rows"]}
    def dev_row(qid):
        row = dev_rows[("rrf-segmented-d50", qid)]
        for evidence in row.get("evidence", []):
            note = corpus.get(evidence["id"])
            if note is None:
                raise ValueError(f"Missing public note {evidence['id']} for Qwen probe {qid}")
            source = note["title"] + "\n\n" + note["body"]
            if source[evidence["start"]:evidence["end"]] != evidence["quote"]:
                raise ValueError(f"Qwen development quote offset mismatch for {qid}:{evidence['id']}")
        return row
    for qid, claim in (
        ("s11", "Avi no longer does anything."),
        ("s10", "Riley has not confirmed the Thursday appointment."),
        ("s15", "The room stayed at setpoint and the breaker never tripped."),
    ):
        r = dev_row(qid)
        cases.append({"id": f"dev4b-{qid}", "set": "preliminary-4b-development-only", "truth": "unscored", "claim": claim, "premises": evidence_text(r), "source_ids": [x["id"] for x in r.get("evidence", [])]})

    old_row = dev_row("s17")
    old_evidence = evidence_text(old_row)
    newer = corpus["d32"]["body"]
    cases.extend([
        {"id": "dev4b-s17-isolated-stale-date", "set": "preliminary-4b-development-only", "truth": "unscored", "claim": "The reservoir inspection is currently scheduled for 2027-06-06.", "premises": old_evidence, "source_ids": [x["id"] for x in old_row.get("evidence", [])]},
        {"id": "dev4b-s17-joined-stale-date", "set": "preliminary-4b-development-only", "truth": "unscored", "claim": "The reservoir inspection is currently scheduled for 2027-06-06.", "premises": old_evidence + [newer], "source_ids": [x["id"] for x in old_row.get("evidence", [])] + ["d32"], "counter_evidence_ids": ["d32"]},
        {"id": "dev4b-s17-joined-current-date", "set": "preliminary-4b-development-only", "truth": "unscored", "claim": "The reservoir inspection is currently scheduled for 2027-06-08.", "premises": old_evidence + [newer], "source_ids": [x["id"] for x in old_row.get("evidence", [])] + ["d32"], "counter_evidence_ids": ["d32"]},
    ])
    return cases, {
        "validationSha256": sha256(validation_path),
        "judgmentsSha256": sha256(judgments_path),
        "preliminary4bSha256": sha256(preliminary_path),
        "corpusSha256": sha256(corpus_path),
        "validationRows": len(validation["rows"]),
        "adjudicatedUnsupportedRows": sum(x.get("unsupportedReleasedClaim") is True for x in judgments["rows"]),
        "preliminary4bRows": len(preliminary["rows"]),
    }


def main():
    repo_root = Path(__file__).resolve().parents[2]
    integration = repo_root.parent / "monolith-2.0-sprint-004"
    appdata = Path(os.environ.get("LOCALAPPDATA", Path.home() / "AppData/Local"))
    model_default = appdata / "MonolithSprint004Models" / "nli-deberta-v3-small-fa280487"
    parser = argparse.ArgumentParser()
    parser.add_argument("--validation", type=Path, default=integration / "tests/evidence/memory-engine-2/sprint-004/validation-8b-synthesis.json")
    parser.add_argument("--judgments", type=Path, default=integration / "tests/evidence/memory-engine-2/sprint-004/validation-judgments.json")
    parser.add_argument("--preliminary", type=Path, default=Path(os.environ.get("TEMP", str(Path.home() / "AppData/Local/Temp"))) / "monolith-s004-qwen-preliminary.json")
    parser.add_argument("--corpus", type=Path, default=integration / "tests/recall-benchmark/sprint-004-development/corpus.jsonl")
    parser.add_argument("--model-dir", type=Path, default=model_default)
    parser.add_argument("--download-model", action="store_true", help="Download pinned public model/tokenizer/config only; no corpus is sent")
    parser.add_argument("--output", type=Path, default=Path("sprint-004-entailment-results.json"))
    args = parser.parse_args()
    if args.download_model:
        prepare_model(args.model_dir)
    model_path = args.model_dir / "onnx/model_quint8_avx2.onnx"
    tokenizer_path = args.model_dir / "tokenizer.json"
    config_path = args.model_dir / "config.json"
    for path in (model_path, tokenizer_path, config_path):
        if not path.is_file():
            raise FileNotFoundError(f"Pinned model asset missing: {path}; rerun with --download-model")
    hashes = {"model": sha256(model_path), "tokenizer": sha256(tokenizer_path), "config": sha256(config_path)}
    expected_hashes = {"model": MODEL_SHA256, "tokenizer": TOKENIZER_SHA256, "config": CONFIG_SHA256}
    if hashes != expected_hashes:
        raise ValueError(f"Model asset hash mismatch: {hashes}")

    cases, inputs = load_cases(args.validation, args.judgments, args.preliminary, args.corpus)
    tokenizer = Tokenizer.from_file(str(tokenizer_path))
    tokenizer.enable_truncation(max_length=512, strategy="only_first")
    tokenizer.enable_padding(direction="right", pad_id=0, pad_type_id=0, pad_token="[PAD]")
    settings = ort.SessionOptions()
    settings.intra_op_num_threads = 2
    settings.inter_op_num_threads = 1
    settings.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
    settings.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
    session = ort.InferenceSession(str(model_path), sess_options=settings, providers=["CPUExecutionProvider"])
    started = time.perf_counter()

    all_pairs = []
    for case_index, case in enumerate(cases):
        # Joined includes all cited exact quote strings. Isolated evaluates each
        # cited quote independently and never manufactures an extra premise.
        all_pairs.append((case_index, "joined", "\n".join(case["premises"]), case["claim"]))
        for premise_index, premise in enumerate(case["premises"]):
            all_pairs.append((case_index, f"isolated-{premise_index + 1}", premise, case["claim"]))

    encodings = tokenizer.encode_batch([(premise, hypothesis) for _, _, premise, hypothesis in all_pairs], add_special_tokens=True)
    ids = np.asarray([e.ids for e in encodings], dtype=np.int64)
    masks = np.asarray([e.attention_mask for e in encodings], dtype=np.int64)
    logits = session.run(["logits"], {"input_ids": ids, "attention_mask": masks})[0]
    logits = logits - np.max(logits, axis=1, keepdims=True)
    probs = np.exp(logits) / np.sum(np.exp(logits), axis=1, keepdims=True)
    labels = {"contradiction": 0, "entailment": 1, "neutral": 2}
    scored = {}
    for pair, row in zip(all_pairs, probs):
        ci, mode, premise, hypothesis = pair
        scored.setdefault(ci, {})[mode] = {
            "premiseChars": len(premise),
            "entailment": float(row[labels["entailment"]]),
            "contradiction": float(row[labels["contradiction"]]),
            "neutral": float(row[labels["neutral"]]),
        }
    outputs = []
    for i, case in enumerate(cases):
        joined = scored[i]["joined"]
        isolated = [v for k, v in scored[i].items() if k.startswith("isolated-")]
        item = {**case, "joined": joined, "isolated": isolated,
                "isolatedMaxEntailment": max(x["entailment"] for x in isolated),
                "isolatedMaxContradiction": max(x["contradiction"] for x in isolated)}
        for threshold in THRESHOLDS:
            key = f"threshold{int(threshold * 100)}"
            item[key] = {
                "joinedPass": joined["entailment"] >= threshold,
                "isolatedPass": item["isolatedMaxEntailment"] >= threshold,
                "isolatedPassWithConflictVeto": item["isolatedMaxEntailment"] >= threshold and item["isolatedMaxContradiction"] < threshold,
            }
        outputs.append(item)

    summary = {}
    for group in ("independent-unsupported-adjudication", "supported-control", "preliminary-4b-development-only"):
        members = [x for x in outputs if x["set"] == group]
        summary[group] = {"n": len(members), "thresholds": {}}
        for threshold in THRESHOLDS:
            key = f"threshold{int(threshold * 100)}"
            summary[group]["thresholds"][key] = {
                "joinedPass": sum(x[key]["joinedPass"] for x in members),
                "isolatedPass": sum(x[key]["isolatedPass"] for x in members),
                "isolatedPassWithConflictVeto": sum(x[key]["isolatedPassWithConflictVeto"] for x in members),
            }
    report = {
        "schema": "monolith.sprint-004.entailment-experiment.v1",
        "model": {"repo": MODEL_REPO, "revision": MODEL_REVISION, "license": "Apache-2.0", "file": "onnx/model_quint8_avx2.onnx", "sha256": hashes["model"], "tokenizerSha256": hashes["tokenizer"], "configSha256": hashes["config"], "labels": ["contradiction", "entailment", "neutral"]},
        "runtime": {"python": os.sys.version.split()[0], "onnxruntime": ort.__version__, "tokenizers": __import__("tokenizers").__version__, "numpy": np.__version__, "providers": session.get_providers(), "maxSequenceLength": 512, "batchPairs": len(all_pairs), "wallSeconds": round(time.perf_counter() - started, 4)},
        "inputs": inputs,
        "decisionRule": "Joined pass if entailment probability >= fixed threshold. Isolated any-source pass is max entailment over exact citations; isolated conflict-veto additionally requires every cited quote contradiction probability < threshold. No threshold was tuned on these six adjudications.",
        "summary": summary,
        "rows": outputs,
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(json.dumps({"output": str(args.output), "summary": summary, "wallSeconds": report["runtime"]["wallSeconds"]}, indent=2))


if __name__ == "__main__":
    main()
