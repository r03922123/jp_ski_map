import pytest
import trials


def test_pass_hat_k_needs_every_trial_to_pass() -> None:
    # tau-bench's unbiased pass^k: C(c, k) / C(n, k)
    assert trials.pass_hat_k(3, 3, 3) == 1.0
    assert trials.pass_hat_k(2, 3, 3) == 0.0
    assert trials.pass_hat_k(2, 3, 2) == pytest.approx(1 / 3)
    assert trials.pass_hat_k(3, 3, 1) == 1.0


def test_pass_at_k_needs_one_trial_to_pass() -> None:
    # Codex's unbiased pass@k: 1 - C(n - c, k) / C(n, k)
    assert trials.pass_at_k(1, 3, 3) == 1.0
    assert trials.pass_at_k(0, 3, 3) == 0.0
    assert trials.pass_at_k(1, 3, 1) == pytest.approx(1 / 3)


def test_summary_counts_flaky_questions_and_single_runs() -> None:
    # 4 questions x 3 trials: always, never, 2 of 3, 1 of 3
    grid = [[True, True, True], [False, False, False], [True, False, True], [False, True, False]]
    s = trials.summary(grid)
    assert s.n_questions == 4 and s.k == 3
    assert s.pass_at_1 == pytest.approx(6 / 12)
    assert s.pass_hat_k == pytest.approx(1 / 4)
    assert s.pass_at_k == pytest.approx(3 / 4)
    assert s.flaky == 2
    assert s.single_runs == [pytest.approx(2 / 4), pytest.approx(2 / 4), pytest.approx(2 / 4)]
    # SE over questions: the per-question means are 1, 0, 2/3, 1/3
    assert s.pass_at_1_se == pytest.approx(0.2152, abs=1e-4)


def test_questions_missing_from_a_run_are_reported_not_hidden() -> None:
    questions = [{"id": "a"}, {"id": "b"}, {"id": "c"}]
    runs = [{"a": 1, "b": 1}, {"a": 1, "c": 1}]
    kept, dropped = trials.split_by_coverage(questions, runs)
    assert [q["id"] for q in kept] == ["a"]
    assert dropped == ["b", "c"]
