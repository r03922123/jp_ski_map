from __future__ import annotations

import base64
import hmac
import io
import os
import threading
from collections import deque
from collections.abc import Callable
from typing import Annotated, Any, cast

from fastapi import APIRouter, Depends, File, Form, Header, HTTPException, Request, UploadFile
from google import genai
from google.auth import identity_pool
from google.genai import errors as genai_errors
from google.genai import types
from PIL import Image, UnidentifiedImageError
from pydantic import BaseModel

from hakuba_api.common.ratelimit import TokenBucket, client_key

router = APIRouter(prefix="/api", tags=["avatar"])

ALLOWED_MIMES = frozenset({"image/jpeg", "image/png", "image/webp"})
AVATAR_MAX_UPLOAD_BYTES = 1024 * 1024  # 1 MB
AVATAR_SIZE = 256
MAX_OUTPUT_BYTES = 150 * 1024
MAX_STYLE_NOTE_CHARS = 120
DEFAULT_AVATAR_MODEL = "gemini-2.5-flash-image"

AVATAR_PROMPT = (
    "Turn the person in this photo into a cute full-body chibi isometric pixel-art character "
    "(2.5-head-tall proportions, standing upright in a 3/4 front-facing pose, preserving their "
    "face, hair, glasses, hat or beanie, and outfit, styled for a ski trip). "
    "Crisp pixel art sprite with clean dark outlines, centered with full head-to-toe body visible, "
    "on a completely flat, solid #00FF00 bright green background with no shadows, no floor, "
    "no text, and no watermarks."
)

# 3 scans per hour per client IP (when TRUSTED_PROXY_HOPS is configured)
_AVATAR_RATE_PER_S = 3.0 / 3600.0
_AVATAR_BURST = 3
_MAX_BUCKETS = 10_000
# one cap shared by every client, since rotating IPs beats the per-IP one: about 30 paid
# generations a day per instance. shortcut: per instance, in memory; a Vercel Firewall rule
# or a GCP quota is the hard cap if usage grows
_AVATAR_GLOBAL_PER_S = 30.0 / 86400.0
_AVATAR_GLOBAL_BURST = 10
GENAI_TIMEOUT_MS = 60_000  # the SDK default waits forever while the instance holds 2 GB
_buckets_lock = threading.Lock()
_buckets: dict[str, TokenBucket] = {}
_global_bucket = TokenBucket(_AVATAR_GLOBAL_PER_S, _AVATAR_GLOBAL_BURST)

AvatarGenerator = Callable[[bytes, str, str], bytes]


class AvatarResponse(BaseModel):
    avatarDataUrl: str


def reset_avatar_rate_limits() -> None:
    """Clear the avatar rate-limit buckets (used by tests)."""
    global _global_bucket
    with _buckets_lock:
        _buckets.clear()
        _global_bucket = TokenBucket(_AVATAR_GLOBAL_PER_S, _AVATAR_GLOBAL_BURST)


def _check_avatar_rate_limit(request: Request) -> None:
    raw_hops = os.environ.get("TRUSTED_PROXY_HOPS")
    trusted_hops = int(raw_hops) if raw_hops is not None and raw_hops.isdigit() else None
    key = client_key(
        request.headers.get("x-forwarded-for"),
        request.client.host if request.client else None,
        trusted_hops,
    )
    if key is not None:
        with _buckets_lock:
            if len(_buckets) >= _MAX_BUCKETS and key not in _buckets:
                _buckets.clear()
            bucket = _buckets.setdefault(key, TokenBucket(_AVATAR_RATE_PER_S, _AVATAR_BURST))
        if not bucket.take():
            raise HTTPException(status_code=429, detail="rate_limited")
    if not _global_bucket.take():
        raise HTTPException(status_code=429, detail="rate_limited")


_HTTP_OPTIONS = types.HttpOptions(timeout=GENAI_TIMEOUT_MS)


class _StaticTokenSupplier(identity_pool.SubjectTokenSupplier):
    """Supplies a Vercel OIDC JWT to Google Cloud STS for WIF exchange."""

    def __init__(self, token: str) -> None:
        self._token = token

    def get_subject_token(self, context: object, request: object) -> str:
        return self._token


