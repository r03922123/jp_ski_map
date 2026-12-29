"""Connecting to Open-Meteo sometimes hangs (SPEC-japan-resorts, "Interface")."""

import httpx
import pytest
import respx

from hakuba_api.common import UpstreamError
from hakuba_api.snow.openmeteo import OPEN_METEO_URL, TIMEOUT, fetch_hourly


@respx.mock
def test_a_connection_that_hangs_is_tried_once_more() -> None:
    asked = respx.get(OPEN_METEO_URL).mock(side_effect=httpx.ConnectTimeout("hangs"))
    with pytest.raises(UpstreamError):
        fetch_hourly([(36.7, 137.8, 800)])
    assert asked.call_count == 2
    assert TIMEOUT.connect == 3


@respx.mock
def test_a_slow_answer_is_not_asked_for_again() -> None:
    asked = respx.get(OPEN_METEO_URL).mock(side_effect=httpx.ReadTimeout("slow"))
    with pytest.raises(UpstreamError):
        fetch_hourly([(36.7, 137.8, 800)])
    assert asked.call_count == 1
