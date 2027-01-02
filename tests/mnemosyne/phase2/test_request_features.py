import pytest

from request_features import predict_pair


@pytest.mark.parametrize("question", [
    "Who painted the shed and who polished the bench?",
    "When did the kiln arrive? Where was it stored?",
    "What are the cost and duration of the repair?",
    "What is the estimated price and the delivery date for the cabinet?",
    "Regarding the exhibit, what is the size and weight of the frame?",
    "When and where was the ceremony held?",
])
def test_parallel_requests(question):
    assert predict_pair(question)


@pytest.mark.parametrize("question", [
    "What did Alice and Bob build?",
    "Who met with Mira and Nora?",
    "What is the difference between cost and price?",
    "Who founded Research and Development?",
    "What is the history of Smith and Jones?",
    "What is the agreement between the city and the county?",
    "What is the name of Alice and Bob's company?",
    "What did the cost and duration report describe?",
    "Who painted the shed and where did they put it?",
    "What is the name and name of the file?",
    "What happened?",
])
def test_single_or_dependent(question):
    assert not predict_pair(question)

@pytest.mark.parametrize("question", [
    "What are the costs and deadlines?",
    "Tell me the cost and duration of the repair.",
    "Provide the launch date and venue for the exhibition.",
])
def test_nominal_parallelism(question):
    assert predict_pair(question)


@pytest.mark.parametrize("question", [
    "Tell me the difference between cost and price.",
    "What is the name of the company and its founders?",
    "What did the budget and schedule team decide?",
    "Who is Alice and Bob's supervisor?",
])
def test_nominal_nonparallelism(question):
    assert not predict_pair(question)
