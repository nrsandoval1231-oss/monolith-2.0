import pytest

from event_scope import conflict


@pytest.mark.parametrize(("question", "claim"), [
    ("In 2018, who won the Meridian Prize?", "In 2019, Ada won the Meridian Prize."),
    ("Who won the 2018 Meridian Prize?", "Ada won the 2019 Meridian Prize."),
    ("Who won the 2018 edition of the Harbor Cup?", "Ada won the 2019 edition of the Harbor Cup."),
    ("Who won the Harbor Cup in 2018?", "The Harbor Cup was won by Ada in 2019."),
    ("Who won the Harbor Cup in 2018?", "The Harbor Cup was held in 2019."),
    ("Who won the Harbor Cup edition for 2018?", "The Harbor Cup edition for 2019 was won by Ada."),
])
def test_explicit_mismatch(question, claim):
    assert conflict(question, claim)


@pytest.mark.parametrize(("question", "claim"), [
    ("Who won the 2018 Meridian Prize?", "Ada won the 2018 Meridian Prize."),
    ("Who won the 2018 Meridian Prize?", "Ada published a report on the Meridian Prize in 2019."),
    ("Who won the 2018 Meridian Prize?", "The Meridian Prize ceremony was recorded in 2019."),
    ("Who won the 2018 Meridian Prize?", "Ada won the Meridian Prize, published in 2019."),
    ('Who won the 2018 Meridian Prize?', 'Ada won the Meridian Prize for "The 2019 Garden".'),
    ("Who won the 2018 Meridian Prize?", "Ada won the Meridian Prize with 2019 votes."),
    ("Who won the 2018 Meridian Prize?", "Ada won the 2019 River Race."),
    ("Who won the Meridian Prize?", "Ada won the 2019 Meridian Prize."),
    ("Who won the 2018 Meridian Prize?", "Ada won the 2019 or 2020 Meridian Prize."),
])
def test_no_clear_conflict(question, claim):
    assert not conflict(question, claim)

def test_distinct_named_events_are_not_conflicts():
    assert not conflict("Who won the 2018 Meridian Prize?",
                        "Ada won the 2019 River Prize.")


def test_generic_event_can_conflict():
    assert conflict("Who won the election in 2018?", "The election was held in 2019.")
