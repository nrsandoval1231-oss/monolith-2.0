"""Unscored counterexamples for relation direction, negation and answer type."""
from pathlib import Path
import json
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent / "phase2"))
from relation_reader import read_relation
from open_frames import read_open
from soft_binding import read_soft


def probe():
    pairs = [
        ("Who manages Nori?", "Pia manages Nori.", "Nori manages Pia.", "Pia does not manage Nori."),
        ("Who hired Taro?", "Teal hired Taro.", "Taro hired Teal.", "Teal did not hire Taro."),
        ("Who owns the kettle?", "Ada owns the kettle.", "The kettle belongs to nobody.", "Ada does not own the kettle."),
        ("When does the class start?", "The class starts on Monday.", "The class starts in Oslo.", "The class does not start on Monday."),
        ("Where does the class start?", "The class starts in Oslo.", "The class starts on Monday.", "The class does not start in Oslo."),
    ]
    rows = []
    for question, positive, distractor, negative in pairs:
        for condition, texts in (("direct", [positive]), ("distractor", [distractor]),
                                 ("negated", [negative]), ("conflict", [positive, negative]),
                                 ("mixed", [distractor, positive])):
            lines = [dict(text=t, speaker="user", date="2026-01-01") for t in texts]
            for mode, reader in (("softfact", read_soft), ("relfixed", read_relation),
                                 ("relation", read_relation), ("openfixed", read_open), ("openframe", read_open)):
                result = reader(mode, question, lines)
                expected = positive if condition in ("direct", "mixed") else None
                assert result["tokens"] == 0
                rows.append(dict(mode=mode, question=question, condition=condition, texts=texts,
                                 expected=expected, result=result))
    return rows


if __name__ == "__main__":
    print(json.dumps(probe(), sort_keys=True))
