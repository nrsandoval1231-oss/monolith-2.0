def test_switch_dispatch(monkeypatch):
    import reader
    import switch_reader
    import switch_control

    monkeypatch.setattr(switch_control, "read_control", lambda q, lines: {"answer": "control"})
    monkeypatch.setattr(switch_reader, "read_switch", lambda q, lines, verify: {"answer": str(verify)})
    for mode, expected in [("swcontrol", "control"), ("swroute", "False"), ("swverify", "True")]:
        assert reader.run(mode, "?", [])["answer"] == expected
