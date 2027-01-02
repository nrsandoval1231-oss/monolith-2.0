"""Synthetic offline checks for frozen visible-claim replay."""
import hashlib
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock, patch
from types import SimpleNamespace
import sys

from cache_reader import read_cache


class CacheReaderTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.path = Path(self.temp.name) / "cache.json"
        self.q = "What changed?"
        self.lines = [{"text": "Alpha opened."}, {"text": "Beta closed."}]
        self.key = hashlib.sha256(json.dumps(
            {"question": self.q, "lines": self.lines}, ensure_ascii=False,
            separators=(",", ":")).encode()).hexdigest()

    def write_cache(self, primary, secondary):
        data = json.dumps({self.key: {"primary": primary, "secondary": secondary}}).encode()
        self.path.write_bytes(data)
        digest = hashlib.sha256(data).hexdigest()
        env = patch.dict(os.environ, {"MNEMOSYNE_FINAL_CACHE": str(self.path),
                                     "MNEMOSYNE_FINAL_SHA256": digest})
        env.start()
        self.addCleanup(env.stop)
        return digest

    def test_raw_bindings_and_vote_order(self):
        a, b = [x["text"] for x in self.lines]
        digest = self.write_cache([b, a], [a, b])
        result = read_cache("cachevote", self.q, self.lines)
        self.assertEqual(result["answer"], b + "; " + a)
        self.assertEqual(result["evidence"], [0, 1])
        self.assertEqual(result["bindings"], [{"text": b, "evidence": [1]},
                                               {"text": a, "evidence": [0]}])
        self.assertEqual(result["tokens"], 0)
        self.assertEqual(result["cacheTrace"], {"key": self.key, "sha256": digest, "decision": "answer"})

    def test_disagreement_invalid_and_abstention(self):
        self.write_cache(["Alpha opened."], [])
        result = read_cache("cachevote", self.q, self.lines)
        self.assertIsNone(result["answer"])
        self.assertNotIn("invalid", result)
        self.write_cache(None, [])
        self.assertTrue(read_cache("cacheraw", self.q, self.lines)["invalid"])
        self.write_cache([], None)
        self.assertNotIn("invalid", read_cache("cacheraw", self.q, self.lines))
        self.assertTrue(read_cache("cachevote", self.q, self.lines)["invalid"])

    def test_exact_unique_sources(self):
        for claims in (["Alpha"], ["Alpha opened.", "Alpha opened."], [""], [5]):
            self.write_cache(claims, [])
            self.assertTrue(read_cache("cacheraw", self.q, self.lines)["invalid"])
        self.write_cache(["Alpha opened."], [])
        lines = self.lines + [{"text": "Alpha opened."}]
        with self.assertRaises(KeyError):
            read_cache("cacheraw", self.q, lines)
        self.assertIsNone(__import__("cache_reader")._indices(["Alpha opened."], lines))

    def test_guard_veto_and_invalid_primary(self):
        self.write_cache(["Alpha opened."], None)
        self.assertTrue(read_cache("cachecheck", self.q, self.lines)["invalid"])
        self.write_cache(["Alpha opened."], [])
        permit = Mock(return_value=False)
        with patch.dict(sys.modules, {"cache_guard": SimpleNamespace(permit=permit)}):
            result = read_cache("cachecheck", self.q, self.lines)
            self.assertIsNone(result["answer"])
            permit.assert_called_once_with(self.q, self.lines, ["Alpha opened."], [])
            permit.return_value = True
            self.assertEqual(read_cache("cachecheck", self.q, self.lines)["answer"], "Alpha opened.")
            self.write_cache(None, [])
            permit.reset_mock()
            self.assertTrue(read_cache("cachecheck", self.q, self.lines)["invalid"])
            permit.assert_not_called()

    def test_missing_and_mismatched_inputs_fail_closed(self):
        with patch.dict(os.environ, {}, clear=True):
            with self.assertRaises(RuntimeError):
                read_cache("cacheraw", self.q, self.lines)
        self.write_cache([], [])
        self.path.write_bytes(b"{}")
        with self.assertRaisesRegex(RuntimeError, "SHA256"):
            read_cache("cacheraw", self.q, self.lines)


if __name__ == "__main__":
    unittest.main()
