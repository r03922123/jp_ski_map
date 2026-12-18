"""Lines at a stop and stops on a line, checked against the official map (2026-12-18)."""

from fastapi.testclient import TestClient

from hakuba_api.main import app

client = TestClient(app)
JAN_12_8AM = "2027-01-12T08:00:00+09:00"


def test_hotel_hakuba_lists_the_lines_you_can_board_there_first() -> None:
    res = client.get("/api/bus/stops/stop-hotel-hakuba/lines", params={"at": JAN_12_8AM})
    assert res.status_code == 200
    lines = res.json()["lines"]
    boardable = [(x["routeId"], x["nextTimes"]) for x in lines if x["rule"] != "alight_only"]
    # the official map's bus guide: E2 08:14 and E3 08:18 to Iwatake, R2 to Kashimayari
    assert boardable[:3] == [
        ("r2", ["08:05", "09:55"]),
        ("e2", ["08:14", "09:14", "10:14"]),
        ("e3", ["08:18", "09:18", "10:18"]),
    ]
    e2 = next(x for x in lines if x["routeId"] == "e2" and x["rule"] == "board_only")
    assert e2["freeWithPass"] is True
    assert e2["serviceFrom"] <= "2027-01-12" <= e2["serviceTo"]
    # drop-off-only stops come after every line you can board
    rules = [x["rule"] == "alight_only" for x in lines]
    assert rules == sorted(rules)


def test_a_line_lists_its_stops_in_order_with_first_and_last_times() -> None:
    res = client.get("/api/bus/lines/E2", params={"at": JAN_12_8AM})
    assert res.status_code == 200
    body = res.json()
    outward = next(d for d in body["directions"] if d["id"] == "outward")
    hotel = next(s for s in outward["stops"] if s["stopId"] == "stop-hotel-hakuba")
    assert (hotel["first"], hotel["rule"]) == ("08:14", "board_only")
    assert outward["stops"][-1]["stopId"] == "stop-iwatake"


def test_unknown_stops_and_lines_are_404() -> None:
    assert client.get("/api/bus/stops/stop-nowhere/lines").status_code == 404
    assert client.get("/api/bus/lines/zz9", params={"at": JAN_12_8AM}).status_code == 404
