"""Read JSONL batches on stdin and emit normalized MiniLM vectors on stdout."""

import json
import sys
from pathlib import Path

import numpy as np
from onnxruntime import InferenceSession, SessionOptions
from tokenizers import Tokenizer


def main():
    directory = Path(sys.argv[1])
    tokenizer = Tokenizer.from_file(str(directory / "tokenizer.json"))
    tokenizer.enable_truncation(max_length=256)
    tokenizer.enable_padding()
    options = SessionOptions()
    options.intra_op_num_threads = 1
    options.inter_op_num_threads = 1
    session = InferenceSession(
        str(directory / "model.onnx"),
        options,
        providers=["CPUExecutionProvider"],
    )
    for raw in sys.stdin.buffer:
        batch = tokenizer.encode_batch(json.loads(raw.decode("utf-8")))
        mask = np.array([item.attention_mask for item in batch], dtype=np.int64)
        inputs = {
            "input_ids": np.array([item.ids for item in batch], dtype=np.int64),
            "attention_mask": mask,
            "token_type_ids": np.array([item.type_ids for item in batch], dtype=np.int64),
        }
        hidden = session.run(["last_hidden_state"], inputs)[0]
        pooled = (hidden * mask[:, :, None]).sum(axis=1) / mask.sum(axis=1)[:, None]
        vectors = pooled / np.linalg.norm(pooled, axis=1)[:, None]
        print(json.dumps(vectors.tolist(), separators=(",", ":")), flush=True)


if __name__ == "__main__":
    main()
