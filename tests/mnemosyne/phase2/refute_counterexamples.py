"""Adverse development probes. Retain failures as results, never as success criteria."""
import json

from reader import run


def examine():
    question = "Who designed the Copper Bridge?"
    fact = "Mira designed the Copper Bridge."
    noise = "The workshop register was checked after lunch."
    cases = [
        ("control", question, [fact], fact),
        ("neutral", question, [fact, noise], fact),
        ("distinct", question, [fact, "Rowan designed the Silver Bridge."], fact),
        ("punctuation", question.rstrip("?"), [fact], fact),
        ("pronoun", question, [fact, "It was designed by Rowan."], None),
        ("delayed", question, [fact, noise, "That identification is false."], None),
        ("property", "What is the Copper Bridge's color?",
         ["The Copper Bridge's color is amber."], "The Copper Bridge's color is amber."),
    ]
    result = {}
    for mode in ("verblex", "refutescope", "refutecheck", "refuteboth"):
        result[mode] = {}
        for name, q, texts, expected in cases:
            raw = run(mode, q, [{"text": text} for text in texts])
            ok = (not raw.get("invalid") and raw["answer"] == expected and
                  raw["evidence"] == ([0] if expected else []))
            result[mode][name] = dict(correct=ok, answered=bool(raw["answer"]))
    return result


if __name__ == "__main__":
    print(json.dumps(examine(), sort_keys=True, indent=2))
