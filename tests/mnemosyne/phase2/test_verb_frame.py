from verb_frame import read_pair


def lines(*texts):
    return [{"text": text} for text in texts]


def test_directed_shared_object_and_distractors():
    q = "Who painted the Lilac bowl? What does the Lilac bowl hold?"
    r = read_pair(q, lines("Nora painted the Indigo bowl.", "The Lilac bowl holds sand.",
                           "Ada painted the Lilac bowl.", "The Indigo bowl holds salt."))
    assert [b["evidence"] for b in r["bindings"]] == [[2], [1]]
    assert r["countTrace"] == {"count": 2, "tokens": 0, "invalid": False}


def test_scoped_coordinated_question():
    q = "For the Lilac bowl, who painted it and what does it hold?"
    r = read_pair(q, lines("Ada painted the Lilac bowl.", "The Lilac bowl holds sand."))
    assert r["evidence"] == [0, 1]


def test_passive_source_and_question():
    r = read_pair("Who was the Lilac bowl painted by? What does the Lilac bowl hold?",
                  lines("The Lilac bowl was painted by Ada.", "The Lilac bowl holds sand."))
    assert [b["evidence"] for b in r["bindings"]] == [[0], [1]]


def test_time_and_place():
    r = read_pair("When did Ada paint the Lilac bowl? Where did Ada paint the Lilac bowl?",
                  lines("Ada painted the Lilac bowl in 2020.", "Ada painted the Lilac bowl in Rome."))
    assert [b["evidence"] for b in r["bindings"]] == [[0], [1]]


def test_conflicts_and_unsafe():
    q = "Who painted the Lilac bowl? What does the Lilac bowl hold?"
    for other in ("Nora painted the Lilac bowl.", "Ada did not paint the Lilac bowl.",
                  "Nora might paint the Lilac bowl."):
        r = read_pair(q, lines("Ada painted the Lilac bowl.", "The Lilac bowl holds sand.", other))
        assert r["answer"] is None


def test_direction_and_near_names():
    q = "Who painted the Lilac bowl? What does the Lilac bowl hold?"
    assert read_pair(q, lines("The Lilac bowl painted Ada.", "The Lilac bowl holds sand."))["answer"] is None
    assert read_pair(q, lines("Ada painted the Lilac plate.", "The Lilac bowl holds sand."))["answer"] is None

def test_passive_location_and_date():
    r = read_pair("Where was the Lilac bowl displayed? When was the Lilac bowl displayed?",
                  lines("The Lilac bowl was displayed in Rome.",
                        "The Lilac bowl was displayed in 2020."))
    assert [b["evidence"] for b in r["bindings"]] == [[0], [1]]


def test_irregular_verb_and_passive_source():
    r = read_pair("Who made the Lilac bowl? What does the Lilac bowl hold?",
                  lines("The Lilac bowl was made by Ada.", "The Lilac bowl holds sand."))
    assert r["evidence"] == [0, 1]


def test_object_with_location_does_not_duplicate_answer():
    r = read_pair("Who painted the Lilac bowl? What does the Lilac bowl hold?",
                  lines("Ada painted the Lilac bowl in Rome.", "The Lilac bowl holds sand in storage."))
    assert r["evidence"] == [0, 1]
