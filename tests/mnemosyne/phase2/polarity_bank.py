"""Build single-request development cases without exposing labels to a reader."""
import json
from pathlib import Path
import sys


def generate():
    rows = json.loads(Path(__file__).with_name("polarity_cases.json").read_bytes())
    assert len(rows) == 32
    cases, labels = [], []
    for i, row in enumerate(rows):
        index = row["expected"]
        answers = row["lines"]
        assert (index is None) == (i % 4 == 1)
        turns = [dict(role="user", content=text) for text in answers]
        turns.append(dict(role="assistant", content="Recorded."))
        key = f"polarity-{i:03d}"
        required = range(len(answers)) if index is None else [index]
        cases.append(dict(id=key, category="polarity", question=row["question"],
                          expected=None if index is None else answers[index],
                          history=[dict(capturedAt="2026-11-10T09:00:00Z", turns=turns)],
                          required=[dict(session=0, turn=k) for k in required]))
        labels.append(dict(id=key, scenario=i // 4, count=1,
                           condition=["direct", "conflict", "other_entity", "other_value"][i % 4]))
    return cases, labels


if __name__ == "__main__":
    bank, labels = generate()
    Path(sys.argv[1]).write_bytes(json.dumps(labels).encode())
    print(json.dumps(bank))
