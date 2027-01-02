"""Fresh exposed synthetic question-segmentation development cases."""

import argparse
import json
import random
import sys
from pathlib import Path


# Entity, neighbor, and two (question, source, value, superseded value) facts.
ROWS = (
    ("Amber bell", "Copper bell", ("Who cast Amber bell?", "Mira cast Amber bell.", "Mira", "Nora"), ("Where does Amber bell hang?", "Amber bell hangs in the west tower.", "west tower", "east tower")),
    ("Atlas atlas", "Delta atlas", ("Which year does Atlas atlas cover?", "Atlas atlas covers 1886.", "1886", "1881"), ("Who compiled Atlas atlas?", "Ivo compiled Atlas atlas.", "Ivo", "Ezra")),
    ("Beryl beacon", "Garnet beacon", ("What signal does Beryl beacon emit?", "Beryl beacon emits a triple flash.", "triple flash", "double flash"), ("Who services Beryl beacon?", "Tess services Beryl beacon.", "Tess", "Jude")),
    ("Citrine clock", "Topaz clock", ("What drives Citrine clock?", "Citrine clock uses a pendulum.", "pendulum", "spring"), ("When was Citrine clock wound?", "Citrine clock was wound on Thursday.", "Thursday", "Tuesday")),
    ("Dapple mask", "Mottle mask", ("Who carved Dapple mask?", "Sela carved Dapple mask.", "Sela", "Lena"), ("What wood is Dapple mask made of?", "Dapple mask is made of alder.", "alder", "birch")),
    ("Elm telescope", "Ash telescope", ("Where is Elm telescope installed?", "Elm telescope is installed on Ridge hill.", "Ridge hill", "Vale hill"), ("Who aligned Elm telescope?", "Pavel aligned Elm telescope.", "Pavel", "Dora")),
    ("Fable manuscript", "Fable fragment", ("Who copied Fable manuscript?", "Niam copied Fable manuscript.", "Niam", "Arlo"), ("What script does Fable manuscript use?", "Fable manuscript uses uncial script.", "uncial script", "italic script")),
    ("Gilt compass", "Silver compass", ("Where was Gilt compass found?", "Gilt compass was found at Elm inlet.", "Elm inlet", "Ash inlet"), ("Who cleaned Gilt compass?", "Rafi cleaned Gilt compass.", "Rafi", "Vera")),
    ("Halo lantern", "Flare lantern", ("What oil does Halo lantern burn?", "Halo lantern burns walnut oil.", "walnut oil", "olive oil"), ("When was Halo lantern lit?", "Halo lantern was lit at midnight.", "midnight", "sunset")),
    ("Indigo banner", "Azure banner", ("Who stitched Indigo banner?", "Mei stitched Indigo banner.", "Mei", "Ada"), ("What border does Indigo banner have?", "Indigo banner has a silver border.", "silver border", "gold border")),
    ("Jade sundial", "Onyx sundial", ("Where is Jade sundial mounted?", "Jade sundial is mounted on Fern terrace.", "Fern terrace", "Rose terrace"), ("Who calibrated Jade sundial?", "Oren calibrated Jade sundial.", "Oren", "Eli")),
    ("Knot tapestry", "Loop tapestry", ("What fiber is Knot tapestry woven from?", "Knot tapestry is woven from flax.", "flax", "wool"), ("Who repaired Knot tapestry?", "Una repaired Knot tapestry.", "Una", "Iris")),
    ("Lapis mosaic", "Jasper mosaic", ("Who laid Lapis mosaic?", "Hugo laid Lapis mosaic.", "Hugo", "Niko"), ("Where is Lapis mosaic set?", "Lapis mosaic is set in the south foyer.", "south foyer", "north foyer")),
    ("Murmur organ", "Ripple organ", ("When was Murmur organ tuned?", "Murmur organ was tuned in February.", "February", "March"), ("Who tuned Murmur organ?", "Esme tuned Murmur organ.", "Esme", "Inga")),
    ("Nacre fossil", "Pearl fossil", ("Where was Nacre fossil found?", "Nacre fossil was found in Slate quarry.", "Slate quarry", "Clay quarry"), ("Who catalogued Nacre fossil?", "Zara catalogued Nacre fossil.", "Zara", "Asha")),
    ("Orbit model", "Ellipse model", ("What material forms Orbit model?", "Orbit model is made of brass.", "brass", "bronze"), ("Who assembled Orbit model?", "Jana assembled Orbit model.", "Jana", "Kora")),
    ("Parchment seal", "Wax seal", ("Who engraved Parchment seal?", "Lio engraved Parchment seal.", "Lio", "Sol"), ("Where is Parchment seal stored?", "Parchment seal is stored in drawer nine.", "drawer nine", "drawer five")),
    ("Quartz lens", "Opal lens", ("Who polished Quartz lens?", "Anya polished Quartz lens.", "Anya", "Jori"), ("When was Quartz lens checked?", "Quartz lens was checked in August.", "August", "July")),
    ("Ripple chart", "Wave chart", ("What scale does Ripple chart use?", "Ripple chart uses a regional scale.", "regional scale", "local scale"), ("Who drew Ripple chart?", "Vito drew Ripple chart.", "Vito", "Remy")),
    ("Saffron scroll", "Ochre scroll", ("Where was Saffron scroll found?", "Saffron scroll was found in Elm chest.", "Elm chest", "Oak chest"), ("Who unrolled Saffron scroll?", "Cora unrolled Saffron scroll.", "Cora", "Nell")),
)


