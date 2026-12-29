from collections.abc import Iterator

import pytest
from hakuba_search import blindsets

from hakuba_mcp import server
from hakuba_mcp.errors import breaker

blindsets.protect()


@pytest.fixture(autouse=True)
def no_tracing_or_keys(monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    """A tracking URI or key exported in the shell must never make a test reach a real MLflow
    server or Claude."""
    monkeypatch.delenv("MLFLOW_TRACKING_URI", raising=False)
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)  # no test may spend on the real API
    monkeypatch.setattr(server, "RETRY_PAUSE_S", 0)
    breaker.reset()  # one per process: a test's failures must not reach the next
    yield
