import json
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).parent))
import checker


class Response:
    status = 200

    def __init__(self, output, tokens=10, finish="stop"):
        self.body = {"choices": [{"finish_reason": finish,
                                 "message": {"content": json.dumps(output)}}],
                     "usage": {"total_tokens": tokens}}

    def read(self):
        return json.dumps(self.body).encode()


class Connection:
    def __init__(self, response):
        self.response = response
        self.closed = False
        self.payload = None

    def request(self, method, path, body, headers):
        assert (method, path) == ("POST", "/v1/chat/completions")
        self.payload = json.loads(body)

    def getresponse(self):
        return self.response

    def close(self):
        self.closed = True


def step(claim, lines, deps=()):
    return {"claim": claim, "lines": lines, "depends_on": list(deps)}


class CheckerTests(unittest.TestCase):
    def setUp(self):
        self.lines = [{"text": t, "date": "2026-01-01", "speaker": s}
                      for t, s in [("Luis reports to Dana.", "user"),
                                   ("Mara assigned Luis.", "assistant"),
                                   ("Thanks.", "user")]]
        self.proposal = {"answer": "Dana", "steps": [
            step("Mara assigned Luis", [1]),
            step("Luis reports to Dana", [0]),
            step("Dana manages the assignee", [0, 1], [0, 1])]}
        self.verdict = {"verdict": "supported", "answer": "Dana", "evidence": [1, 0]}

    def run_reader(self, *responses):
        connections = [Connection(r) for r in responses]
        with patch.object(checker.http.client, "HTTPConnection", side_effect=connections) as factory:
            output = checker.checker("Who manages the assignee?", self.lines)
        for call in factory.call_args_list:
            self.assertEqual(call.args, ("127.0.0.1", 18764))
        for conn in connections[:factory.call_count]:
            self.assertTrue(conn.closed)
        return output, connections, factory.call_count

    def test_two_pass_proof_and_usage(self):
        out, conns, calls = self.run_reader(Response(self.proposal, 17), Response(self.verdict, 23))
        self.assertEqual(out, {"answer": "Dana", "evidence": [0, 1], "tokens": 40})
        self.assertEqual(calls, 2)
        first = json.loads(conns[0].payload["messages"][1]["content"])
        second = json.loads(conns[1].payload["messages"][1]["content"])
        self.assertEqual(first["excerpts"][1]["speaker"], "assistant")
        self.assertEqual(first["excerpts"][2]["id"], 2)
        self.assertEqual(second["proposal"], self.proposal)
        self.assertEqual(second["excerpts"], first["excerpts"])
        self.assertNotEqual(conns[0].payload["messages"][0], conns[1].payload["messages"][0])

    def test_abstention_and_conflict_account_usage(self):
        out, _, calls = self.run_reader(Response({"answer": None, "steps": []}, 7))
        self.assertEqual(out, {"answer": None, "evidence": [], "tokens": 7})
        self.assertEqual(calls, 1)
        out, _, _ = self.run_reader(Response(self.proposal, 7),
                                   Response({"verdict": "conflict", "answer": None, "evidence": []}, 9))
        self.assertEqual(out, {"answer": None, "evidence": [], "tokens": 16})

    def test_bad_proofs_and_protocol_fail_closed(self):
        for proposal in [
            {"answer": None, "steps": [step("x", [0])]},
            {"answer": "Dana", "steps": [step("x", [True])]},
            {"answer": "Dana", "steps": [step("x", [99])]},
            {"answer": "Dana", "steps": [step("x", [0]), step("y", [1])]},
            {"answer": "Dana", "steps": [step("x", [0], [0])]},
        ]:
            with self.subTest(proposal=proposal):
                out, _, calls = self.run_reader(Response(proposal))
                self.assertTrue(out["invalid"])
                self.assertIsNone(out["answer"])
                self.assertEqual(calls, 1)
        out, _, _ = self.run_reader(Response(self.proposal, finish="length"))
        self.assertTrue(out["invalid"])

    def test_verifier_cannot_change_answer_or_add_evidence(self):
        for verdict in [
            {"verdict": "supported", "answer": "Mara", "evidence": [0]},
            {"verdict": "supported", "answer": "Dana", "evidence": [0, 2]},
            {"verdict": "insufficient", "answer": "Dana", "evidence": []},
            {"verdict": "supported", "answer": "Dana", "evidence": []},
        ]:
            with self.subTest(verdict=verdict):
                out, _, _ = self.run_reader(Response(self.proposal), Response(verdict))
                self.assertTrue(out["invalid"])
                self.assertIsNone(out["answer"])

    def test_usage_is_required(self):
        with self.assertRaisesRegex(RuntimeError, "usage"):
            self.run_reader(Response(self.proposal, tokens=0))


if __name__ == "__main__":
    unittest.main()
