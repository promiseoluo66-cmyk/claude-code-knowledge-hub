import pytest

from src.brain import Settings, build_client


def test_settings_use_safe_default_base_url(monkeypatch):
    monkeypatch.delenv("GONKA_API_KEY", raising=False)
    monkeypatch.delenv("GONKA_MODEL", raising=False)
    monkeypatch.delenv("GONKA_BASE_URL", raising=False)

    settings = Settings.from_env()

    assert settings.api_key == ""
    assert settings.base_url == "https://api.gonkarouter.io/v1"
    assert settings.model == ""


def test_settings_read_environment(monkeypatch):
    monkeypatch.setenv("GONKA_API_KEY", "test-only-key")
    monkeypatch.setenv("GONKA_BASE_URL", "https://router.example/v1/")
    monkeypatch.setenv("GONKA_MODEL", "deepseek-test")

    settings = Settings.from_env()

    assert settings.api_key == "test-only-key"
    assert settings.base_url == "https://router.example/v1"
    assert settings.model == "deepseek-test"


def test_client_requires_key():
    settings = Settings(api_key="", base_url="https://router.example/v1", model="x")
    with pytest.raises(ValueError, match="GONKA_API_KEY"):
        build_client(settings)


def test_client_rejects_plain_http():
    settings = Settings(api_key="test-only-key", base_url="http://router.example/v1", model="x")
    with pytest.raises(ValueError, match="HTTPS"):
        build_client(settings)
