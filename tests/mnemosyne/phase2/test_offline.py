import hashlib
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from batch import cached, digest, specification
from offline import exchange


class CacheTests(unittest.TestCase):
    def test_generation_identity_and_integrity(self):
        with tempfile.TemporaryDirectory() as directory:
            p=Path(directory)/"reply"
            body={"usage":{"total_tokens":5}}
            row=dict(key="k",specification=specification(),body=body,sha256=digest(body))
            p.write_text(json.dumps(row))
            self.assertEqual(cached(p,"k",specification()),row)
            with patch("batch.REVISION","other"):
                with self.assertRaises(ValueError):
                    cached(p,"k",specification())
            body["usage"]["total_tokens"]=1
            p.write_text(json.dumps(row))
            with self.assertRaises(ValueError):
                cached(p,"k",specification())

    def test_legacy_requires_full_archive_pin(self):
        with tempfile.TemporaryDirectory() as directory, patch.dict(os.environ,{"MNEMOSYNE_EXCHANGE":directory}):
            lines=[dict(speaker="user",text="I was in Seville.",date="2026-01-01")]
            exchange("capture","Where?",lines)
            f=next(Path(directory).glob("*.request"))
            row=dict(key=f.stem,body={"usage":{"total_tokens":42},"choices":[{"finish_reason":"stop",
                      "message":{"content":json.dumps({"answer":"Seville","evidence":[0]})}}]})
            raw=json.dumps(row).encode()
            f.with_suffix(".reply").write_bytes(raw)
            os.environ.pop("MNEMOSYNE_ARCHIVE_SHA256",None)
            with self.assertRaises(ValueError):
                exchange("replay","Where?",lines)
            os.environ["MNEMOSYNE_ARCHIVE_SHA256"]=hashlib.sha256(raw).hexdigest()
            result=exchange("replay","Where?",lines)
            self.assertEqual(result["replay"]["request"],f.stem)
            self.assertEqual(result["replay"]["reply"],digest(row))
            (Path(directory)/"other.reply").write_bytes(b"{}")
            with self.assertRaises(ValueError):
                exchange("replay","Where?",lines)
