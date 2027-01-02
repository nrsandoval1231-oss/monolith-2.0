from scope_parser import parse_scopes


def test_shared_context_and_repeated_questions():
    assert parse_scopes("For the Orin facility, who ran it and how many tickets did it issue?") == [
        "who ran it", "how many tickets did it issue"]


def test_commands_and_nominal_attributes():
    assert parse_scopes("List the owner and describe the schedule.") == ["List the owner", "describe the schedule"]
    assert parse_scopes("What were the budget and the capacity of the site?") == [
        "What were the budget", "the capacity of the site"]
    assert parse_scopes("What was Orin's budget and capacity?") == ["What was Orin's budget", "capacity"]


def test_single_and_ambiguous_coordination():
    assert parse_scopes("") == []
    assert parse_scopes("Who managed research and development?") == ["Who managed research and development"]
    assert parse_scopes("Who ran the facility and managed the team?") == ["Who ran the facility and managed the team"]
    assert parse_scopes("When did the red and blue teams arrive?") == ["When did the red and blue teams arrive"]


def test_multiple_requests_and_semicolons():
    assert parse_scopes("Who led it; when did it open; where is it?") == [
        "Who led it", "when did it open", "where is it"]
