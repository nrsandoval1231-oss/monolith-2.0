"""Synthetic conditional replay tests."""
import hashlib
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from conditional_cache import read_conditional


class ConditionalCacheTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.path = Path(self.temp.name) / "cache.json"
        self.q = "Who owns Atlas? When did Birch launch?"
        self.lines = [{"text": "Mira owns Atlas."}, {"text": "Birch launched in 2024."}]

    def cache(self, primary, count):
        key = hashlib.sha256(json.dumps(
            {"question": self.q, "lines": self.lines}, ensure_ascii=False,
            separators=(",", ":")).encode()).hexdigest()
        data = json.dumps({key: {"primary": primary, "count": count}}).encode()
        self.path.write_bytes(data)
        env = patch.dict(os.environ, {"MNEMOSYNE_FINAL_CACHE": str(self.path),
                                     "MNEMOSYNE_FINAL_SHA256": hashlib.sha256(data).hexdigest()})
        env.start()
        self.addCleanup(env.stop)

    def read(self, mode):
        return read_conditional(mode, self.q, self.lines)

    def test_single_split_and_count_veto(self):
        self.cache(["Mira owns Atlas."], 2)
        self.assertEqual(self.read("condraw")["answer"], "Mira owns Atlas.")
        self.assertEqual(self.read("condsplit")["cacheTrace"]["decision"], "veto")
        result = self.read("condcount")
        self.assertIsNone(result["answer"])
        self.assertTrue(result["cacheTrace"]["consulted"])
        self.assertEqual(result["tokens"], 0)

    def test_true_single_preserved(self):
        self.q = "Who owns Atlas?"
        self.cache(["Mira owns Atlas."], 1)
        for mode in ("condraw", "condsplit", "condcount"):
            self.assertEqual(self.read(mode)["answer"], "Mira owns Atlas.")

    def test_two_claims_skip_count_and_split(self):
        self.cache([x["text"] for x in self.lines], None)
        for mode in ("condraw", "condsplit", "condcount"):
            result = self.read(mode)
            self.assertEqual(len(result["bindings"]), 2)
            self.assertFalse(result["cacheTrace"]["consulted"])

    def test_invalid_count_only_when_consulted(self):
        self.cache(["Mira owns Atlas."], None)
        self.assertEqual(self.read("condraw")["cacheTrace"]["decision"], "answer")
        self.assertTrue(self.read("condcount")["invalid"])
        self.assertEqual(self.read("condcount")["cacheTrace"]["decision"], "count_invalid")
        self.cache([], None)
        self.assertFalse(self.read("condcount")["cacheTrace"]["consulted"])
        self.cache(None, 2)
        self.assertEqual(self.read("condcount")["cacheTrace"]["decision"], "invalid")

    def test_integrity(self):
        self.cache([], 1)
        self.path.write_bytes(b"{}")
        with self.assertRaisesRegex(RuntimeError, "SHA256"):
            self.read("condraw")


if __name__ == "__main__":
    unittest.main()
