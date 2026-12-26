"""Loopback-only, OpenAI-compatible embeddings for small ONNX models (mean pooling, unit length): nomic, MiniLM.

    python embedding-server.py --model-dir <dir with model.onnx and tokenizer.json> [--port 55915]

POST /v1/embeddings {"input": [..]} and GET /health. No request text is logged.
"""

import argparse
import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Lock

import numpy as np
from onnxruntime import InferenceSession
from tokenizers import Tokenizer

MAX_BODY = 1_000_000
MAX_INPUTS = 64


class Embedder:
    def __init__(self, directory: Path):
        self.tokenizer = Tokenizer.from_file(str(directory / "tokenizer.json"))
        self.tokenizer.enable_truncation(max_length=256)
        self.tokenizer.enable_padding()
        self.session = InferenceSession(
            str(directory / "model.onnx"), providers=["CPUExecutionProvider"]
        )
        self.needed = {item.name for item in self.session.get_inputs()}
        self.lock = Lock()

    def embed(self, texts):
        with self.lock:
            batch = self.tokenizer.encode_batch(texts)
            mask = np.array([item.attention_mask for item in batch], dtype=np.int64)
            inputs = {
                "input_ids": np.array([item.ids for item in batch], dtype=np.int64),
                "attention_mask": mask,
                "token_type_ids": np.zeros_like(mask),
            }
            hidden = self.session.run(
                None, {key: inputs[key] for key in self.needed}
            )[0]
            pooled = (hidden * mask[:, :, None]).sum(1) / mask.sum(1)[:, None]
            vectors = pooled / np.linalg.norm(pooled, axis=1, keepdims=True)
            return vectors.tolist(), int(mask.sum())


def handler(embedder: Embedder):
    class Handler(BaseHTTPRequestHandler):
        def reply(self, status, body):
            data = json.dumps(body, separators=(",", ":")).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def do_GET(self):
            if self.path == "/health":
                self.reply(200, {"status": "ok"})
            else:
                self.reply(404, {"error": "not_found"})

        def do_POST(self):
            if self.path != "/v1/embeddings":
                return self.reply(404, {"error": "not_found"})
            # A browser page cannot send this content type cross-origin without a preflight.
            if not self.headers.get("Content-Type", "").startswith("application/json"):
                return self.reply(415, {"error": "json_required"})
            try:
                length = int(self.headers.get("Content-Length", "0"))
                if not 0 < length <= MAX_BODY:
                    return self.reply(413, {"error": "too_large"})
                body = json.loads(self.rfile.read(length))
                texts = body["input"]
                if isinstance(texts, str):
                    texts = [texts]
                if not 0 < len(texts) <= MAX_INPUTS or not all(
                    isinstance(text, str) and text for text in texts
                ):
                    raise ValueError
            except (ValueError, KeyError, TypeError):
                return self.reply(400, {"error": "invalid_input"})
            vectors, tokens = embedder.embed(texts)
            self.reply(
                200,
                {
                    "object": "list",
                    "data": [
                        {"object": "embedding", "index": i, "embedding": vector}
                        for i, vector in enumerate(vectors)
                    ],
                    "usage": {"prompt_tokens": tokens, "total_tokens": tokens},
                },
            )

        def log_message(self, *args):
            pass

    return Handler


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--model-dir", required=True, type=Path)
    parser.add_argument("--port", type=int, default=55915)
    args = parser.parse_args()
    server = ThreadingHTTPServer(
        ("127.0.0.1", args.port), handler(Embedder(args.model_dir))
    )
    print(f"Embeddings on http://127.0.0.1:{args.port}/v1", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
