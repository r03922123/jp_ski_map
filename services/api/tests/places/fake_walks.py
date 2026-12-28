from hakuba_api.common import Coord, km
from hakuba_api.routing.models import MatrixCell, Mode


class Walks:
    """A routing engine where every walk is the straight line, unless `metres` says otherwise
    (None: no way there). `asked` counts the places of each call."""

    def __init__(self) -> None:
        self.metres: dict[str, int | None] = {}
        self.asked: list[int] = []
        self.error: Exception | None = None

    def matrix(
        self, mode: Mode, origin: Coord, targets: list[tuple[str, Coord]]
    ) -> list[MatrixCell]:
        assert mode == "walk"
        self.asked.append(len(targets))
        if self.error:
            raise self.error
        cells: list[MatrixCell] = []
        for place_id, coord in targets:
            metres = self.metres.get(place_id, round(km(origin, coord) * 1000))
            cells.append(MatrixCell(id=place_id, duration_s=metres, distance_m=metres))
        return cells
