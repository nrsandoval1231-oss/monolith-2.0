import json
import unittest

from joint_plan import decode_joint, joint_plan, joint_schema


def response(count=2, first=None, second=None, tokens=42, finish="stop"):
    value = {"count": count,
             "slot0": first if first is not None else {"status": "supported", "id": 1},
             "slot1": second if second is not None else {"status": "supported", "id": 0}}
    return {"usage": {"total_tokens": tokens}, "choices": [
        {"finish_reason": finish, "message": {"content": json.dumps(value)}}]}


class JointPlanTests(unittest.TestCase):
    def setUp(self):
        self.lines = [{"text": "The deadline is Friday.", "date": "2026-01-02", "speaker": "owner"},
                      {"text": "Mira owns it.", "date": "2026-01-02", "speaker": "owner"}]

    def run_body(self, body, question):
        calls = []
        def infer(q, lines):
            calls.append((q, lines))
            return decode_joint(body, len(lines))
        result = joint_plan(question, self.lines, infer)
        self.assertEqual(calls, [(question, self.lines)])
        return result

    def test_coordinated_nouns_preserve_order(self):
        result = self.run_body(response(), "What are the owner and deadline for the project?")
        self.assertEqual(result, {"answer": "Mira owns it.; The deadline is Friday.",
                                  "evidence": [0, 1], "tokens": 42,
                                  "bindings": [{"text": "Mira owns it.", "evidence": [1]},
                                               {"text": "The deadline is Friday.", "evidence": [0]}]})

    def test_single_qualified_request(self):
        result = self.run_body(response(1, second={"status": "absent", "id": None}),
                               "Who owns the project with the Friday deadline?")
        self.assertEqual(result, {"answer": "Mira owns it.", "evidence": [1], "tokens": 42})

    def test_missing_and_superseded_abstain(self):
        for status in ("absent", "outdated", "ambiguous"):
            result = self.run_body(response(second={"status": status, "id": None}),
                                   "Who owns it and when is it due?")
            self.assertEqual(result, {"answer": None, "evidence": [], "tokens": 42})

    def test_corrected_fact_selected(self):
        self.lines.append({"text": "Correction: deadline is Monday.", "date": "2026-01-03", "speaker": "owner"})
        result = self.run_body(response(second={"status": "supported", "id": 2}),
                               "What are the owner and current deadline?")
        self.assertEqual(result["bindings"][1]["evidence"], [2])

    def test_invalid_transport_and_decisions(self):
        for body in (response(count=3), response(count=True), response(tokens=0),
                     response(finish="length"), response(first={"status": "supported", "id": True}),
                     response(second={"status": "supported", "id": 9}),
                     response(second={"status": "absent", "id": 0}), response(count=1)):
            result = self.run_body(body, "Who and when?")
            self.assertTrue(result["invalid"])
            self.assertIsNone(result["answer"])
            self.assertEqual(result["evidence"], [])

    def test_missing_text_and_invalid_injection(self):
        self.lines[1]["text"] = " "
        self.assertTrue(self.run_body(response(), "Who and when?")["invalid"])
        self.assertTrue(joint_plan("Who?", self.lines, lambda *_: {"tokens": 3})["invalid"])

    def test_schema_requires_count_and_slots(self):
        schema = joint_schema(2)
        self.assertEqual(set(schema["required"]), {"count", "slot0", "slot1"})
        self.assertFalse(schema["additionalProperties"])

    def test_unavailable_reader_abstains(self):
        def unavailable(*args):
            raise OSError("unavailable")
        self.assertEqual(joint_plan("Who?", self.lines, unavailable),
                         {"answer": None, "evidence": [], "tokens": 0, "invalid": True})


if __name__ == "__main__":
    unittest.main()
