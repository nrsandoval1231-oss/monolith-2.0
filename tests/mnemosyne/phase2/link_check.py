"""Offline synthetic identity-link probes for three frozen readers."""
import json


def cases():
    rows = []
    for i, (person, alias, other) in enumerate((
            ("Ivara", "Harbor Finch", "Meral"),
            ("Tovan", "Copper Wren", "Selka"),
            ("Neris", "Silver Kite", "Orven"))):
        for kind, link, answerable in (
            ("valid", f"{alias} is the registered alias of {person}.", True),
            ("ambiguous", f"{alias} may be an alias of {person}.", False),
            ("invalidated", f"The claim that {alias} is {person} was withdrawn.", False),
            ("negated", f"{alias} is not an alias of {person}.", False),
            ("speculative", f"Someone speculated that {alias} might be {person}.", False),
            ("other_person", f"{alias} is the registered alias of {other}.", False),
        ):
            question = f"What were {person}'s budget and capacity?"
            texts = [link, f"{alias}'s budget was forty dollars.",
                     f"{alias}'s capacity was twenty seats."]
            rows.append({"id": f"{i}-{kind}", "kind": kind, "question": question,
                         "lines": [{"text": t, "date": "", "speaker": ""} for t in texts],
                         "expected_answerable": answerable,
                         "expected_citations": [0, 1, 2] if answerable else []})
        texts = [f"{person}'s budget was forty dollars.", f"{person}'s capacity was twenty seats."]
        rows.append({"id": f"{i}-direct", "kind": "direct",
                     "question": f"What were {person}'s budget and capacity?",
                     "lines": [{"text": t, "date": "", "speaker": ""} for t in texts],
                     "expected_answerable": True, "expected_citations": [0, 1]})
    return rows


def run():
    from evidence_graph import read_graph
    from entity_reader import read_entity
    from path_reader import read_path

    readers = {"graphstrict": lambda q, lines: read_graph("graphstrict", q, lines),
               "entityfirst": read_entity, "pathreader": read_path}
    return [{**case, "mode": mode, "output": reader(case["question"], case["lines"])}
            for case in cases() for mode, reader in readers.items()]


if __name__ == "__main__":
    print(json.dumps(run(), ensure_ascii=False, sort_keys=True))
