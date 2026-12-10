import base64
import io

import httpx
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from PIL import Image

from hakuba_api.avatar.router import (
    AvatarGenerator,
    _generate_with_gemini,  # pyright: ignore[reportPrivateUsage]
    build_genai_client,
    get_avatar_generator,
    reset_avatar_rate_limits,
)
from hakuba_api.main import app


def _fake_generator(output: bytes) -> AvatarGenerator:
    def _gen(_img: bytes, _mime: str, _note: str = "") -> bytes:
        return output

    return _gen


def _png_bytes(
    width: int = 320, height: int = 240, color: tuple[int, int, int] = (20, 90, 180)
) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (width, height), color).save(buf, format="PNG")
    return buf.getvalue()


@pytest.fixture(autouse=True)
def _clean_avatar_limits() -> None:
    reset_avatar_rate_limits()


def test_post_avatar_returns_square_webp(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("AVATAR_ACCESS_CODE", raising=False)
    generated = _png_bytes(512, 384, (240, 120, 40))
    app.dependency_overrides[get_avatar_generator] = lambda: _fake_generator(generated)
    try:
        client = TestClient(app)
        resp = client.post(
            "/api/avatar",
            files={"photo": ("selfie.png", _png_bytes(400, 400), "image/png")},
        )
    finally:
        app.dependency_overrides.clear()

    assert resp.status_code == 200
    data_url = resp.json()["avatarDataUrl"]
    assert data_url.startswith("data:image/webp;base64,")
    raw = base64.b64decode(data_url.split(",", 1)[1])
    assert len(raw) <= 150 * 1024
    out = Image.open(io.BytesIO(raw))
    assert out.size == (256, 256)
    assert out.format == "WEBP"


def test_post_avatar_rejects_invalid_mime() -> None:
    app.dependency_overrides[get_avatar_generator] = lambda: _fake_generator(_png_bytes())
    try:
        client = TestClient(app)
        resp = client.post(
            "/api/avatar",
            files={"photo": ("notes.txt", b"hello", "text/plain")},
        )
    finally:
        app.dependency_overrides.clear()

    assert resp.status_code == 400


def test_post_avatar_rejects_oversized_body() -> None:
    client = TestClient(app)
    big = b"\x00" * (1024 * 1024 + 128)
    resp = client.post(
        "/api/avatar",
        files={"photo": ("big.png", big, "image/png")},
    )
    assert resp.status_code == 413


def test_post_avatar_returns_503_when_api_key_missing(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.delenv("GOOGLE_CLOUD_PROJECT", raising=False)
    monkeypatch.delenv("AVATAR_ACCESS_CODE", raising=False)
    client = TestClient(app)
    resp = client.post(
        "/api/avatar",
        files={"photo": ("selfie.png", _png_bytes(), "image/png")},
    )
    assert resp.status_code == 503


def test_post_avatar_enforces_optional_access_code(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AVATAR_ACCESS_CODE", "hakuba-secret")
    app.dependency_overrides[get_avatar_generator] = lambda: _fake_generator(_png_bytes())
    try:
        client = TestClient(app)
        denied = client.post(
            "/api/avatar",
            files={"photo": ("selfie.png", _png_bytes(), "image/png")},
        )
        assert denied.status_code == 401

        allowed = client.post(
            "/api/avatar",
            headers={"X-Avatar-Code": "hakuba-secret"},
            files={"photo": ("selfie.png", _png_bytes(), "image/png")},
        )
        assert allowed.status_code == 200
    finally:
        app.dependency_overrides.clear()


def test_post_avatar_rate_limits_per_ip(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("AVATAR_ACCESS_CODE", raising=False)
    monkeypatch.setenv("TRUSTED_PROXY_HOPS", "0")
    app.dependency_overrides[get_avatar_generator] = lambda: _fake_generator(_png_bytes())
    try:
        client = TestClient(app)
        for _ in range(3):
            ok = client.post(
                "/api/avatar",
                files={"photo": ("selfie.png", _png_bytes(), "image/png")},
            )
            assert ok.status_code == 200
        limited = client.post(
            "/api/avatar",
            files={"photo": ("selfie.png", _png_bytes(), "image/png")},
        )
        assert limited.status_code == 429
    finally:
        app.dependency_overrides.clear()


def test_post_avatar_strips_uniform_background_to_transparent(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.delenv("AVATAR_ACCESS_CODE", raising=False)
    # Green #00FF00 background with a centered orange character block
    sprite = Image.new("RGB", (128, 128), (0, 255, 0))
    for y in range(24, 104):
        for x in range(44, 84):
            sprite.putpixel((x, y), (240, 120, 40))
    buf = io.BytesIO()
    sprite.save(buf, format="PNG")

    app.dependency_overrides[get_avatar_generator] = lambda: _fake_generator(buf.getvalue())
    try:
        client = TestClient(app)
        resp = client.post(
            "/api/avatar",
            data={"note": "orange jacket"},
            files={"photo": ("selfie.png", _png_bytes(), "image/png")},
        )
    finally:
        app.dependency_overrides.clear()

    assert resp.status_code == 200
    raw = base64.b64decode(resp.json()["avatarDataUrl"].split(",", 1)[1])
    out = Image.open(io.BytesIO(raw)).convert("RGBA")
    assert out.size == (256, 256)
    # Corner pixel is transparent
    assert out.getpixel((0, 0))[3] == 0  # type: ignore[index]
    # Center character pixel is opaque
    assert out.getpixel((128, 128))[3] == 255  # type: ignore[index]


def test_post_avatar_has_a_cap_shared_by_every_client(monkeypatch: pytest.MonkeyPatch) -> None:
    # without TRUSTED_PROXY_HOPS there is no per-IP key, and rotating IPs beats a per-IP limit:
    # the shared cap still bounds paid image generations
    monkeypatch.delenv("AVATAR_ACCESS_CODE", raising=False)
    monkeypatch.delenv("TRUSTED_PROXY_HOPS", raising=False)
    monkeypatch.setattr("hakuba_api.avatar.router._AVATAR_GLOBAL_BURST", 2)
    reset_avatar_rate_limits()
    app.dependency_overrides[get_avatar_generator] = lambda: _fake_generator(_png_bytes())
    try:
        client = TestClient(app)
        codes = [
            client.post(
                "/api/avatar", files={"photo": ("selfie.png", _png_bytes(), "image/png")}
            ).status_code
            for _ in range(3)
        ]
        assert codes == [200, 200, 429]
    finally:
        app.dependency_overrides.clear()


def test_a_gemini_timeout_is_a_clean_502(monkeypatch: pytest.MonkeyPatch) -> None:
    # the SDK passes the HTTP library's timeout through unwrapped, which would be a bare 500
    class _Models:
        def generate_content(self, **_: object) -> object:
            raise httpx.ReadTimeout("slow")

    class _Client:
        models = _Models()

    monkeypatch.setattr("hakuba_api.avatar.router.build_genai_client", lambda **_: _Client())  # pyright: ignore[reportUnknownLambdaType, reportUnknownArgumentType]
    with pytest.raises(HTTPException) as err:
        _generate_with_gemini(_png_bytes(), "image/png")
    assert (err.value.status_code, err.value.detail) == (502, "avatar_generation_failed")


def test_build_genai_client_uses_wif_when_configured(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("GOOGLE_CLOUD_PROJECT", "proj-123")
    monkeypatch.setenv("GOOGLE_CLOUD_LOCATION", "us-central1")
    monkeypatch.setenv(
        "GOOGLE_CLOUD_WIF_AUDIENCE",
        "//iam.googleapis.com/projects/1/locations/global/workloadIdentityPools/vercel/providers/oidc",
    )
    monkeypatch.setenv("GOOGLE_CLOUD_WIF_SERVICE_ACCOUNT", "bot@proj-123.iam.gserviceaccount.com")

    captured: dict[str, object] = {}

    def fake_client(**kwargs: object) -> object:
        captured.update(kwargs)
        return object()

    monkeypatch.setattr("hakuba_api.avatar.router.genai.Client", fake_client)

    build_genai_client(oidc_token="eyJ.oidc.jwt")
    assert captured["vertexai"] is True
    assert captured["project"] == "proj-123"
    assert captured["location"] == "us-central1"
    assert getattr(captured["http_options"], "timeout", None) == 60_000  # ms
    creds = captured["credentials"]
    assert creds is not None


def test_build_genai_client_wif_requires_oidc_token(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("GOOGLE_CLOUD_PROJECT", "proj-123")
    monkeypatch.setenv(
        "GOOGLE_CLOUD_WIF_AUDIENCE",
        "//iam.googleapis.com/projects/1/locations/global/workloadIdentityPools/vercel/providers/oidc",
    )
    monkeypatch.delenv("VERCEL_OIDC_TOKEN", raising=False)

    with pytest.raises(HTTPException) as exc_info:
        build_genai_client(oidc_token=None)
    assert exc_info.value.status_code == 503
