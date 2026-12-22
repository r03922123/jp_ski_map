from typing import Literal

from hakuba_api.common.models import ApiModel


class ProfilePoint(ApiModel):
    distance_m: int  # over the ground from the base, not along the slope
    elevation_m: int


class ProfileLift(ApiModel):
    id: str  # its feature in /api/ski-lines
    name: str | None
    lift_type: str
    base_elevation_m: int
    top_elevation_m: int


class ElevationProfile(ApiModel):
    """A resort's side view: the ground under a straight line from its base to the top of its
    highest ski lift. Not a run: nobody skis this line."""

    resort_id: str
    points: list[ProfilePoint]  # base first; two of them when `shape` is "straight"
    shape: Literal["terrain", "straight"]  # "straight": the terrain tiles couldn't be read
    source: str
    # the ground beside the line, further away each time, at the same distances: what stands
    # behind the slope in a drawing. Empty when the shape is "straight"
    ridges: list[list[int]] = []
    lifts: list[ProfileLift]  # tallest climb first
