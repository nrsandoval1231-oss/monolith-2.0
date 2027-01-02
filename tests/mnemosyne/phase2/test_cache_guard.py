from cache_guard import permit


def source(*texts):
    return [{"text": text, "date": "", "speaker": ""} for text in texts]


def test_single_and_secondary_disagreement():
    assert permit("Who painted the shed?", source("Mira painted the shed."),
                  ["Mira painted the shed."], ["Nora painted the shed."])


def test_dual_and_missing():
    q = "Who painted the shed and who polished the bench?"
    lines = source("Mira painted the shed.", "Nora polished the bench.")
    assert permit(q, lines, ["Mira painted the shed.", "Nora polished the bench."],
                  ["Mira painted the shed."])
    assert not permit(q, lines, ["Mira painted the shed."], ["Mira painted the shed."])


def test_duplicate_and_contradiction():
    q = "Who painted the shed and who polished the bench?"
    lines = source("Mira painted the shed.", "Mira did not paint the shed.")
    assert not permit("Who painted the shed?", lines, ["Mira painted the shed."],
                      ["Mira painted the shed."])
    assert not permit(q, lines[:1], ["Mira painted the shed.", "Mira painted the shed."],
                      ["Mira painted the shed."])


def test_unrelated_denial_and_invalid():
    lines = source("Mira painted the shed.", "Nora did not paint the shed.")
    assert permit("Who painted the shed?", lines, ["Mira painted the shed."],
                  ["Mira painted the shed."])
    assert not permit("Who painted the shed?", lines, ["Mira painted the shed."], None)
    assert not permit("Who painted the shed?", lines, ["Nora painted the shed."],
                      ["Nora painted the shed."])


def test_negated_fragment_and_wrong_second():
    assert not permit("Who painted the shed?", source("Mira never painted the shed."),
                      ["Mira"], ["Mira"])
    lines = source("Mira painted the shed.", "Nora painted the fence.")
    assert not permit("Who painted the shed and who polished the bench?", lines,
                      ["Mira painted the shed.", "Nora painted the fence."],
                      ["Mira painted the shed."])
