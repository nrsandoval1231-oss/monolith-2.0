"""Synthetic exposed crossover cases for the two-claim gate."""

import argparse
import json
import random
import sys
from pathlib import Path

# Question, noun phrase, embedded question, source template, value, prior value.
ROWS = (
    ("Amber reef survey",
     ("Who signed off on Amber reef survey?", "the sign-off reviewer for Amber reef survey", "who signed off on Amber reef survey", "{value} signed off on Amber reef survey.", "Leona", "Pavel"),
     ("How deep was Amber reef survey's transect?", "the transect depth for Amber reef survey", "how deep the Amber reef survey transect was", "The Amber reef survey transect reached {value}.", "18 meters", "26 meters")),
    ("Saffron puppet show",
     ("Who built the Saffron puppet show set?", "the builder of the Saffron puppet show set", "who built the Saffron puppet show set", "{value} built the Saffron puppet show set.", "Tomas", "Rafi"),
     ("Which hall hosts Saffron puppet show?", "the host hall for Saffron puppet show", "which hall hosts Saffron puppet show", "Saffron puppet show takes place in {value}.", "Fern hall", "Ash hall")),
    ("Porcelain glaze trial",
     ("What additive does Porcelain glaze trial use?", "the additive in Porcelain glaze trial", "what additive Porcelain glaze trial uses", "Porcelain glaze trial uses {value} as its additive.", "feldspar", "kaolin"),
     ("Who documented Porcelain glaze trial?", "the recorder of Porcelain glaze trial", "who documented Porcelain glaze trial", "{value} documented Porcelain glaze trial.", "Nadia", "Iris")),
    ("Cobalt choir rehearsal",
     ("When does Cobalt choir rehearsal begin?", "the start time of Cobalt choir rehearsal", "when Cobalt choir rehearsal begins", "Cobalt choir rehearsal begins at {value}.", "6 p.m.", "7 p.m."),
     ("Who conducts Cobalt choir rehearsal?", "the conductor of Cobalt choir rehearsal", "who conducts Cobalt choir rehearsal", "{value} conducts Cobalt choir rehearsal.", "Ada", "Hugo")),
    ("Maple seed exchange",
     ("Where does Maple seed exchange meet?", "the meeting place of Maple seed exchange", "where Maple seed exchange meets", "Maple seed exchange meets at {value}.", "Orchard barn", "Mill barn"),
     ("What crop does Maple seed exchange feature?", "the featured crop of Maple seed exchange", "what crop Maple seed exchange features", "Maple seed exchange features {value}.", "buckwheat", "millet")),
    ("Quartz balloon flight",
     ("Who piloted Quartz balloon flight?", "the pilot of Quartz balloon flight", "who piloted Quartz balloon flight", "{value} piloted Quartz balloon flight.", "Keiko", "Amir"),
     ("What altitude did Quartz balloon flight reach?", "the peak altitude of Quartz balloon flight", "what altitude Quartz balloon flight reached", "Quartz balloon flight reached {value} at its peak.", "4 kilometers", "6 kilometers")),
)

STYLES = ("direct", "coordinated", "indirect", "compact")


def generate(seed):
    cases = [(i, style, missing) for i in range(len(ROWS))
             for style in STYLES for missing in (False, True)]
    random.Random(seed).shuffle(cases)
    bank, labels = [], []
    for index, (scenario, style, missing) in enumerate(cases):
        entity, *facts = ROWS[scenario]
        order = (0, 1) if scenario % 2 == 0 else (1, 0)
        session_order = (1, 0) if scenario in (0, 3, 4) else (0, 1)
        designated = (0, 0, 1, 1, 0, 0)[scenario]
        missing_index = designated if missing else None
        history, refs, sources = [], [None, None], [None, None]
        for session, k in enumerate(session_order):
            _, _, _, template, value, old = facts[k]
            missing_role = ("user", "assistant")[scenario % 2]
            other_role = "assistant" if missing_role == "user" else "user"
            role = missing_role if k == designated else other_role
            turns = [
                {"role": "user", "content": f"Let's file a note on {entity}."},
                {"role": "assistant", "content": "I am ready to record it."},
            ]
            neighbor = "Indigo " + entity.split(" ", 1)[1]
            turns.append({"role": other_role,
                          "content": template.format(value=old).replace(entity, neighbor)})
            # Keep the correction in the same speaker's voice and the same session.
            if scenario < 4 and k == 1 - designated:
                turns.append({"role": role, "content": template.format(value=old)})
                source = "Correction to my previous entry: " + template.format(value=value)
            elif k == missing_index:
                # This explicitly records an unknown without revealing a value.
                source = f"The record leaves {facts[k][1]} unspecified."
            else:
                source = template.format(value=value)
            turns.append({"role": role, "content": source})
            refs[k] = {"session": session, "turn": len(turns) - 1}
            sources[k] = source
            turns.append({"role": "assistant", "content": "I will keep that entry."})
            history.append({"capturedAt": f"2026-10-{14 + session:02d}T09:00:00Z", "turns": turns})
        first, second = (facts[k] for k in order)
        question = {
            "direct": f"{first[0]} {second[0]}",
            "coordinated": f"I need {first[1]} along with {second[1]}.",
            "indirect": f"Can you establish {first[2]} and {second[2]}?",
            "compact": f"Report {first[1]}; include {second[1]} for {entity}.",
        }[style]
        ident = f"gate-{seed}-{index:04d}"
        bank.append({"id": ident, "category": "multi_claim_planning", "question": question,
                     "history": history, "expected": None if missing else " ".join(sources[k] for k in order),
                     "required": [refs[k] for k in order]})
        labels.append({"id": ident, "scenario": scenario, "style": style,
                       "answerability": "missing" if missing else "answerable",
                       "fact_order": list(order), "claims": [
                           {"value": None if k == missing_index else facts[k][4], **refs[k]}
                           for k in order]})
    return bank, labels


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", type=int, default=780311)
    parser.add_argument("--labels", type=Path, required=True)
    args = parser.parse_args()
    bank, labels = generate(args.seed)
    args.labels.write_text(json.dumps(labels, ensure_ascii=False) + "\n", encoding="utf-8")
    sys.stdout.buffer.write((json.dumps(bank, ensure_ascii=False) + "\n").encode("utf-8"))


if __name__ == "__main__":
    main()