def build_genai_client(oidc_token: str | None = None) -> genai.Client:
    project = os.environ.get("GOOGLE_CLOUD_PROJECT", "").strip()
    if project:
        location = os.environ.get("GOOGLE_CLOUD_LOCATION", "us-central1").strip() or "us-central1"
        wif_audience = os.environ.get("GOOGLE_CLOUD_WIF_AUDIENCE", "").strip()
        if wif_audience:
            token = (oidc_token or os.environ.get("VERCEL_OIDC_TOKEN", "")).strip()
            if not token:
                raise HTTPException(status_code=503, detail="avatar_unavailable")
            sa_email = os.environ.get("GOOGLE_CLOUD_WIF_SERVICE_ACCOUNT", "").strip()
            impersonation_url = (
                f"https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/{sa_email}:generateAccessToken"
                if sa_email
                else None
            )
            creds = identity_pool.Credentials(
                audience=wif_audience,
                subject_token_type="urn:ietf:params:oauth:token-type:jwt",
                subject_token_supplier=_StaticTokenSupplier(token),
                service_account_impersonation_url=impersonation_url,
            ).with_scopes(  # pyright: ignore[reportUnknownMemberType]
                ["https://www.googleapis.com/auth/cloud-platform"]
            )
            return genai.Client(
                vertexai=True,
                project=project,
                location=location,
                credentials=creds,
                http_options=_HTTP_OPTIONS,
            )
        return genai.Client(
            vertexai=True, project=project, location=location, http_options=_HTTP_OPTIONS
        )

    api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if api_key:
        return genai.Client(api_key=api_key, http_options=_HTTP_OPTIONS)

    raise HTTPException(status_code=503, detail="avatar_unavailable")


def _generate_with_gemini(
    image_bytes: bytes,
    mime_type: str,
    note: str = "",
    oidc_token: str | None = None,
) -> bytes:
    client = build_genai_client(oidc_token=oidc_token)
    model = (
        os.environ.get("HAKUBA_AVATAR_MODEL", DEFAULT_AVATAR_MODEL).strip() or DEFAULT_AVATAR_MODEL
    )
    prompt = AVATAR_PROMPT
    clean_note = note.strip()[:MAX_STYLE_NOTE_CHARS]
    if clean_note:
        prompt = f"{AVATAR_PROMPT} Extra character detail requested by user: {clean_note}."
    try:
        response = client.models.generate_content(
            model=model,
            contents=[
                types.Part.from_bytes(data=image_bytes, mime_type=mime_type),
                prompt,
            ],
        )
    except genai_errors.APIError as exc:
        if exc.code == 429:
            raise HTTPException(status_code=429, detail="rate_limited") from exc
        raise HTTPException(status_code=502, detail="avatar_generation_failed") from exc
    except Exception as exc:  # the SDK passes HTTP timeouts and network errors through unwrapped
        raise HTTPException(status_code=502, detail="avatar_generation_failed") from exc

    for part in response.parts or []:
        if part.inline_data is not None and part.inline_data.data:
            return bytes(part.inline_data.data)
    raise HTTPException(status_code=502, detail="avatar_generation_failed")


def get_avatar_generator(
    x_vercel_oidc_token: Annotated[str | None, Header()] = None,
) -> AvatarGenerator:
    def _run(image_bytes: bytes, mime_type: str, note: str = "") -> bytes:
        return _generate_with_gemini(
            image_bytes,
            mime_type,
            note,
            oidc_token=x_vercel_oidc_token,
        )

    return _run


