"""Focused synthetic checks for campaign scoring and transfer guardrails."""
import contextlib
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import campaign


def prediction(answer="Mara", **changes):
    row = {"answer": answer, "abstained": answer is None, "invalid": False,
           "intact": True, "cited": [] if answer is None else [0],
           "coveredRequired": {"all": True, "unrelated": 0, "total": 1},
           "tokens": 10, "ms": 2}
    row.update(changes)
    return row


class ClassificationTests(unittest.TestCase):
    def test_correct_and_unknown(self):
        self.assertTrue(campaign.classify({"expected": "mara"}, prediction("  MARA "))["pass"])
        result = campaign.classify({"expected": None}, prediction(None))
        self.assertTrue(result["pass"])
        self.assertFalse(result["unsupported"])
        self.assertTrue(result["should_abstain"])

    def test_failure_modes(self):
        cases = [
            ("invalid", "Mara", prediction(invalid=True)),
            ("delivery", "Mara", prediction(intact=False)),
            ("false_abstention", "Mara", prediction(None)),
            ("overanswer", None, prediction()),
            ("wrong", "Nell", prediction()),
            ("unsupported", "Mara", prediction(cited=[])),
            ("coverage", "Mara", prediction(coveredRequired={"all": False, "unrelated": 0})),
            ("extraneous", "Mara", prediction(coveredRequired={"all": True, "unrelated": 1})),
        ]
        for reason, expected, row in cases:
            with self.subTest(reason=reason):
                result = campaign.classify({"expected": expected}, row)
                self.assertFalse(result["pass"])
                self.assertEqual(result["failure"], reason)
        self.assertTrue(campaign.classify({"expected": "Nell"}, prediction())["unsupported"])
        self.assertTrue(campaign.classify({"expected": "Mara"}, prediction(intact=False))["lost"])

    def test_disposition_must_agree_with_answer(self):
        for row in (prediction(None, abstained=False), prediction(abstained=True)):
            with self.assertRaisesRegex(ValueError, "disposition"):
                campaign.classify({"expected": None}, row)


class PrepareTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.bank = self.root / "bank.json"
        self.folder = self.root / "receipts"
        self.folder.mkdir()
        self.cases = [{"id": "a", "category": "one", "expected": "Mara",
                       "required": [{"session": 0, "turn": 0}]},
                      {"id": "b", "category": "two", "expected": None,
                       "required": [{"session": 0, "turn": 0}]}]
        self.bank.write_text(json.dumps(self.cases), encoding="utf8")
        self.spec = {"bank": campaign.digest(self.bank), "arms": [campaign.BASE],
                     "sources": {"code": "hash"}, "model": "model", "engine": "engine"}
        self.write_spec()
        self.rows = []
        for case in self.cases:
            row = prediction(case["expected"])
            row.update(id=case["id"], retain=False, fallback=False,
                       checks={"passagesValid": True}, attempts=[{}])
            self.rows.append(row)
        self.write_receipt()

    def write_spec(self):
        (self.folder / "manifest.json").write_text(json.dumps(self.spec), encoding="utf8")

    def write_receipt(self):
        path = self.folder / (campaign.BASE + ".jsonl")
        path.write_text("".join(json.dumps(r) + "\n" for r in self.rows), encoding="utf8")
        receipt = {"sha256": campaign.digest(path), "tokens": sum(r["tokens"] for r in self.rows)}
        (self.folder / (campaign.BASE + ".json")).write_text(json.dumps(receipt), encoding="utf8")

    def test_prepare_valid_and_bank_mismatch(self):
        bank, report = campaign.prepare(self.bank, self.folder)
        self.assertEqual(len(bank["cases"]), 2)
        self.assertEqual(report["results"][campaign.BASE]["strict"], 2)
        self.assertEqual(report["results"][campaign.BASE]["correct_abstentions"], 1)
        self.bank.write_text("[]", encoding="utf8")
        with self.assertRaisesRegex(ValueError, "Bank mismatch"):
            campaign.prepare(self.bank, self.folder)

    def test_receipt_and_token_integrity(self):
        path = self.folder / (campaign.BASE + ".jsonl")
        path.write_text("changed", encoding="utf8")
        with self.assertRaisesRegex(ValueError, "Receipt mismatch"):
            campaign.prepare(self.bank, self.folder)
        self.write_receipt()
        receipt = self.folder / (campaign.BASE + ".json")
        data = json.loads(receipt.read_bytes())
        data["tokens"] += 1
        receipt.write_text(json.dumps(data), encoding="utf8")
        with self.assertRaisesRegex(ValueError, "Token mismatch"):
            campaign.prepare(self.bank, self.folder)

    def test_invalid_route_rejected(self):
        self.rows[0]["fallback"] = True
        self.write_receipt()
        with self.assertRaisesRegex(ValueError, "Invalid route receipt"):
            campaign.prepare(self.bank, self.folder)

    def test_unbalanced_categories_rejected(self):
        self.cases[1]["category"] = "one"
        self.cases.append(dict(self.cases[1], id="c", category="two"))
        self.cases.append(dict(self.cases[1], id="d", category="two"))
        self.cases.append(dict(self.cases[1], id="e", category="three"))
        self.bank.write_text(json.dumps(self.cases), encoding="utf8")
        self.spec["bank"] = campaign.digest(self.bank)
        self.write_spec()
        for case in self.cases[2:]:
            self.rows.append(dict(self.rows[1], id=case["id"]))
        self.write_receipt()
        with self.assertRaisesRegex(ValueError, "balanced"):
            campaign.prepare(self.bank, self.folder)

    def test_transfer_rejects_same_bank_or_changed_identity(self):
        _, report = campaign.prepare(self.bank, self.folder)
        frozen = {"manifest": dict(self.spec), "candidate": campaign.BASE}
        transfer = self.root / "frozen.json"
        for field in ("bank", "sources", "model", "engine", "arms"):
            with self.subTest(field=field):
                frozen["manifest"] = dict(self.spec, bank="other-bank")
                if field != "bank":
                    frozen["manifest"][field] = "different"
                else:
                    frozen["manifest"]["bank"] = self.spec["bank"]
                transfer.write_text(json.dumps(frozen), encoding="utf8")
                with self.assertRaisesRegex(ValueError, "Invalid transfer"):
                    campaign.campaign(self.bank, self.folder, self.root / "out", transfer)

    def test_transfer_uses_frozen_candidate_without_search(self):
        frozen = {"manifest": dict(self.spec, bank="other-bank"), "candidate": "retain-local"}
        transfer = self.root / "frozen.json"
        transfer.write_text(json.dumps(frozen), encoding="utf8")
        with patch.object(campaign.subprocess, "run", side_effect=AssertionError("unexpected search")):
            with contextlib.redirect_stdout(io.StringIO()):
                campaign.campaign(self.bank, self.folder, self.root / "out", transfer)
        report = json.loads((self.root / "out" / "summary.json").read_bytes())
        self.assertEqual(report["candidate"], "retain-local")
        self.assertEqual(report["status"], "transfer")
        self.assertEqual(report["source"], campaign.digest(transfer))


if __name__ == "__main__":
    unittest.main()
