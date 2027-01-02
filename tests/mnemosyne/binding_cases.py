"""Fresh exposed synthetic cases for two-claim evidence binding."""

import argparse
import json
import random
import sys
from pathlib import Path


# Each row names a target and a different item sharing its descriptive attribute.
# Each fact is a question, a supporting sentence, and the answer span.
ROWS = (
    ("archives", "Aster ledger", "blue", "Bracken ledger", ("Who bound Aster ledger?", "Lena bound Aster ledger.", "Lena"), ("Where is Aster ledger stored?", "Aster ledger is stored in cabinet nine.", "cabinet nine")),
    ("archives", "Cairn folio", "red", "Dune folio", ("Who catalogued Cairn folio?", "Omar catalogued Cairn folio.", "Omar"), ("What seal does Cairn folio carry?", "Cairn folio carries a wax seal.", "wax seal")),
    ("archives", "Ember register", "green", "Flint register", ("When was Ember register checked?", "Ember register was checked on Monday.", "Monday"), ("Which shelf holds Ember register?", "Shelf eleven holds Ember register.", "Shelf eleven")),
    ("archives", "Garnet index", "white", "Hazel index", ("Who reviewed Garnet index?", "Nora reviewed Garnet index.", "Nora"), ("What binding does Garnet index have?", "Garnet index has a cloth binding.", "cloth binding")),
    ("nurseries", "Iris bed", "striped", "Jade bed", ("Who planted Iris bed?", "Eli planted Iris bed.", "Eli"), ("What mulch covers Iris bed?", "Iris bed has pine mulch.", "pine mulch")),
    ("nurseries", "Kelp tray", "round", "Larch tray", ("When was Kelp tray watered?", "Kelp tray was watered on Tuesday.", "Tuesday"), ("Where is Kelp tray kept?", "Kelp tray is kept in greenhouse four.", "greenhouse four")),
    ("nurseries", "Moss plot", "square", "Nettle plot", ("Who checks Moss plot?", "Asha checks Moss plot.", "Asha"), ("What soil does Moss plot use?", "Moss plot uses loam soil.", "loam soil")),
    ("nurseries", "Olive pot", "plain", "Poppy pot", ("What fertilizer does Olive pot receive?", "Olive pot receives kelp meal.", "kelp meal"), ("When is Olive pot moved?", "Olive pot is moved at noon.", "noon")),
    ("theaters", "Quartz rehearsal", "matinee", "Reed rehearsal", ("Who cues Quartz rehearsal?", "Tessa cues Quartz rehearsal.", "Tessa"), ("Where is Quartz rehearsal held?", "Quartz rehearsal is held in studio two.", "studio two")),
    ("theaters", "Slate production", "comedy", "Thyme production", ("Who directs Slate production?", "Vik directs Slate production.", "Vik"), ("What backdrop does Slate production use?", "Slate production uses a canvas backdrop.", "canvas backdrop")),
    ("theaters", "Umber show", "evening", "Velvet show", ("When does Umber show open?", "Umber show opens on Friday.", "Friday"), ("Who briefs Umber show?", "Mira briefs Umber show.", "Mira")),
    ("theaters", "Wren staging", "touring", "Yarrow staging", ("What prop marks Wren staging?", "Wren staging uses a brass lantern.", "brass lantern"), ("Where is Wren staging rehearsed?", "Wren staging is rehearsed in hall six.", "hall six")),
    ("shipping", "Amber parcel", "fragile", "Bronze parcel", ("Who packed Amber parcel?", "Jules packed Amber parcel.", "Jules"), ("Where does Amber parcel go?", "Amber parcel goes to depot eight.", "depot eight")),
    ("shipping", "Coral crate", "sealed", "Denim crate", ("What label does Coral crate carry?", "Coral crate carries a linen label.", "linen label"), ("When was Coral crate weighed?", "Coral crate was weighed at dawn.", "dawn")),
    ("shipping", "Ecru pallet", "heavy", "Fawn pallet", ("Who inspected Ecru pallet?", "Rina inspected Ecru pallet.", "Rina"), ("Where is Ecru pallet staged?", "Ecru pallet is staged in bay five.", "bay five")),
    ("shipping", "Gilt bundle", "small", "Haze bundle", ("When is Gilt bundle collected?", "Gilt bundle is collected on Thursday.", "Thursday"), ("Who signs for Gilt bundle?", "Noel signs for Gilt bundle.", "Noel")),
)

SUPERSEDED = {1: "Ada", 5: "Wednesday", 9: "Sol", 13: "paper label"}


def generate(seed):
    rng = random.Random(seed)
    order = list(range(len(ROWS)))
    rng.shuffle(order)
    bank, labels = [], []
    for index, row in enumerate(order):
        domain, subject, attribute, neighbor, *facts = ROWS[row]
        unknown = row % 4 == 3
        missing_claim = (row // 4) % 2
        corrected = row % 4 == 1
        question_order = [0, 1]
        if rng.randrange(2):
            question_order.reverse()
        evidence_order = [0, 1]
        rng.shuffle(evidence_order)
        history, refs = [], [None, None]

        def add(role, content):
            session = len(history)
            history.append({"capturedAt": f"2026-07-{session + 10:02d}T09:00:00Z",
                            "turns": [{"role": role, "content": content}]})
            return {"session": session, "turn": 0}

        # The shared attribute identifies a distractor without establishing identity.
        add("user", f"{subject} and {neighbor} both have the {attribute} designation.")
        add("assistant", f"The record for {neighbor} is separate from {subject}. "
            f"Its record says: {facts[0][1].replace(subject, neighbor)}")
        for k in evidence_order:
            question, sentence, value = facts[k]
            role = "user" if (row + k) % 2 == 0 else "assistant"
            if corrected and k == 0:
                old_sentence = sentence.replace(value, SUPERSEDED[row])
                add(role, f"Earlier draft: {old_sentence}")
                sentence = f"Correction for {subject}: {sentence}"
            if unknown and k == missing_claim:
                sentence = f"The record for {subject} does not answer this question: {question}"
            refs[k] = add(role, sentence)
        ident = f"binding-{seed}-{index:04d}"
        question = " ".join(facts[k][0] for k in question_order)
        expected = None if unknown else " ".join(facts[k][1] for k in question_order)
        bank.append({"id": ident, "category": "binding_" + domain, "question": question,
                     "history": history, "expected": expected,
                     "required": [refs[k] for k in question_order]})
        labels.append({"id": ident, "claims": [
            {"value": None if unknown and k == missing_claim else facts[k][2], **refs[k]}
            for k in question_order]})
    return bank, labels


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", type=int, default=57521)
    parser.add_argument("--labels", type=Path, required=True)
    args = parser.parse_args()
    bank, labels = generate(args.seed)
    args.labels.write_text(json.dumps(labels, ensure_ascii=False) + "\n", encoding="utf-8")
    sys.stdout.buffer.write((json.dumps(bank, ensure_ascii=False) + "\n").encode("utf-8"))


if __name__ == "__main__":
    main()
