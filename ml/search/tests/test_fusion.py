from hakuba_search.embed import Hit
from hakuba_search.fusion import fuse, rrf


def test_rrf_lifts_an_item_both_rankings_agree_on() -> None:
    # "r" is 6th lexically but 1st by meaning, so it beats items only one ranking has
    lexical = ["a", "b", "c", "d", "e", "r"]
    assert rrf([lexical, ["r"]], k=10)[0] == "r"


def test_fuse_answers_without_lexical_only_above_the_answer_floor() -> None:
    assert fuse([], [Hit("x", 0.90)], k=60, floor=0.85, answer_floor=0.93) == []
    assert fuse([], [Hit("x", 0.94)], k=60, floor=0.85, answer_floor=0.93) == ["x"]


def test_fuse_ranks_with_the_lower_floor_when_lexical_found_something() -> None:
    assert fuse(["a"], [Hit("x", 0.90)], k=60, floor=0.85, answer_floor=0.93) == ["a", "x"]
    assert fuse(["a"], [Hit("x", 0.80)], k=60, floor=0.85, answer_floor=0.93) == ["a"]
