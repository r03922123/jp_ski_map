from collections.abc import Iterator

import pytest
from fake_walks import Walks

from hakuba_api.main import app
from hakuba_api.routing.router import get_valhalla


@pytest.fixture(autouse=True)
def walks() -> Iterator[Walks]:
    fake = Walks()
    app.dependency_overrides[get_valhalla] = lambda: fake
    yield fake
    app.dependency_overrides.pop(get_valhalla, None)
