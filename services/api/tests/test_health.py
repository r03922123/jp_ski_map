from fastapi.testclient import TestClient

from hakuba_api.main import app

client = TestClient(app)


def test_health_says_which_build_and_which_data_answer() -> None:
    response = client.get("/api/health")

    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"  # two reads must be two answers
    assert response.json() == {
        "status": "ok",
        "buildId": "dev",
        "contractVersion": 3,
        "snapshotVersion": None,
        "sources": [
            {"source": s, "latestAsOf": None, "partitionVersion": None, "frozen": None}
            for s in ("hakubavalley", "weathernews", "surfsnow")
        ],
    }


def test_openapi_schema_is_served() -> None:
    response = client.get("/openapi.json")

    assert response.status_code == 200
    assert response.json()["info"]["title"] == "Hakuba Ski Map API"
