from fastapi import APIRouter, Response

from hakuba_api.terrain.models import ElevationProfile
from hakuba_api.terrain.profile import all_profiles

router = APIRouter(prefix="/api")


@router.get(
    "/elevation-profiles", response_model=list[ElevationProfile], response_model_by_alias=True
)
def elevation_profiles(response: Response) -> list[ElevationProfile]:
    """Every resort's base-to-summit profile, so one answer also serves the app offline."""
    profiles = all_profiles()
    whole = all(p.shape == "terrain" for p in profiles)
    # the ground doesn't change; a straight stand-in is replaced soon after the tiles are back
    keep = 86_400 if whole else 60
    response.headers["Cache-Control"] = f"public, max-age=0, s-maxage={keep}"
    return profiles
