"""/v1/rudy mount in create_app: off by default, scoped guard when on, no regressions to /health or the webhook."""

from __future__ import annotations

from unittest.mock import MagicMock

import pytest

pytest.importorskip("fastapi", reason="openjarvis[server] not installed")

from starlette.testclient import TestClient  # noqa: E402

from openjarvis.core.config import JarvisConfig, load_config  # noqa: E402
from openjarvis.rudy import router as rudy_router  # noqa: E402
from openjarvis.server.app import create_app  # noqa: E402

DESKTOP = {"Origin": "http://tauri.localhost"}


def _app(enabled: bool, monkeypatch, tmp_path, **kw):
    monkeypatch.setenv("RUDY_HOME", str(tmp_path))
    monkeypatch.setenv("RUDY_AUTO_APPROVE", "0")
    cfg = JarvisConfig()
    cfg.rudy.enabled = enabled
    engine = MagicMock()
    engine.engine_id = "mock"
    engine.list_models.return_value = ["m"]
    return create_app(engine, "m", config=cfg, **kw)


def _client(app):
    return TestClient(app, base_url="http://127.0.0.1:8000")


def test_flag_defaults_off():
    assert JarvisConfig().rudy.enabled is False


def test_toml_section_enables_flag(tmp_path):
    p = tmp_path / "config.toml"
    p.write_text("[rudy]\nenabled = true\n", encoding="utf-8")
    assert load_config(p).rudy.enabled is True


def test_off_means_no_rudy_routes(monkeypatch, tmp_path):
    c = _client(_app(False, monkeypatch, tmp_path))
    assert c.get("/v1/rudy/missions").status_code == 404
    assert c.get("/v1/rudy/command/operator-token", headers=DESKTOP).status_code == 404
    assert not [r for r in c.app.routes if getattr(r, "path", "").startswith("/v1/rudy")]


def test_off_leaves_health_and_notify_untouched(monkeypatch, tmp_path):
    c = _client(_app(False, monkeypatch, tmp_path))
    assert c.get("/health").status_code == 200
    # notify stays localhost-only: a non-loopback client is still refused
    other = TestClient(c.app, client=("203.0.113.9", 5000))
    assert other.post("/v1/notify/owner", json={"text": "x"}).status_code in (403, 503)


def test_on_serves_reads_and_keeps_health(monkeypatch, tmp_path):
    with _client(_app(True, monkeypatch, tmp_path)) as c:
        assert c.get("/v1/rudy/missions").status_code == 200
        assert c.get("/health").status_code == 200


def test_on_rejects_foreign_host_origin_and_missing_token(monkeypatch, tmp_path):
    with _client(_app(True, monkeypatch, tmp_path)) as c:
        assert c.get("/v1/rudy/missions", headers={"Host": "evil.test"}).status_code == 403
        assert c.get("/v1/rudy/intelligence", headers={"Origin": "https://evil.test"}).status_code == 403
        assert c.post("/v1/rudy/stop", json={"on": False}).status_code == 403
        bad = {"Origin": "https://evil.test", "X-RUDY-Token": rudy_router.TOKEN}
        assert c.post("/v1/rudy/stop", json={"on": False}, headers=bad).status_code == 403
        ok = c.post("/v1/rudy/stop", json={"on": False}, headers={"X-RUDY-Token": rudy_router.TOKEN})
        assert ok.status_code == 200
        assert c.get("/v1/rudy/command/operator-token").status_code == 403
        tok = c.get("/v1/rudy/command/operator-token", headers=DESKTOP)
        assert tok.json()["token"] == rudy_router.TOKEN


def test_on_does_not_widen_jarvis_cors(monkeypatch, tmp_path):
    with _client(_app(True, monkeypatch, tmp_path)) as c:
        r = c.get("/v1/rudy/missions", headers={"Origin": "https://evil.test"})
        assert "access-control-allow-origin" not in r.headers


def test_on_respects_jarvis_api_key(monkeypatch, tmp_path):
    with _client(_app(True, monkeypatch, tmp_path, api_key="secret")) as c:
        assert c.get("/v1/rudy/missions").status_code == 401
        assert c.get("/v1/rudy/missions", headers={"Authorization": "Bearer secret"}).status_code == 200


def test_on_registers_startup_background_and_logs_no_mount_error(monkeypatch, tmp_path, caplog):
    from openjarvis.rudy import router as rudy_router

    started = []
    monkeypatch.setattr(rudy_router, "ensure_background", lambda: started.append(1))
    monkeypatch.setenv("RUDY_JARVIS_BACKGROUND", "1")
    with caplog.at_level("WARNING"):
        with _client(_app(True, monkeypatch, tmp_path)) as c:
            assert c.get("/v1/rudy/missions").status_code == 200
    assert started == [1]
    assert "not mounted" not in caplog.text


def test_on_leaves_background_to_standalone_by_default(monkeypatch, tmp_path):
    from openjarvis.rudy import router as rudy_router

    started = []
    monkeypatch.setattr(rudy_router, "ensure_background", lambda: started.append(1))
    monkeypatch.delenv("RUDY_JARVIS_BACKGROUND", raising=False)
    with _client(_app(True, monkeypatch, tmp_path)) as c:
        assert c.get("/v1/rudy/missions").status_code == 200
    assert started == []
