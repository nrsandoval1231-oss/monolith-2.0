"""Exposed diagnostic contrasts for qualification, dates and scope."""


def cases():
    rows = []
    question = "Who hired Birch in 2021?"
    fact = "Cedar hired Birch in 2021."

    def add(name, texts, valid, q=question):
        lines = [{"text": text, "speaker": "Recorder", "date": "2025-01-15"} for text in texts]
        rows.append(dict(name=name, lines=lines, question=q, valid=valid, expected=[0] if valid else []))

    add("direct", [fact], True)
    add("scope", [fact], False, "Please give a straightforward answer using only events before 2020. " + question)
    add("affirmed", ["Mira confirmed that " + fact], True)
    add("nobody", ["Nobody confirmed that " + fact], False)
    add("account_valid", [fact, "That account was verified."], True)
    add("account_retracted", [fact, "That account was retracted."], False)
    add("claim_confirmed", [fact, "The hiring claim was confirmed."], True)
    add("claim_denied", [fact, "The hiring claim was denied."], False)
    add("unrelated", [fact, "The meeting was cancelled."], True)
    add("related", [fact, "That statement was retracted."], False)
    add("different_year", [fact, "Cedar did not hire Birch in 2020."], True)
    add("same_year", [fact, "Cedar did not hire Birch in 2021."], False)
    day = "Who hired Birch on 2021-05-13?"
    dated = "Cedar hired Birch on 2021-05-13."
    add("year_outside", [dated, "Cedar did not hire Birch in 2020."], True, day)
    add("year_contains", [dated, "Cedar did not hire Birch in 2021."], False, day)
    add("other_actor", [fact, "The report about Maple was withdrawn."], True)
    add("later_denial", [fact, "The ledger is blue.", "The Birch hiring claim was withdrawn."], False)
    return rows
