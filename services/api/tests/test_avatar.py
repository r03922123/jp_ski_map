"""Old clients cannot initiate a paid image request."""

from fastapi.testclient import TestClient

from hakuba_api.main import app


def test_no_avatar_generator() -> None:
    client = TestClient(app)
    assert "/api/avatar" not in client.get("/openapi.json").json()["paths"]
    assert client.post("/api/avatar", content=b"unused").status_code == 404
    assert client.post("/api/avatar", content=b"A" * 65537).status_code == 413
