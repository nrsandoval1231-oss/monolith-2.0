"""Run pinned embedding or cross-encoder inference locally over JSONL."""

import argparse
import json
import sys
from pathlib import Path

import numpy as np
from onnxruntime import InferenceSession, SessionOptions
from tokenizers import Tokenizer


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("profile", choices=["minilm", "bge", "e5", "nomic", "reranker"])
    parser.add_argument("directory", type=Path)
    args = parser.parse_args()
    tokenizer = Tokenizer.from_file(str(args.directory / "tokenizer.json"))
    tokenizer.enable_truncation(max_length=256 if args.profile == "minilm" else 512)
    tokenizer.enable_padding()

    options = SessionOptions()
    options.intra_op_num_threads = 1
    options.inter_op_num_threads = 1
    session = InferenceSession(
        str(args.directory / "model.onnx"),
        options,
        providers=["CPUExecutionProvider"],
    )
    required = {item.name for item in session.get_inputs()}
    output_name = "logits" if args.profile == "reranker" else "last_hidden_state"
    for raw in sys.stdin.buffer:
        batch = json.loads(raw.decode("utf-8"))
        if args.profile == "reranker":
            batch = [(pair["query"], pair["passage"]) for pair in batch]
        if not batch:
            print("[]", flush=True)
            continue
        encoded = tokenizer.encode_batch(batch)
        mask = np.array([item.attention_mask for item in encoded], dtype=np.int64)
        columns = {
            "input_ids": np.array([item.ids for item in encoded], dtype=np.int64),
            "attention_mask": mask,
            "token_type_ids": np.array([item.type_ids for item in encoded], dtype=np.int64),
        }
        hidden = session.run([output_name], {name: columns[name] for name in required})[0]
        if args.profile == "reranker":
            result = hidden.reshape(len(batch))
        else:
            pooled = (
                hidden[:, 0]
                if args.profile == "bge"
                else (hidden * mask[:, :, None]).sum(axis=1) / mask.sum(axis=1)[:, None]
            )
            if args.profile == "nomic":
                pooled = (pooled - pooled.mean(axis=1, keepdims=True)) / np.sqrt(
                    pooled.var(axis=1, keepdims=True) + 1e-5
                )
            result = pooled / np.linalg.norm(pooled, axis=1, keepdims=True)
        print(json.dumps(result.tolist(), allow_nan=False, separators=(",", ":")), flush=True)


if __name__ == "__main__":
    main()
