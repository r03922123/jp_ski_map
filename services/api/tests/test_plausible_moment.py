import time
from datetime import datetime

import pytest
from pydantic import TypeAdapter

from hakuba_api.common import JST, PlausibleDateTime

EIGHT = datetime(2027, 1, 15, 8, 0, tzinfo=JST)


@pytest.fixture(params=["UTC", "America/New_York", "Asia/Tokyo"])
def server_zone(request: pytest.FixtureRequest, monkeypatch: pytest.MonkeyPatch):
    with monkeypatch.context() as m:
        m.setenv("TZ", request.param)
        time.tzset()
        yield
    time.tzset()


@pytest.mark.usefixtures("server_zone")
@pytest.mark.parametrize(
    "at", ["2027-01-15T08:00", "2027-01-15T08:00:00+09:00", "2027-01-14T23:00:00Z"]
)
def test_eight_in_hakuba_is_eight_whatever_the_servers_own_zone(at: str) -> None:
    """Vercel runs in UTC, where 08:00 without a zone used to be answered as 17:00."""
    got = TypeAdapter[datetime](PlausibleDateTime).validate_python(at)
    assert got.astimezone(JST).isoformat() == EIGHT.isoformat()
