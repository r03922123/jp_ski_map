import numpy as np

from hakuba_search.export_vectors import to_int8


def test_int8_rows_keep_their_direction() -> None:
    m = np.random.default_rng(0).normal(size=(20, 1024))
    q = to_int8(m).astype(float)
    cos = (m * q).sum(1) / (np.linalg.norm(m, axis=1) * np.linalg.norm(q, axis=1))
    assert cos.min() > 0.999
