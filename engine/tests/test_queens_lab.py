from tools.queens_lab import SAMPLES, TRACES, collection


def test_playtest_is_replayable_unique_and_logic_only():
    boards, traces = collection()
    assert boards == SAMPLES.read_text()
    assert traces == TRACES.read_text()
