"""Offline sensitivity to sentence-initial casing and repeated entity nouns."""
import json

from preface_bank import generate
from reader import run
from slot_align import _requests, _subjects, _words


def compare():
    cases, labels = generate(75629)
    out = []
    for case, label in zip(cases, labels, strict=True):
        if label["style"] != "intro":
            continue
        original = case["question"]
        lines = [dict(text=t["content"], date=s["capturedAt"][:10], speaker=t["role"])
                 for s in case["history"] for t in s["turns"]]
        for style, q in (("original", original), ("lower", original[0].lower() + original[1:])):
            context, parts = _requests(q)
            out.append(dict(pair=label["pair_id"], case=case["id"], style=style, question=q,
                            words=[_words(p) for p in parts],
                            subjects=[sorted(_subjects(context, p)) for p in parts],
                            reply=run("slotalign", q, lines)))
    controls = []
    for noun in ("", " project"):
        topic = "Cedar" + noun
        q = f"What was the {topic} budget? What was the {topic} capacity?"
        lines = [dict(text=f"The {topic} {key} was {number}.", date="2026-12-01", speaker="user")
                 for key, number in (("budget", 42), ("capacity", 80))]
        controls.append(dict(question=q, lines=lines,
                             replies={mode: run(mode, q, lines) for mode in ("slotalign", "prefguard")}))
    return dict(casing=out, entity=controls)


if __name__ == "__main__":
    print(json.dumps(compare(), sort_keys=True))