def generate(seed):
    rng = random.Random(seed)
    order = list(range(len(ROWS)))
    rng.shuffle(order)
    bank, labels = [], []
    for index, row_index in enumerate(order):
        entity, neighbor, *facts = ROWS[row_index]
        missing = row_index % 5 == 4
        corrected = row_index % 4 == 1 and not missing
        question_order, session_order = [0, 1], [0, 1]
        rng.shuffle(question_order)
        rng.shuffle(session_order)
        history, refs, sentences = [], [None, None], [None, None]
        for session, k in enumerate(session_order):
            question, sentence, value, old = facts[k]
            turns = [
                {"role": "user", "content": f"Check the entry for {neighbor} first."},
                {"role": "assistant", "content": sentence.replace(entity, neighbor).replace(value, old)},
                {"role": "user", "content": f"Now open the separate {entity} entry."},
            ]
            role = "user" if (row_index + session) % 2 else "assistant"
            if corrected and k == 0:
                turns.append({"role": role, "content": sentence.replace(value, old)})
                turns.append({"role": "user", "content": "That earlier value needs correction."})
            if missing and k == row_index % 2:
                sentence = f"The {entity} entry leaves this detail unrecorded."
            turns.append({"role": role, "content": sentence})
            refs[k] = {"session": session, "turn": len(turns) - 1}
            sentences[k] = sentence
            turns.append({"role": "assistant", "content": f"The {entity} entry is filed separately."})
            history.append({"capturedAt": f"2026-10-{session + 10:02d}T09:00:00Z", "turns": turns})
        questions = [facts[k][0] for k in question_order]
        style = row_index % 5
        question = (
            f"{questions[0]} {questions[1]}",
            f"I need two details. {questions[0]} Also, {questions[1]}",
            f"For my notes — {questions[0]} And {questions[1]}",
            f"Please check both: {questions[0]}\n{questions[1]}",
            f"Quick follow-up! {questions[0]} {questions[1]}",
        )[style]
        ident = f"segment-{seed}-{index:04d}"
        bank.append({"id": ident, "category": "multi_claim_segmentation", "question": question,
                     "history": history, "expected": None if missing else " ".join(sentences[k] for k in question_order),
                     "required": [refs[k] for k in question_order]})
        labels.append({"id": ident, "claims": [
            {"value": None if missing and k == row_index % 2 else facts[k][2], **refs[k]}
            for k in question_order]})
    return bank, labels


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", type=int, default=731903)
    parser.add_argument("--labels", type=Path, required=True)
    args = parser.parse_args()
    bank, labels = generate(args.seed)
    args.labels.write_text(json.dumps(labels, ensure_ascii=False) + "\n", encoding="utf-8")
    sys.stdout.buffer.write((json.dumps(bank, ensure_ascii=False) + "\n").encode("utf-8"))


if __name__ == "__main__":
    main()
