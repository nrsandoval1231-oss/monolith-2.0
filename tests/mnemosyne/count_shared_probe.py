"""Isolate the two-line requirement using supplied slot and count decisions."""
import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent / "phase2"))
from count_reader import read_count
from rolebind_reader import read_rolebind


def probe():
    rows = []
    for question, facts in [
        ("What are the owner and deadline?", ["The owner is Mira.", "The deadline is Friday."]),
        ("What are the location and time?", ["The location is Oak Hall.", "The time is noon."]),
        ("What are the name and address?", ["The name is Rowan.", "The address is 12 Church Street."]),
    ]:
        for shared in (True, False):
            texts = [" ".join(facts)] if shared else facts
            lines = [dict(text=t, speaker="user", date="2026-01-01") for t in texts]

            def propose(q, sources):
                assert q == question and sources == lines
                return dict(count=2, slots=[dict(status="supported", id=i)
                                           for i in (0, len(lines) - 1)], tokens=0)

            def count(q):
                assert q == question
                return {"usage": {"total_tokens": 1}, "choices": [
                    {"finish_reason": "stop", "message": {"content": '{"count":2}'}}]}

            for mode in ("rolebind", "countsyntax", "countmodel"):
                result = (read_rolebind(question, lines, propose) if mode == "rolebind"
                          else read_count(mode, question, lines, propose, count))
                if mode != "rolebind":
                    assert result["countTrace"]["count"] == 2
                rows.append(dict(question=question, shared=shared, mode=mode,
                                 invalid=bool(result.get("invalid")), retained=result["answer"] is not None))
    return dict(rows=rows, inference_calls=0, simulated_usage=True)


if __name__ == "__main__":
    print(json.dumps(probe(), sort_keys=True))
