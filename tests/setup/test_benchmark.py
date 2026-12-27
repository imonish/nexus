"""scripts/evaluate/benchmark.py: the sums and the words, without any model."""

import pytest

from scripts.evaluate.benchmark import Report, Step, verdict


def report(**times: list[float]) -> Report:
    steps = [Step(name=name, times=seconds) for name, seconds in times.items()]
    return Report(computer="test", memory_gb=16, graphics="none", cores=4, steps=steps)


def test_a_spoken_question_is_hear_think_and_speak() -> None:
    found = report(hear=[2.0], think=[1.0, 9.0, 2.0], speak=[0.5], photo=[60.0])
    assert found.spoken_question == pytest.approx(4.5)  # the middle of the thinking times


def test_without_all_three_steps_there_is_no_sum() -> None:
    assert report(hear=[2.0], speak=[0.5]).spoken_question is None
    assert verdict(None) == "not measured"


@pytest.mark.parametrize(("seconds", "word"), [(2.5, "good"), (9.8, "usable"), (30, "slow")])
def test_verdict(seconds: float, word: str) -> None:
    assert verdict(seconds).startswith(word)
