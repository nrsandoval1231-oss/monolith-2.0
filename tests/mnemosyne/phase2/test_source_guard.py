from verb_reader import read_fallback
from source_guard import conflicts

Q = "Who painted the Lilac bowl? Where is the Lilac bowl stored?"


def row(text, turn=4, date="2026-12-12", speaker="user"):
    return dict(text=text, turn=turn, date=date, speaker=speaker)


def proposal(lines):
    return read_fallback("verblex", Q, lines)


def check(lines):
    result = proposal(lines)
    assert result["answer"]
    return conflicts(Q, lines, result)


def test_competing_attributions_and_alternatives():
    for report in ("mentions Bea", "names Bea", "refers to Bea", "lists Bea",
                   "indicates Bea", "marks Bea", "says Bea instead"):
        assert check([row("Ada painted the Lilac bowl."),
                      row("The register " + report + "."),
                      row("The Lilac bowl is stored in Rome.", turn=5)])
    assert check([row("Ada painted the Lilac bowl. The name is either Ada or Bea."),
                  row("The Lilac bowl is stored in Rome.", turn=5)])


def test_corroboration_and_unrelated_subjects():
    for report in ("The register names Ada.", "The register lists Ada.",
                   "The Violet bowl is stored in Paris.", "The register lists Rome."):
        assert not check([row("Ada painted the Lilac bowl."),
                          row(report, turn=5),
                          row("The Lilac bowl is stored in Rome.", turn=6)])
    assert not check([row("Ada painted the Lilac bowl."),
                      row("The register names Ada."),
                      row("The Lilac bowl is stored in Rome.", turn=5)])


def test_turn_date_speaker_and_contiguity_are_required():
    for continuation in (row("The register names Bea.", turn=5),
                         row("The register names Bea.", date="2026-12-13"),
                         row("The register names Bea.", speaker="assistant"),
                         row("The register names Bea.", turn=True),
                         {"text": "The register names Bea."}):
        assert not check([row("Ada painted the Lilac bowl."), continuation,
                          row("The Lilac bowl is stored in Rome.", turn=6)])
    assert not check([row("Ada painted the Lilac bowl."),
                      row("Unrelated.", turn=5), row("The register names Bea."),
                      row("The Lilac bowl is stored in Rome.", turn=6)])


def test_abstentions_are_not_conflicts():
    assert not conflicts(Q, [], {"answer": None})

def test_named_unrelated_source_and_equal_value():
    for sentence in ("The Violet register names Bea.", "The register names Ada instead."):
        assert not check([row("Ada painted the Lilac bowl."), row(sentence),
                          row("The Lilac bowl is stored in Rome.", turn=5)])


def test_direct_competing_assertion_in_continuation():
    initial = [row("Ada painted the Lilac bowl."),
               row("The Lilac bowl is stored in Rome.", turn=5)]
    result = proposal(initial)
    assert conflicts(Q, [initial[0], row("Bea painted the Lilac bowl."), initial[1]], result | {
        "bindings": [result["bindings"][0], dict(result["bindings"][1], evidence=[2])]
    })
