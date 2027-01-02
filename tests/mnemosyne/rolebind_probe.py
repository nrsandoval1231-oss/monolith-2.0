"""Isolate reviewer counterexamples with supplied decisions and no inference."""
import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent / "phase2"))
from rolebind_reader import read_rolebind


def challenges():
    # The desired result is acceptance of the selected line only when it answers
    # the question. Each proposal uses the final line as the proposed source.
    return [
        ("other_subject", "Where was the Atlas launch in 2024?",
         ["The Atlas launch in 2023 was at Rose hall. The Birch launch in 2024 was at Ivy hall."], False),
        ("different_event", "Who led the Atlas launch in 2024?",
         ["Mira led the Atlas launch today. Mira retired in 2023."], True),
        ("answer_role", "Who owns Atlas?",
         ["Atlas builds wooden boats.", "Mira builds wooden boats. She is its owner."], True),
    ]


def probe():
    rows = []
    for label, question, texts, expected in challenges():
        lines = [dict(text=text, date="2024-06-01", speaker="user") for text in texts]

        def supplied(q, sources):
            assert q == question and sources == lines
            return {"count": 1, "slots": [{"status": "supported", "id": len(lines) - 1}], "tokens": 0}

        result = read_rolebind(question, lines, supplied)
        assert not result.get("invalid") and result["tokens"] == 0
        rows.append(dict(mechanism=label, expected_retained=expected,
                         retained=result["answer"] is not None))
    return dict(rows=rows, inference_calls=0)


if __name__ == "__main__":
    print(json.dumps(probe(), sort_keys=True))