def _strip_corner_background(rgba: Image.Image) -> Image.Image:
    """Flood-fill from the image edges to make a uniform background transparent."""
    w, h = rgba.size
    if w < 2 or h < 2:
        return rgba
    px = cast(Any, rgba.load())
    if px is None:
        return rgba

    corners = [(0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1)]
    samples: list[tuple[int, int, int]] = []
    for x, y in corners:
        pixel = cast(tuple[int, int, int, int], px[x, y])
        samples.append((pixel[0], pixel[1], pixel[2]))
    bg_r = sum(c[0] for c in samples) // 4
    bg_g = sum(c[1] for c in samples) // 4
    bg_b = sum(c[2] for c in samples) // 4

    # Only strip if corners look reasonably uniform (avoid eating real scenes in tests/edge cases)
    if any(abs(c[0] - bg_r) + abs(c[1] - bg_g) + abs(c[2] - bg_b) > 60 for c in samples):
        return rgba

    tol_sq = 55 * 55
    visited = bytearray(w * h)
    q: deque[tuple[int, int]] = deque()
    for cx, cy in corners:
        visited[cy * w + cx] = 1
        q.append((cx, cy))

    while q:
        x, y = q.popleft()
        r, g, b, _ = cast(tuple[int, int, int, int], px[x, y])
        dist_sq = (r - bg_r) ** 2 + (g - bg_g) ** 2 + (b - bg_b) ** 2
        if dist_sq > tol_sq:
            continue
        px[x, y] = (r, g, b, 0)
        for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
            if 0 <= nx < w and 0 <= ny < h:
                idx = ny * w + nx
                if not visited[idx]:
                    visited[idx] = 1
                    q.append((nx, ny))

    bbox = rgba.getbbox()
    if bbox:
        rgba = rgba.crop(bbox)
    return rgba


def _to_square_webp(raw_bytes: bytes) -> str:
    try:
        img = Image.open(io.BytesIO(raw_bytes))
    except UnidentifiedImageError as exc:
        raise HTTPException(status_code=502, detail="invalid_generated_image") from exc

    rgba = _strip_corner_background(img.convert("RGBA"))
    scale = min((AVATAR_SIZE - 8) / max(1, rgba.width), (AVATAR_SIZE - 8) / max(1, rgba.height))
    new_w = max(1, round(rgba.width * scale))
    new_h = max(1, round(rgba.height * scale))
    resized = rgba.resize(  # pyright: ignore[reportUnknownMemberType]
        (new_w, new_h), Image.Resampling.LANCZOS
    )
    canvas = Image.new("RGBA", (AVATAR_SIZE, AVATAR_SIZE), (0, 0, 0, 0))
    canvas.paste(resized, ((AVATAR_SIZE - new_w) // 2, AVATAR_SIZE - new_h - 4), resized)

    for quality in (85, 70, 55):
        buf = io.BytesIO()
        canvas.save(buf, format="WEBP", quality=quality)
        data = buf.getvalue()
        if len(data) <= MAX_OUTPUT_BYTES:
            return f"data:image/webp;base64,{base64.b64encode(data).decode('ascii')}"

    raise HTTPException(status_code=502, detail="generated_image_too_large")


@router.post("/avatar", response_model=AvatarResponse)
def create_avatar(  # sync: the blocking Gemini call runs in the thread pool, not the event loop
    request: Request,
    photo: Annotated[UploadFile, File(...)],
    generator: Annotated[AvatarGenerator, Depends(get_avatar_generator)],
    note: Annotated[str, Form()] = "",
    x_avatar_code: Annotated[str | None, Header()] = None,
) -> AvatarResponse:
    expected_code = os.environ.get("AVATAR_ACCESS_CODE", "").strip()
    if expected_code and not hmac.compare_digest(x_avatar_code or "", expected_code):
        raise HTTPException(status_code=401, detail="invalid_access_code")

    mime_type = (photo.content_type or "").split(";", 1)[0].strip().lower()
    if mime_type not in ALLOWED_MIMES:
        raise HTTPException(status_code=400, detail="unsupported_image_type")

    raw_upload = photo.file.read(AVATAR_MAX_UPLOAD_BYTES + 1)
    if not raw_upload:
        raise HTTPException(status_code=400, detail="empty_upload")
    if len(raw_upload) > AVATAR_MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="upload_too_large")

    _check_avatar_rate_limit(request)
    generated = generator(raw_upload, mime_type, note)
    return AvatarResponse(avatarDataUrl=_to_square_webp(generated))
