"""Contrast literal and repeated propositions, outside semantic route scores."""
from pathlib import Path
import json
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent / "phase2"))
from cpu_binding import read_cpu
from soft_binding import read_soft
from fact_reader import read_fact_syntax


def probe():
    rows = []
    for question, first, second, repeat in [
        ("What are the owner and deadline?", "The owner is Mira.", "The deadline is Friday.", "Mira is the owner."),
        ("What are the location and time?", "The location is Oak Hall.", "The time is noon.", "Oak Hall is the location."),
        ("What are the name and address?", "The name is Rowan.", "The address is 12 Church Street.", "Rowan is the name."),
    ]:
        for condition, other in (("distinct", second), ("duplicate", first), ("restated", repeat)):
            for shared in (True, False):
                texts = [first + " " + other] if shared else [first, other]
                lines = [dict(text=t, speaker="user", date="2026-01-01") for t in texts]

                def supplied(q, atoms):
                    assert q == question and [a["text"] for a in atoms] == [first, other]
                    return dict(count=2, slots=[dict(status="supported", id=i) for i in (0, 1)], tokens=0)

                for mode in ("linecpu", "factcpu", "softline", "softfact", "supplied"):
                    if mode == "supplied":
                        result = read_fact_syntax(question, lines, supplied)
                    else:
                        result = (read_soft if mode.startswith("soft") else read_cpu)(mode, question, lines)
                    assert result["tokens"] == 0 and result["countTrace"]["count"] == 2
                    rows.append(dict(mode=mode, question=question, condition=condition, shared=shared,
                                     invalid=bool(result.get("invalid")), answered=result["answer"] is not None,
                                     sources=result["evidence"]))
    return rows


if __name__ == "__main__":
    print(json.dumps(probe(), sort_keys=True))
