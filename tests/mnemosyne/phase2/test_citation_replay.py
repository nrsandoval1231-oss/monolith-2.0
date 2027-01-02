import hashlib
import json
import pytest
from citation_replay import grouped_veto, recover


def test_recovery_refuses_different_attempt_or_text():
    case = dict(id="x", question="Who?", history=[
        dict(capturedAt="2026-01-01", turns=[dict(role="user", content="A. B.")])])
    lines = [dict(text=t, speaker="user", date="2026-01-01") for t in ("A.", "B.")]
    raw = json.dumps(dict(question="Who?", lines=lines), separators=(",", ":")).encode()
    digest = hashlib.sha256(raw).hexdigest()
    row = dict(id="x", finalInputHashes=[digest, digest])
    assert recover(case, row) == (lines, [(0, 0), (0, 0)])
    with pytest.raises(ValueError):
        recover(case, dict(row, finalInputHashes=[digest, "different"]))
    with pytest.raises(ValueError):
        recover(dict(case, question="When?"), row)


def test_context_requires_the_same_turn_and_session():
    question = "What does the pump cost?"
    claim = "The pump costs 90."
    lines = [dict(text=claim), dict(text="Another account lists 60.")]
    result = dict(answer=claim, evidence=[0])
    assert grouped_veto(question, lines, [(0, 0), (0, 0)], result)
    for other in [(0, 1), (1, 0)]:
        assert not grouped_veto(question, lines, [(0, 0), other], result)
    assert lines[0]["text"] == claim


def test_replay_rejects_tampered_output_and_quote(monkeypatch):
    import citation_replay as replay

    claim, q = "The lantern costs 90.", "What does the lantern cost?"
    case = dict(id="x", question=q, history=[dict(capturedAt="2026-01-01",
                turns=[dict(role="user", content=claim)])])
    payload = dict(question=q, lines=[dict(text=claim, speaker="user", date="2026-01-01")])

    def digest(value):
        return hashlib.sha256(json.dumps(value, separators=(",", ":")).encode()).hexdigest()

    row = dict(id="x", answer=claim, invalid=False, finalInputHashes=[digest(payload)],
               proposalHashes=[digest([payload, [1], claim, [0], False])],
               claimLinks=[dict(text=claim, passages=[1])], coveredRequired=dict(spans=[dict(quote=claim)]))
    monkeypatch.setattr(replay, "read_fallback", lambda *_: dict(answer=claim, evidence=[0],
                        bindings=[dict(text=claim, evidence=[0])]))
    assert replay.replay([case], [row], [row])["answered"] == 1
    for mutation in [dict(answer="Other."), dict(proposalHashes=["wrong"]),
                     dict(coveredRequired=dict(spans=[dict(quote="Other.")]))]:
        changed = dict(row, **mutation)
        with pytest.raises(ValueError):
            replay.replay([case], [changed], [changed])
